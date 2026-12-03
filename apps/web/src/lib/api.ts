/**
 * Client de l'API du Worker (même origine, préfixe `/api` — docs/ARCHITECTURE.md §5).
 *
 * - Jeton d'identité Firebase en `Authorization: Bearer …` (rafraîchi automatiquement par le SDK).
 * - Erreurs au format du contrat `{ erreur: { code, message } }` converties en `ErreurApi`
 *   (message français, sans détail interne). Code `claims_obsoletes` → rafraîchissement du jeton
 *   puis une nouvelle tentative.
 * - Réponses validées par un schéma zod de `@diane/shared` lorsqu'il est fourni.
 */
import {
  ENTETE_NOM_FICHIER,
  erreurApiSchema,
  MESSAGES_ERREUR,
  reponseTeleversementSchema,
  type CodeErreur,
  type ReponseTeleversement,
} from '@diane/shared';
import type { z } from 'zod';

import { obtenirAuth } from '@/lib/firebase';

/** Codes d'erreur côté client en plus de ceux du contrat. */
export type CodeErreurClient = CodeErreur | 'hors_ligne' | 'reseau' | 'reponse_invalide';

const MESSAGES_CLIENT: Record<Exclude<CodeErreurClient, CodeErreur>, string> = {
  hors_ligne: 'Vous êtes hors-ligne. Cette action nécessite une connexion Internet.',
  reseau: 'Impossible de joindre le serveur. Vérifiez votre connexion et réessayez.',
  reponse_invalide: 'Le serveur a renvoyé une réponse inattendue.',
};

/** Erreur d'appel à l'API, avec un message français affichable tel quel. */
export class ErreurApi extends Error {
  readonly code: CodeErreurClient;
  readonly statut: number;
  readonly champs?: { chemin: string; message: string }[];

  constructor(
    code: CodeErreurClient,
    message?: string,
    statut = 0,
    champs?: { chemin: string; message: string }[],
  ) {
    super(message ?? messageErreurApi(code));
    this.name = 'ErreurApi';
    this.code = code;
    this.statut = statut;
    this.champs = champs;
  }

  /** L'erreur est transitoire (réseau, service indisponible, débit) : une nouvelle tentative a du sens. */
  get transitoire(): boolean {
    return ['hors_ligne', 'reseau', 'service_indisponible', 'trop_de_requetes', 'erreur_interne'].includes(
      this.code,
    );
  }
}

/** Message français associé à un code. */
export function messageErreurApi(code: CodeErreurClient): string {
  return code in MESSAGES_CLIENT
    ? MESSAGES_CLIENT[code as keyof typeof MESSAGES_CLIENT]
    : MESSAGES_ERREUR[code as CodeErreur];
}

/** Convertit le corps d'une réponse en erreur (format du contrat, sinon code déduit du statut HTTP). */
export function erreurDepuisReponse(statut: number, corps: unknown): ErreurApi {
  const analyse = erreurApiSchema.safeParse(corps);
  if (analyse.success) {
    const { code, message, champs } = analyse.data.erreur;
    // Le message du serveur est en français et sans détail interne (contrat §5) ; repli sur le nôtre.
    return new ErreurApi(code, message || MESSAGES_ERREUR[code], statut, champs);
  }
  const code: CodeErreur =
    statut === 401
      ? 'non_authentifie'
      : statut === 403
        ? 'acces_refuse'
        : statut === 404
          ? 'introuvable'
          : statut === 413
            ? 'fichier_trop_volumineux'
            : statut === 429
              ? 'trop_de_requetes'
              : statut === 503
                ? 'service_indisponible'
                : 'erreur_interne';
  return new ErreurApi(code, undefined, statut);
}

export type MethodeHttp = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface OptionsAppel<S extends z.ZodType> {
  /** Corps JSON (sérialisé) ou brut (`Blob`, `ArrayBuffer`…). */
  corps?: unknown;
  /** Schéma de validation de la réponse. */
  schema?: S;
  /** `false` : appel anonyme (ex. inscription publique). Défaut : jeton exigé. */
  authentifie?: boolean;
  entetes?: Record<string, string>;
  signal?: AbortSignal;
}

async function jeton(forcer = false): Promise<string> {
  const utilisateur = obtenirAuth().currentUser;
  if (!utilisateur) throw new ErreurApi('non_authentifie');
  return utilisateur.getIdToken(forcer);
}

function estCorpsBrut(corps: unknown): corps is BodyInit {
  return (
    corps instanceof Blob ||
    corps instanceof ArrayBuffer ||
    ArrayBuffer.isView(corps) ||
    corps instanceof FormData ||
    corps instanceof URLSearchParams
  );
}

async function executer(
  methode: MethodeHttp,
  chemin: string,
  options: OptionsAppel<z.ZodType>,
  forcerJeton: boolean,
): Promise<Response> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new ErreurApi('hors_ligne');
  const entetes = new Headers(options.entetes);
  if (options.authentifie !== false) entetes.set('Authorization', `Bearer ${await jeton(forcerJeton)}`);
  let corps: BodyInit | undefined;
  if (options.corps !== undefined) {
    if (estCorpsBrut(options.corps)) {
      corps = options.corps;
    } else {
      corps = JSON.stringify(options.corps);
      entetes.set('Content-Type', 'application/json');
    }
  }
  entetes.set('Accept', entetes.get('Accept') ?? 'application/json');
  const url = `/api${chemin.startsWith('/') ? chemin : `/${chemin}`}`;
  try {
    return await fetch(url, {
      method: methode,
      headers: entetes,
      body: corps,
      signal: options.signal,
      credentials: 'same-origin',
      cache: 'no-store',
    });
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e;
    throw new ErreurApi('reseau');
  }
}

