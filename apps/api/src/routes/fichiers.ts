/**
 * Fichiers des pièces justificatives (R2 `DOCUMENTS`, accès uniquement via l'API).
 *
 * PUT    /api/fichiers/:dossierId/:documentId   téléversement (corps brut, en-tête Content-Type, X-Nom-Fichier)
 * GET    /api/fichiers/:dossierId/:documentId   téléchargement (`?apercu=1` → inline pour PDF/JPEG/PNG/WebP)
 * DELETE /api/fichiers/:dossierId/:documentId   suppression du fichier (personnel habilité)
 *
 * Contrôle d'accès : le document de métadonnées est relu AVEC LE JETON DE L'APPELANT (les règles Firestore
 * décident ; illisible → 404), puis les droits sont revérifiés avec `peut()` (défense en profondeur).
 *
 * Nouvelle pièce sur un pré-dossier (R-06) : la fiche n'existe pas encore ; la personne titulaire envoie le titre
 * et la catégorie dans les en-têtes `X-Piece-Nom` (encodé) et `X-Piece-Categorie` ; l'API crée la fiche
 * (`origine: 'portail'`, `statut: 'depose'`, `visiblePortail: true`) dans le commit du fichier, au plus
 * `PLAFOND_PIECES_PRE_DOSSIER` pièces déposées en ligne sur le pré-dossier. T-04 : ce plafond tient face à des
 * envois simultanés grâce au compteur `dossiers/{id}/interne/piecesPortail` (écrit par l'API seulement), lu avec
 * le contexte puis modifié avec précondition (ou créé en création stricte, initialisé depuis le décompte
 * actuel) dans le commit de la fiche, avant l'écriture R2 : un conflit répond 409 sans écrire d'objet.
 *
 * Téléversement (N-11) : refusé sur un dossier clos, refusé ou archivé ; plafonds quotidiens par dossier
 * (nombre de fichiers et volume, plus stricts pour la personne elle-même sur un pré-dossier). Le compteur
 * `limites/depot-fichiers_{dossier}_{jour}` est lu avec le contexte (même sous-requête) et incrémenté dans
 * le commit des métadonnées (aucune sous-requête de plus).
 */
import {
  assainirNomFichier,
  cleR2Fichier,
  ENTETE_NOM_FICHIER,
  ENTETE_PIECE_CATEGORIE,
  ENTETE_PIECE_NOM,
  estMimeAutorise,
  estPersonnel,
  nouvellePiecePortailSchema,
  parametresFichierSchema,
  peut,
  PLAFOND_PIECES_PRE_DOSSIER,
  plafondsDepotFichiers,
  requeteTelechargementFichierSchema,
  reponseTeleversementSchema,
  sensibiliteDocument,
  STATUTS_DOSSIER_SANS_DEPOT,
  TAILLE_MAX_FICHIER,
  TYPES_MIME_APERCU,
  verifierOctetsMagiques,
  type ConfigPortailSaisie,
  type ContextePermission,
  type TypeMimeAutorise,
} from '@diane/shared';
import { Hono, type Context } from 'hono';

import type { AppEnv } from '../env';
import type { ActeurApi } from '../lib/acteur';
import { ecritureAudit } from '../lib/audit';
import { authentifier } from '../lib/auth';
import { cheminConfig, configDepuisDoc } from '../lib/config';
import { contexteDossier, dossierDepuisDoc, type DossierServeur } from '../lib/dossiers';
import { ErreurHttp } from '../lib/erreurs';
import {
  ErreurFirestore,
  HEURE_SERVEUR,
  HorodatageFs,
  incrementer,
  SUPPRIMER,
  type DocFs,
  type Ecriture,
  type Firestore,
} from '../lib/firestore';
import { firestoreServeur } from '../lib/services';
import { lireFluxBorne, lireParametres, lireRequete } from '../lib/validation';

export const routesFichiers = new Hono<AppEnv>();

routesFichiers.use('*', authentifier());

const introuvable = (): ErreurHttp => new ErreurHttp('introuvable', 'Document introuvable.');

