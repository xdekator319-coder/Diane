/**
 * États affichés d'une pièce, filtres et regroupement (logique pure, testée).
 */
import {
  CATEGORIES_DOCUMENT,
  estMimeAutorise,
  LONGUEUR_MAX_MOTIF_REFUS,
  normaliser,
  separerMotifRefusHistorique,
  SENSIBILITE_PAR_CATEGORIE,
  TYPES_MIME_APERCU,
  type CategorieDocument,
  type OrigineDocument,
  type SensibiliteDocument,
  type StatutDocument,
  type TypeMimeAutorise,
} from '@diane/shared';

import { comparerEcheances } from './echeances';

/** Champs d'une pièce utiles à la logique d'affichage. */
export interface PieceAffichable {
  id: string;
  nom: string;
  categorie: CategorieDocument;
  statut: StatutDocument;
  origine: OrigineDocument;
  description?: string;
  motifRefus?: string;
  dateExpiration?: string;
  fichier?: unknown;
}

/** Élément de la file de téléversement hors-ligne correspondant à la pièce. */
export interface EtatFileLocal {
  erreur: string | null;
  bloque: boolean;
}

/**
 * État du fichier d'une pièce :
 * - `present` : fichier stocké sur le serveur ;
 * - `envoi` : téléversement en cours depuis cet appareil ;
 * - `en_file` : chiffré sur l'appareil, en attente d'envoi (hors-ligne ou nouvelle tentative prévue) ;
 * - `echec` : en file, mais la dernière tentative a échoué (relance possible) ;
 * - `attendu` : pièce demandée à la personne, pas encore déposée ;
 * - `absent` : aucun fichier (supprimé, ou envoyé depuis un autre appareil qui n'a pas abouti).
 */
export type EtatFichier = 'present' | 'envoi' | 'en_file' | 'echec' | 'attendu' | 'absent';

export function etatFichier(
  piece: Pick<PieceAffichable, 'statut' | 'fichier'>,
  local: { envoiEnCours: boolean; file: EtatFileLocal | null },
): EtatFichier {
  if (local.envoiEnCours) return 'envoi';
  if (local.file) return local.file.erreur !== null || local.file.bloque ? 'echec' : 'en_file';
  if (piece.fichier) return 'present';
  return piece.statut === 'demande' ? 'attendu' : 'absent';
}

/** Pièce déposée (fichier présent) en attente d'une décision : validation ou refus. */
export function estAValider(piece: Pick<PieceAffichable, 'statut' | 'fichier'>): boolean {
  return piece.statut === 'depose' && !!piece.fichier;
}

/** Filtre de statut : un statut du contrat, « à valider », ou tous. */
export type FiltreStatut = StatutDocument | 'a_valider' | 'tous';
export type Tri = 'recents' | 'echeance' | 'nom';

export interface Filtres {
  categorie: CategorieDocument | 'toutes';
  statut: FiltreStatut;
  recherche: string;
  tri: Tri;
}

export const FILTRES_INITIAUX: Filtres = {
  categorie: 'toutes',
  statut: 'tous',
  recherche: '',
  tri: 'recents',
};

export function correspond<T extends PieceAffichable>(piece: T, filtres: Filtres): boolean {
  if (filtres.categorie !== 'toutes' && piece.categorie !== filtres.categorie) return false;
  if (filtres.statut === 'a_valider') {
    if (!estAValider(piece)) return false;
  } else if (filtres.statut !== 'tous' && piece.statut !== filtres.statut) {
    return false;
  }
  const recherche = normaliser(filtres.recherche);
  if (recherche) {
    const cible = normaliser(`${piece.nom} ${piece.description ?? ''}`);
    if (!recherche.split(' ').every((mot) => cible.includes(mot))) return false;
  }
  return true;
}

/**
 * Filtre et trie. `recents` conserve l'ordre reçu (requête Firestore triée par `creeLe` décroissant).
 */
export function filtrerEtTrier<T extends PieceAffichable>(pieces: readonly T[], filtres: Filtres): T[] {
  const resultat = pieces.filter((p) => correspond(p, filtres));
  if (filtres.tri === 'echeance') resultat.sort(comparerEcheances);
  if (filtres.tri === 'nom')
    resultat.sort((a, b) => a.nom.localeCompare(b.nom, 'fr-CA', { sensitivity: 'base' }));
  return resultat;
}

/** Regroupe par catégorie, dans l'ordre standard des catégories ; les groupes vides sont omis. */
export function regrouperParCategorie<T extends PieceAffichable>(
  pieces: readonly T[],
): { categorie: CategorieDocument; pieces: T[] }[] {
  return CATEGORIES_DOCUMENT.map((categorie) => ({
    categorie,
    pieces: pieces.filter((p) => p.categorie === categorie),
  })).filter((g) => g.pieces.length > 0);
}

/**
 * Catégories proposées à un acteur : celles dont la classe de sensibilité lui est ouverte en écriture.
 * Pour un reclassement, la classe ACTUELLE doit aussi être accessible (sinon aucune modification n'est possible),
 * ce que vérifie l'appelant avant d'ouvrir le formulaire.
 */
export function categoriesPermises(
  peutEcrireClasse: (sensibilite: SensibiliteDocument) => boolean,
): CategorieDocument[] {
  return CATEGORIES_DOCUMENT.filter((c) => peutEcrireClasse(SENSIBILITE_PAR_CATEGORIE[c]));
}

/**
 * Description sans l'éventuel motif de refus de l'ancien format (motif en tête de la description) :
 * utilisée pour migrer la description lors d'un refus ou d'une validation.
 */
export function descriptionSansMotif(description: string | undefined): string | undefined {
  return separerMotifRefusHistorique(description).description ?? undefined;
}

/**
 * Champs d'une décision sur une pièce (refus ou validation), sans les champs d'audit.
 * `description: null` = champ à effacer (ancien motif retiré, plus rien à afficher) ;
 * absente = inchangée. Le motif de refus vit dans `motifRefus` (≤ 500) ; il est effacé à la validation
 * (`motifRefus: null`). Les anciens motifs placés dans la description sont retirés au passage.
 */
export interface ChampsDecision {
  statut: 'refuse' | 'valide';
  motifRefus: string | null;
  description?: string | null;
}

function migrationDescription(description: string | undefined): Pick<ChampsDecision, 'description'> {
  const sans = descriptionSansMotif(description);
  return sans === description ? {} : { description: sans ?? null };
}

export function champsRefus(piece: Pick<PieceAffichable, 'description'>, motif: string): ChampsDecision {
  return {
    statut: 'refuse',
    motifRefus: motif.trim().slice(0, LONGUEUR_MAX_MOTIF_REFUS),
    ...migrationDescription(piece.description),
  };
}

export function champsValidation(piece: Pick<PieceAffichable, 'description'>): ChampsDecision {
  return { statut: 'valide', motifRefus: null, ...migrationDescription(piece.description) };
}

/** Aperçu intégré possible : image affichée en ligne, PDF ouvert dans un nouvel onglet ; sinon `null`. */
export function typeApercu(mime: string | undefined): 'image' | 'pdf' | null {
  if (!mime || !estMimeAutorise(mime) || !TYPES_MIME_APERCU.includes(mime as TypeMimeAutorise)) return null;
  return mime === 'application/pdf' ? 'pdf' : 'image';
}
