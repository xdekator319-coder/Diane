/**
 * Format de stockage de la file de téléversement hors-ligne (IndexedDB, ARCHITECTURE §7).
 *
 * Version 2 (actuelle) : seuls des champs TECHNIQUES restent en clair (identifiants, type MIME,
 * taille, horodatage, compteurs, statut). Les libellés sensibles — nom du fichier et message d'erreur
 * (qui peut reprendre un nom ou un motif) — sont chiffrés en AES-GCM avec la clé de l'appareil, dans
 * un bloc JSON distinct du contenu, lié à son contexte par les données additionnelles (AAD).
 *
 * Version 1 (historique, sans champ `v`) : `nom` et `erreur` en clair. Ces éléments restent lisibles
 * et sont réécrits au format 2 à la première lecture (migration douce, sans perte : le contenu chiffré
 * n'est pas touché).
 */
import { chiffrer, dechiffrer } from '@/lib/hors-ligne/chiffrement';

/** Libellés sensibles d'un élément (chiffrés au repos). */
export interface LibellesElement {
  nom: string;
  /** Message d'erreur (français) de la dernière tentative. */
  erreur: string | null;
}

/** Champs techniques, conservés en clair. */
export interface ChampsTechniques {
  id: string;
  dossierId: string;
  documentId: string;
  type: string;
  taille: number;
  ajouteLe: number;
  tentatives: number;
  /** Erreur définitive : plus de tentative automatique (relance manuelle possible). */
  bloque: boolean;
}

/** Élément tel qu'exposé à l'interface (sans le contenu), libellés déchiffrés. */
export type ElementClair = ChampsTechniques & LibellesElement;

/** Élément stocké, format 2 (libellés et contenu chiffrés). */
export interface ElementStockeV2 extends ChampsTechniques {
  v: 2;
  /** Libellés chiffrés (JSON de `LibellesElement`). */
  libelles: { iv: Uint8Array; donnees: ArrayBuffer };
  iv: Uint8Array;
  donnees: ArrayBuffer;
}

/** Élément stocké, format 1 historique (libellés en clair). */
export interface ElementStockeV1 extends ChampsTechniques {
  v?: undefined;
  nom: string;
  erreur: string | null;
  iv: Uint8Array;
  donnees: ArrayBuffer;
}

export type ElementStocke = ElementStockeV1 | ElementStockeV2;

/** Libellé affiché quand les libellés ne peuvent plus être déchiffrés (clé renouvelée). */
export const NOM_ILLISIBLE = 'Fichier illisible';

/** Contexte (AAD) du contenu d'un élément. */
export const contexteContenu = (e: { dossierId: string; documentId: string }) =>
  `${e.dossierId}/${e.documentId}`;

/** Contexte (AAD) des libellés : distinct du contenu (un bloc ne peut pas remplacer l'autre). */
export const contexteLibelles = (e: { dossierId: string; documentId: string }) =>
  `${contexteContenu(e)}#libelles`;

/** Vrai pour un élément au format historique (libellés en clair). */
export function estFormatHistorique(e: ElementStocke): e is ElementStockeV1 {
  return e.v !== 2;
}

const encodeur = new TextEncoder();
const decodeur = new TextDecoder();

export async function chiffrerLibelles(
  cle: CryptoKey,
  cible: { dossierId: string; documentId: string },
  libelles: LibellesElement,
): Promise<ElementStockeV2['libelles']> {
  const json = encodeur.encode(JSON.stringify({ nom: libelles.nom, erreur: libelles.erreur }));
  return chiffrer(cle, json.buffer as ArrayBuffer, contexteLibelles(cible));
}

/** Déchiffre les libellés ; lève une erreur (`OperationError`) si la clé a changé ou si le bloc est altéré. */
export async function dechiffrerLibelles(cle: CryptoKey, e: ElementStockeV2): Promise<LibellesElement> {
  const brut = await dechiffrer(cle, e.libelles, contexteLibelles(e));
  const objet = JSON.parse(decodeur.decode(brut)) as Partial<LibellesElement>;
  return {
    nom: typeof objet.nom === 'string' ? objet.nom : NOM_ILLISIBLE,
    erreur: typeof objet.erreur === 'string' ? objet.erreur : null,
  };
}

/** Extrait les champs techniques (aucun libellé, aucun contenu). */
export function champsTechniques(e: ChampsTechniques): ChampsTechniques {
  return {
    id: e.id,
    dossierId: e.dossierId,
    documentId: e.documentId,
    type: e.type,
    taille: e.taille,
    ajouteLe: e.ajouteLe,
    tentatives: e.tentatives,
    bloque: e.bloque,
  };
}

/** Construit un élément au format 2 (les libellés sont chiffrés ici). */
export async function construireElementV2(
  cle: CryptoKey,
  techniques: ChampsTechniques,
  libelles: LibellesElement,
  contenu: { iv: Uint8Array; donnees: ArrayBuffer },
): Promise<ElementStockeV2> {
  return {
    v: 2,
    ...champsTechniques(techniques),
    libelles: await chiffrerLibelles(cle, techniques, libelles),
    iv: contenu.iv,
    donnees: contenu.donnees,
  };
}

/** Réécrit un élément historique au format 2 (contenu inchangé). */
export function migrerElement(cle: CryptoKey, e: ElementStockeV1): Promise<ElementStockeV2> {
  return construireElementV2(cle, e, { nom: e.nom, erreur: e.erreur }, { iv: e.iv, donnees: e.donnees });
}

/**
 * Lit les libellés d'un élément, quel que soit son format. Un format 2 indéchiffrable donne un libellé
 * générique plutôt qu'une erreur (l'élément reste visible pour pouvoir être abandonné).
 */
export async function lireLibelles(cle: CryptoKey, e: ElementStocke): Promise<LibellesElement> {
  if (estFormatHistorique(e)) return { nom: e.nom, erreur: e.erreur };
  try {
    return await dechiffrerLibelles(cle, e);
  } catch {
    return {
      nom: NOM_ILLISIBLE,
      erreur: 'Le fichier local est illisible (clé de l’appareil renouvelée). Téléversez-le de nouveau.',
    };
  }
}

/** Élément en échec transitoire : déjà tenté, pas bloqué (une reprise automatique est prévue). */
export function estEnEchecTransitoire(e: Pick<ChampsTechniques, 'tentatives' | 'bloque'>): boolean {
  return !e.bloque && e.tentatives > 0;
}