/** Lit un document au nom de l'appelant : refus des règles ou absence → `null`. */
export async function lireCommeAppelant(fs: Firestore, jeton: string, chemin: string): Promise<DocFs | null> {
  try {
    return await fs.avecJeton(jeton).lire(chemin);
  } catch (e) {
    if (
      e instanceof ErreurFirestore &&
      (e.statutHttp === 403 || e.statutHttp === 404 || e.statutHttp === 401)
    ) {
      return null;
    }
    throw e;
  }
}

interface ContexteFichier {
  fs: Firestore;
  meta: DocFs;
  dossier: DossierServeur;
  ctx: ContextePermission;
  documentPerm: {
    sensibilite: 'administratif' | 'sensible';
    visiblePortail: boolean;
    origine: 'equipe' | 'portail';
  };
  portailDepot: boolean;
  /** Documents supplémentaires lus dans la même sous-requête. */
  autres: Map<string, DocFs | null>;
}

const JOUR_MS = 86_400_000;

/**
 * T-04 : compteur des pièces déposées en ligne sur un pré-dossier (`deposees`), écrit par l'API seulement ;
 * dans `interne/` (règles : lecture par les rédacteurs de la fiche, aucune écriture cliente), hors de
 * `limites/` dont la purge supprimerait le compte d'un pré-dossier encore en attente.
 */
export const cheminCompteurPiecesPortail = (dossierId: string): string =>
  `dossiers/${dossierId}/interne/piecesPortail`;

/** Compteur quotidien (jour UTC) des dépôts d'un dossier (N-11). */
export const cheminCompteurDepots = (dossierId: string, jour: number): string =>
  `limites/depot-fichiers_${dossierId}_${jour}`;

interface LectureFichier {
  fs: Firestore;
  /** Fiche lue avec le jeton de l'appelant (`null` : absente ou illisible). */
  meta: DocFs | null;
  docDossier: DocFs | null;
  portail: ConfigPortailSaisie;
  autres: Map<string, DocFs | null>;
}

/** Fiche (au nom de l'appelant), dossier, configuration du portail et `autres`, en deux sous-requêtes. */
async function lireFichier(
  c: Context<AppEnv>,
  dossierId: string,
  documentId: string,
  autres: readonly string[] = [],
): Promise<LectureFichier> {
  const fs = firestoreServeur(c.env);
  const chemin = `dossiers/${dossierId}/documents/${documentId}`;
  const [meta, docs] = await Promise.all([
    lireCommeAppelant(fs, c.var.jetonIdentite, chemin),
    fs.lireLot([`dossiers/${dossierId}`, cheminConfig('portail'), ...autres]),
  ]);
  return {
    fs,
    meta,
    docDossier: docs.get(`dossiers/${dossierId}`) ?? null,
    portail: configDepuisDoc('portail', docs.get(cheminConfig('portail'))),
    autres: docs,
  };
}

function contexteFichier(
  c: Context<AppEnv>,
  l: LectureFichier,
  meta: DocFs,
  docDossier: DocFs,
): ContexteFichier {
  const dossier = dossierDepuisDoc(docDossier);
  const m = meta.donnees;
  return {
    fs: l.fs,
    meta,
    dossier,
    ctx: contexteDossier(dossier, { securite: c.var.configSecurite, portail: l.portail }),
    documentPerm: {
      sensibilite: m.sensibilite === 'administratif' ? 'administratif' : 'sensible',
      visiblePortail: m.visiblePortail === true,
      origine: m.origine === 'equipe' ? 'equipe' : 'portail',
    },
    portailDepot: l.portail.modules.depotPieces.actif,
    autres: l.autres,
  };
}

async function chargerContexte(
  c: Context<AppEnv>,
  dossierId: string,
  documentId: string,
  autres: readonly string[] = [],
): Promise<ContexteFichier> {
  const l = await lireFichier(c, dossierId, documentId, autres);
  if (!l.meta || !l.docDossier) throw introuvable();
  return contexteFichier(c, l, l.meta, l.docDossier);
}

/** Valeur décodée d'un en-tête encodé avec `encodeURIComponent` (`null` si absent ou mal encodé). */
function enteteDecode(brut: string | undefined): string | null {
  if (brut === undefined) return null;
  try {
    return decodeURIComponent(brut);
  } catch {
    return null;
  }
}