async function lireJson(reponse: Response): Promise<unknown> {
  const texte = await reponse.text();
  if (!texte) return undefined;
  try {
    return JSON.parse(texte);
  } catch {
    return undefined;
  }
}

/** Exécute l'appel et gère `claims_obsoletes` (jeton rafraîchi, une seule nouvelle tentative). */
async function appelBrut(
  methode: MethodeHttp,
  chemin: string,
  options: OptionsAppel<z.ZodType>,
): Promise<Response> {
  let reponse = await executer(methode, chemin, options, false);
  if (!reponse.ok && reponse.status === 403 && options.authentifie !== false) {
    const corps = await lireJson(reponse.clone());
    const analyse = erreurApiSchema.safeParse(corps);
    if (analyse.success && analyse.data.erreur.code === 'claims_obsoletes') {
      reponse = await executer(methode, chemin, options, true);
    }
  }
  if (!reponse.ok) throw erreurDepuisReponse(reponse.status, await lireJson(reponse));
  return reponse;
}

/**
 * Appel JSON typé.
 * ```ts
 * const moi = await appelApi('GET', '/moi', { schema: reponseMoiSchema });
 * await appelApi('POST', '/portail/reservations', { corps: { creneauId }, schema: reponseReservationSchema });
 * ```
 * @throws {ErreurApi}
 */
export async function appelApi<S extends z.ZodType = z.ZodUnknown>(
  methode: MethodeHttp,
  chemin: string,
  options: OptionsAppel<S> = {},
): Promise<z.infer<S>> {
  const reponse = await appelBrut(methode, chemin, options);
  if (reponse.status === 204) return undefined as z.infer<S>;
  const corps = await lireJson(reponse);
  if (!options.schema) return corps as z.infer<S>;
  const analyse = options.schema.safeParse(corps);
  if (!analyse.success) {
    console.error('[api] Réponse non conforme au contrat', chemin, analyse.error);
    throw new ErreurApi('reponse_invalide', undefined, reponse.status);
  }
  return analyse.data;
}

/**
 * Téléverse le contenu d'un fichier pour un document de métadonnées existant
 * (`PUT /api/fichiers/:dossierId/:documentId`, corps brut, 15 Mo max).
 * `entetesPiece` : en-têtes de création de la fiche par l'API (nouvelle pièce du portail sur un pré-dossier,
 * R-06 : `ENTETE_PIECE_NOM`, `ENTETE_PIECE_CATEGORIE`).
 * @throws {ErreurApi}
 */
export async function televerserFichier(
  dossierId: string,
  documentId: string,
  blob: Blob,
  nom?: string,
  signal?: AbortSignal,
  entetesPiece?: Record<string, string>,
): Promise<ReponseTeleversement> {
  const entetes: Record<string, string> = {
    ...entetesPiece,
    'Content-Type': blob.type || 'application/octet-stream',
  };
  const nomFichier = nom ?? (blob instanceof File ? blob.name : undefined);
  if (nomFichier) entetes[ENTETE_NOM_FICHIER] = encodeURIComponent(nomFichier);
  return appelApi('PUT', `/fichiers/${encodeURIComponent(dossierId)}/${encodeURIComponent(documentId)}`, {
    corps: blob,
    entetes,
    schema: reponseTeleversementSchema,
    signal,
  });
}

/** Fichier téléchargé : à libérer avec `liberer()` quand l'URL n'est plus affichée. */
export interface FichierTelecharge {
  blob: Blob;
  /** URL d'objet (`blob:`) pour un aperçu ou un lien de téléchargement. */
  url: string;
  /** Nom tiré de `Content-Disposition`, s'il est fourni. */
  nom: string | null;
  liberer: () => void;
}

/** Extrait le nom de fichier d'un en-tête `Content-Disposition` (RFC 6266, `filename*` prioritaire). */
export function nomDepuisContentDisposition(entete: string | null): string | null {
  if (!entete) return null;
  const etendu = /filename\*\s*=\s*(?:UTF-8|utf-8)''([^;]+)/.exec(entete);
  if (etendu?.[1]) {
    try {
      return decodeURIComponent(etendu[1].trim().replace(/^"|"$/g, ''));
    } catch {
      /* repli sur filename= */
    }
  }
  const simple = /filename\s*=\s*"?([^";]+)"?/.exec(entete);
  return simple?.[1]?.trim() ?? null;
}

/**
 * Télécharge un fichier (`GET /api/fichiers/:dossierId/:documentId`, `?apercu=1` pour un affichage en ligne).
 * @throws {ErreurApi}
 */
export async function telechargerFichier(
  dossierId: string,
  documentId: string,
  options: { apercu?: boolean; signal?: AbortSignal } = {},
): Promise<FichierTelecharge> {
  const chemin = `/fichiers/${encodeURIComponent(dossierId)}/${encodeURIComponent(documentId)}${
    options.apercu ? '?apercu=1' : ''
  }`;
  const reponse = await appelBrut('GET', chemin, { entetes: { Accept: '*/*' }, signal: options.signal });
  const blob = await reponse.blob();
  const url = URL.createObjectURL(blob);
  return {
    blob,
    url,
    nom: nomDepuisContentDisposition(reponse.headers.get('Content-Disposition')),
    liberer: () => URL.revokeObjectURL(url),
  };
}

/** Déclenche l'enregistrement d'un fichier téléchargé sur l'appareil. */
export function enregistrerSurAppareil(fichier: FichierTelecharge, nomParDefaut = 'document'): void {
  const lien = document.createElement('a');
  lien.href = fichier.url;
  lien.download = fichier.nom ?? nomParDefaut;
  lien.rel = 'noopener';
  document.body.appendChild(lien);
  lien.click();
  lien.remove();
}