/**
 * R-06 : nouvelle fiche de pièce demandée par la personne sur son pré-dossier (la fiche n'existe pas ; les
 * règles interdisent au client de la créer). Conditions : bénéficiaire titulaire d'un `pre_dossier`, module
 * `depotPieces` actif, en-têtes `X-Piece-Nom` / `X-Piece-Categorie` valides, moins de
 * `PLAFOND_PIECES_PRE_DOSSIER` pièces déjà déposées en ligne sur ce pré-dossier. Sinon 404 (comme une fiche
 * inexistante), 400 (en-têtes) ou 429 (plafond). Renvoie le contexte d'une fiche virtuelle et ses données.
 */
async function preparerNouvellePiece(
  c: Context<AppEnv>,
  l: LectureFichier,
  dossierId: string,
  documentId: string,
): Promise<{ x: ContexteFichier; donnees: Record<string, unknown>; reservation: Ecriture }> {
  const acteur = c.var.acteur;
  if (!l.docDossier || acteur.role !== 'beneficiaire') throw introuvable();
  const dossier = dossierDepuisDoc(l.docDossier);
  if (
    dossier.statut !== 'pre_dossier' ||
    dossier.beneficiaireUid !== acteur.uid ||
    !l.portail.modules.depotPieces.actif
  ) {
    throw introuvable();
  }
  const lu = nouvellePiecePortailSchema.safeParse({
    nom: enteteDecode(c.req.header(ENTETE_PIECE_NOM)) ?? undefined,
    categorie: c.req.header(ENTETE_PIECE_CATEGORIE),
  });
  if (!lu.success) {
    throw new ErreurHttp(
      'requete_invalide',
      `Nouvelle pièce : en-têtes ${ENTETE_PIECE_NOM} (titre encodé) et ${ENTETE_PIECE_CATEGORIE} (catégorie) requis et valides.`,
    );
  }
  // T-04 : compteur de l'API (`interne/piecesPortail`, illisible par la personne), lu avec le contexte ; absent,
  // il est initialisé depuis le décompte actuel. Il est modifié avec précondition (ou créé en création
  // stricte) dans le commit de la fiche, avant l'écriture R2 : deux dépôts simultanés ne passent pas tous deux.
  const cheminCompteur = cheminCompteurPiecesPortail(dossierId);
  const compteur = l.autres.get(cheminCompteur) ?? null;
  const deja = compteur
    ? Math.max(0, Number(compteur.donnees.deposees ?? 0) || 0)
    : await l.fs.compter(
        {
          collection: 'documents',
          filtres: [['origine', '==', 'portail']],
          limite: PLAFOND_PIECES_PRE_DOSSIER,
        },
        { parent: `dossiers/${dossierId}` },
      );
  if (deja >= PLAFOND_PIECES_PRE_DOSSIER) {
    throw new ErreurHttp(
      'quota_depasse',
      `Vous avez déjà déposé ${PLAFOND_PIECES_PRE_DOSSIER} pièces avec votre demande : l’équipe vous recontactera.`,
    );
  }
  const reservation: Ecriture = compteur
    ? {
        type: 'modifier',
        chemin: cheminCompteur,
        champs: { deposees: deja + 1, modifieLe: HEURE_SERVEUR },
        precondition: { majLe: compteur.majLe },
      }
    : {
        type: 'creer',
        chemin: cheminCompteur,
        donnees: { deposees: deja + 1, modifieLe: HEURE_SERVEUR },
      };
  const donnees: Record<string, unknown> = {
    nom: lu.data.nom,
    categorie: lu.data.categorie,
    sensibilite: sensibiliteDocument(lu.data.categorie),
    statut: 'depose',
    origine: 'portail',
    visiblePortail: true,
    deposePar: acteur.uid,
    creeLe: HEURE_SERVEUR,
    creePar: acteur.uid,
  };
  const meta: DocFs = {
    id: documentId,
    chemin: `dossiers/${dossierId}/documents/${documentId}`,
    donnees,
    majLe: '',
    creeLe: '',
  };
  return { x: contexteFichier(c, l, meta, l.docDossier), donnees, reservation };
}

/** Droit d'écrire le fichier d'un document. */
export function peutEcrireFichier(acteur: ActeurApi, x: ContexteFichier): boolean {
  if (estPersonnel(acteur.role)) {
    return peut(acteur, 'document.ecrire', { ...x.ctx, document: x.documentPerm });
  }
  if (acteur.role !== 'beneficiaire') return false;
  const statut = x.meta.donnees.statut;
  // Pièce déposée depuis le portail, ou pièce demandée (ou refusée, à remplacer) par l'équipe et visible
  // sur le portail.
  const depotAutorise =
    x.documentPerm.origine === 'portail' ||
    ((statut === 'demande' || statut === 'refuse') && x.documentPerm.visiblePortail);
  if (!depotAutorise || statut === 'valide') return false;
  return peut(acteur, 'document.ecrire', { ...x.ctx, document: { ...x.documentPerm, origine: 'portail' } });
}

const hex = (b: ArrayBuffer): string =>
  [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');

function nomDepuisEntete(brut: string | undefined, defaut: string): string {
  if (!brut) return assainirNomFichier(defaut);
  try {
    return assainirNomFichier(decodeURIComponent(brut));
  } catch {
    return assainirNomFichier(defaut);
  }
}

// ---------------------------------------------------------------------------
// Téléversement
// ---------------------------------------------------------------------------

routesFichiers.put('/:dossierId/:documentId', async (c) => {
  const { dossierId, documentId } = lireParametres(c, parametresFichierSchema);
  const acteur = c.var.acteur;

  // Contrôles peu coûteux d'abord (avant toute lecture du corps).
  const mime = (c.req.header('content-type') ?? '').toLowerCase().split(';')[0]!.trim();
  if (!estMimeAutorise(mime)) throw new ErreurHttp('type_fichier_refuse');
  const longueurAnnoncee = Number(c.req.header('content-length') ?? '0');
  if (longueurAnnoncee > TAILLE_MAX_FICHIER) throw new ErreurHttp('fichier_trop_volumineux');

  const jour = Math.floor(Date.now() / JOUR_MS);
  const cheminCompteur = cheminCompteurDepots(dossierId, jour);
  // T-04 : le compteur des pièces d'un pré-dossier est lu dans la même sous-requête (personne seulement).
  const l = await lireFichier(c, dossierId, documentId, [
    cheminCompteur,
    ...(acteur.role === 'beneficiaire' ? [cheminCompteurPiecesPortail(dossierId)] : []),
  ]);
  // Fiche absente : seule la personne, sur son pré-dossier, fait créer la fiche par l'API (R-06).
  const nouvelle = l.meta ? null : await preparerNouvellePiece(c, l, dossierId, documentId);
  if (!nouvelle && !l.docDossier) throw introuvable();
  const x = nouvelle ? nouvelle.x : contexteFichier(c, l, l.meta!, l.docDossier!);
  if (!peutEcrireFichier(acteur, x)) throw new ErreurHttp('acces_refuse');

  // N-11 : plus aucun dépôt sur un dossier fermé.
  if ((STATUTS_DOSSIER_SANS_DEPOT as readonly string[]).includes(x.dossier.statut)) {
    throw new ErreurHttp(
      'conflit',
      'Ce dossier est clos, refusé ou archivé : aucune pièce ne peut plus y être déposée.',
    );
  }
  // N-11 : plafonds quotidiens par dossier (nombre avant la lecture du corps, volume après).
  const plafonds = plafondsDepotFichiers({
    parBeneficiaire: acteur.role === 'beneficiaire',
    statutDossier: x.dossier.statut,
  });
  const compteur = x.autres.get(cheminCompteur)?.donnees;
  const dejaFichiers = Number(compteur?.fichiers ?? 0) || 0;
  const dejaOctets = Number(compteur?.octets ?? 0) || 0;
  const quotaAtteint = () =>
    new ErreurHttp(
      'quota_depasse',
      'Le nombre ou le volume de pièces déposées aujourd’hui pour ce dossier est atteint. Réessayez demain.',
    );
  if (dejaFichiers >= plafonds.fichiers) throw quotaAtteint();

  // Taille imposée PENDANT la lecture du flux (Content-Length peut être absent ou mensonger).
  const octets = await lireFluxBorne(
    c.req.raw.body,
    TAILLE_MAX_FICHIER,
    () => new ErreurHttp('fichier_trop_volumineux'),
  );
  if (octets.byteLength === 0) throw new ErreurHttp('requete_invalide', 'Le fichier est vide.');
  if (dejaOctets + octets.byteLength > plafonds.octets) throw quotaAtteint();
  if (!verifierOctetsMagiques(octets.subarray(0, 8192), mime)) {
    throw new ErreurHttp('type_fichier_refuse', 'Le contenu du fichier ne correspond pas à son type.');
  }
  const sha256 = hex(await crypto.subtle.digest('SHA-256', octets));
  const nomOriginal = nomDepuisEntete(
    c.req.header(ENTETE_NOM_FICHIER),
    String(x.meta.donnees.nom ?? 'fichier'),
  );

  const cle = cleR2Fichier(dossierId, documentId);

  // Un nouveau fichier sur une pièce demandée ou refusée la (re)met « déposée » ; le motif d'un refus
  // antérieur ne s'applique plus au nouveau fichier : il est effacé.
  const statutActuel = x.meta.donnees.statut;
  const statut =
    acteur.role === 'beneficiaire' || statutActuel === 'demande' || statutActuel === 'refuse'
      ? 'depose'
      : statutActuel;
  // S-19 : métadonnées validées (précondition) AVANT l'écriture R2 ; un conflit n'écrit donc aucun objet.
  const fichier = { taille: octets.byteLength, mime, nomOriginal, sha256, televerseLe: HEURE_SERVEUR };
  let heureCommit: string;
  try {
    ({ heureCommit } = await x.fs.ecrireLot([
      nouvelle
        ? {
            // Création stricte : une fiche apparue entre-temps n'est jamais écrasée (conflit).
            type: 'creer',
            chemin: x.meta.chemin,
            donnees: { ...nouvelle.donnees, fichier, modifieLe: HEURE_SERVEUR, modifiePar: acteur.uid },
          }
        : {
            type: 'modifier',
            chemin: x.meta.chemin,
            champs: {
              fichier,
              statut,
              ...(statut === 'depose' ? { motifRefus: SUPPRIMER } : {}),
              deposePar: acteur.uid,
              modifieLe: HEURE_SERVEUR,
              modifiePar: acteur.uid,
            },
            precondition: { majLe: x.meta.majLe },
          },
      ...(nouvelle ? [nouvelle.reservation] : []),
      {
        type: 'modifier',
        chemin: cheminCompteur,
        precondition: 'aucune',
        champs: {
          fichiers: incrementer(1),
          octets: incrementer(octets.byteLength),
          expireLe: HorodatageFs.depuisMs((jour + 1) * JOUR_MS + 3600_000),
        },
      },
      ecritureAudit({
        acteur,
        action: nouvelle ? 'creation' : 'modification',
        cible: { type: 'fichier', id: documentId, dossierId },
        details: `${nouvelle ? 'Pièce déposée depuis le portail (fiche créée par l’API) : f' : 'F'}ichier téléversé (${mime}, ${octets.byteLength} octets)`,
      }),
    ]));
  } catch (e) {
    if (e instanceof ErreurFirestore && e.estConflit) {
      throw new ErreurHttp(
        'conflit',
        nouvelle
          ? 'Un autre dépôt est en cours pour ce dossier. Réessayez dans un instant.'
          : 'Le document a été modifié entre-temps. Réessayez.',
      );
    }
    throw e;
  }
  try {
    await c.env.DOCUMENTS.put(cle, octets, {
      httpMetadata: { contentType: mime },
      customMetadata: { sha256 },
    });
  } catch (e) {
    // Compensation : fiche créée retirée, ou métadonnées remises dans leur état antérieur (sauf
    // modification concurrente).
    const avant = x.meta.donnees;
    await x.fs
      .ecrireLot([
        ...(nouvelle
          ? ([
              { type: 'supprimer', chemin: x.meta.chemin, precondition: { majLe: heureCommit } },
              // T-04 : l'emplacement réservé est rendu.
              {
                type: 'modifier',
                chemin: cheminCompteurPiecesPortail(dossierId),
                champs: { deposees: incrementer(-1), modifieLe: HEURE_SERVEUR },
              },
            ] satisfies Ecriture[])
          : [
              {
                type: 'modifier',
                chemin: x.meta.chemin,
                champs: {
                  fichier: avant.fichier ?? SUPPRIMER,
                  statut: avant.statut ?? SUPPRIMER,
                  motifRefus: avant.motifRefus ?? SUPPRIMER,
                  deposePar: avant.deposePar ?? SUPPRIMER,
                  modifieLe: HEURE_SERVEUR,
                  modifiePar: acteur.uid,
                },
                precondition: { majLe: heureCommit },
              } satisfies Ecriture,
            ]),
      ])
      .catch(() => undefined);
    throw e;
  }

  return c.json(
    reponseTeleversementSchema.parse({
      ok: true,
      fichier: { taille: octets.byteLength, mime, nomOriginal, sha256 },
    }),
  );
});

// ---------------------------------------------------------------------------
// Téléchargement
// ---------------------------------------------------------------------------

/** En-tête Content-Disposition sûr (repli ASCII + nom UTF-8 encodé, RFC 6266/5987). */
export function contentDisposition(type: 'attachment' | 'inline', nom: string): string {
  const ascii = nom.replace(/[^\x20-\x7e]/g, '_').replace(/["\\;%]/g, '_') || 'fichier';
  const utf8 = encodeURIComponent(nom).replace(
    /['()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `${type}; filename="${ascii}"; filename*=UTF-8''${utf8}`;
}

routesFichiers.get('/:dossierId/:documentId', async (c) => {
  const { dossierId, documentId } = lireParametres(c, parametresFichierSchema);
  const { apercu } = lireRequete(c, requeteTelechargementFichierSchema);
  const acteur = c.var.acteur;
  const x = await chargerContexte(c, dossierId, documentId);
  if (!peut(acteur, 'document.lire', { ...x.ctx, document: x.documentPerm })) throw introuvable();

  const f = x.meta.donnees.fichier as { mime?: unknown; nomOriginal?: unknown } | undefined;
  if (!f) throw new ErreurHttp('introuvable', 'Aucun fichier n’est associé à ce document.');
  const objet = await c.env.DOCUMENTS.get(cleR2Fichier(dossierId, documentId));
  if (!objet) throw new ErreurHttp('introuvable', 'Fichier introuvable.');

  const mimeMeta = typeof f.mime === 'string' ? f.mime.toLowerCase() : '';
  const mime = estMimeAutorise(mimeMeta) ? mimeMeta : 'application/octet-stream';
  const nom = assainirNomFichier(typeof f.nomOriginal === 'string' ? f.nomOriginal : 'fichier');
  const enLigne = apercu === '1' && TYPES_MIME_APERCU.includes(mime as TypeMimeAutorise);

  await x.fs.ecrireLot([
    ecritureAudit({
      acteur,
      action: 'telechargement',
      cible: { type: 'fichier', id: documentId, dossierId },
      details: enLigne ? 'Aperçu' : 'Téléchargement',
    }),
  ]);

  return new Response(objet.body, {
    status: 200,
    headers: {
      'Content-Type': mime,
      'Content-Length': String(objet.size),
      'Content-Disposition': contentDisposition(enLigne ? 'inline' : 'attachment', nom),
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "sandbox; default-src 'none'",
      'Cache-Control': 'private, no-store',
      'Referrer-Policy': 'no-referrer',
      'Cross-Origin-Resource-Policy': 'same-origin',
    },
  });
});

// ---------------------------------------------------------------------------
// Suppression
// ---------------------------------------------------------------------------

routesFichiers.delete('/:dossierId/:documentId', async (c) => {
  const { dossierId, documentId } = lireParametres(c, parametresFichierSchema);
  const acteur = c.var.acteur;
  if (!estPersonnel(acteur.role)) throw new ErreurHttp('acces_refuse');
  const x = await chargerContexte(c, dossierId, documentId);
  if (!peutEcrireFichier(acteur, x)) throw new ErreurHttp('acces_refuse');

  await c.env.DOCUMENTS.delete(cleR2Fichier(dossierId, documentId));
  await x.fs.ecrireLot([
    {
      type: 'modifier',
      chemin: x.meta.chemin,
      champs: { fichier: SUPPRIMER, modifieLe: HEURE_SERVEUR, modifiePar: acteur.uid },
    },
    ecritureAudit({
      acteur,
      action: 'suppression',
      cible: { type: 'fichier', id: documentId, dossierId },
      details: 'Fichier supprimé',
    }),
  ]);
  return c.json({ ok: true as const });
});
