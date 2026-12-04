/**
 * Pré-dossiers (cahier des charges §3.6) : motifs de refus, droits d'action et forme des requêtes (logique pure).
 */
import {
  PLAFOND_PIECES_FUSION,
  type AvecId,
  type ContextePermission,
  type Dossier,
  type ReponseRetraitAccesPortail,
} from '@diane/shared';

import { ErreurApi } from '@/lib/api';

export const MOTIFS_REFUS = [
  'doublon',
  'hors_mandat',
  'incomplet',
  'retrait',
  'injoignable',
  'autre',
] as const;
export type MotifRefus = (typeof MOTIFS_REFUS)[number];

export const LIBELLES_MOTIF_REFUS: Record<MotifRefus, string> = {
  doublon: 'Doublon d’un dossier existant',
  hors_mandat: 'Demande hors du mandat de l’organisme',
  incomplet: 'Demande incomplète ou incohérente',
  retrait: 'Demande retirée par la personne',
  injoignable: 'Personne injoignable',
  autre: 'Autre motif',
};

/** Longueur maximale de la précision d'un refus (journalisée : jamais de renseignement personnel). */
export const LONGUEUR_MAX_PRECISION = 300;

/** Détail d'audit d'un refus : identifiant technique, motif normalisé et précision éventuelle. */
export function detailAuditRefus(numero: string, motif: MotifRefus, precision: string): string {
  const p = precision.trim().slice(0, LONGUEUR_MAX_PRECISION);
  return `Refus du pré-dossier ${numero}. Motif : ${LIBELLES_MOTIF_REFUS[motif]}${p ? `. Précision : ${p}` : ''}.`;
}

/** Contexte de permission d'un pré-dossier (équipe vide tant qu'il n'est pas validé). */
export function contextePreDossier(
  d: Pick<Dossier, 'equipeIds' | 'beneficiaireUid'> | null,
): ContextePermission {
  return {
    dossier: { equipeIds: d?.equipeIds ?? [], beneficiaireUid: d?.beneficiaireUid ?? null },
    pilotage: 'validation_pre_dossier',
  };
}

/** Un dossier peut recevoir une fusion : ni pré-dossier, ni refusé, ni clos, ni archivé (contrôle aussi fait par l'API). */
export function estCibleFusionValide(
  d: Pick<AvecId<Dossier>, 'statut' | 'id'>,
  preDossierId: string,
): boolean {
  return (
    d.id !== preDossierId &&
    d.statut !== 'pre_dossier' &&
    d.statut !== 'refuse' &&
    d.statut !== 'clos' &&
    d.statut !== 'archive'
  );
}

/** Nombre maximal d'appels successifs à `/api/portail/fusion` (chaque appel déplace un lot de pièces). */
export const MAX_APPELS_FUSION = 30;

const pluriel = (n: number, mot: string, motPluriel = `${mot}s`) => (n > 1 ? motPluriel : mot);

/** Bilan d'un traitement (fusion, validation d'un pré-dossier lié à un compte), affiché au-dessus de la file. */
export interface BilanTraitement {
  titre: string;
  lignes: string[];
  /** Une suite reste à donner (ou une étape a échoué) : affichage en avertissement. */
  attention: boolean;
}

/**
 * Ligne commune : comment ouvrir le portail à la personne après le traitement. L'adresse de la fiche est à
 * confirmer avec la personne elle-même avant toute ouverture (T-01).
 */
export const LIGNE_CREER_ACCES =
  'Pour ouvrir le portail à la personne : confirmez d’abord avec elle l’adresse courriel de la fiche (en personne, ou par téléphone à un numéro connu par une autre voie), puis utilisez « Créer l’accès au portail » dans les actions de la fiche du dossier. Un compte neuf est créé à cette adresse et la personne reçoit un lien pour définir son mot de passe.';

const ligneRendezVousAnnules = (n: number, origine: string) =>
  `${n} ${pluriel(n, 'rendez-vous réservé', 'rendez-vous réservés')} en ligne ${origine} ${pluriel(n, 'a été annulé', 'ont été annulés')} et ${pluriel(n, 'son créneau libéré', 'leurs créneaux libérés')}.`;

// ---------------------------------------------------------------------------
// Fusion : bilan affiché à l'intervenant (R-03, R-04, R-06)
// ---------------------------------------------------------------------------

/** Résultat cumulé des appels à `/api/portail/fusion`. */
export interface ResultatFusion {
  numero: string;
  pieces: number;
  /** Le compte du portail de la pré-demande a été supprimé (jamais lié à la cible : R-03). */
  compteSupprime: boolean;
  rendezVousAnnules: number;
}

/**
 * Bilan d'une fusion. Le contenu de la pré-demande est toujours traité comme non vérifié (R-04) : pièces
 * reprises masquées au portail avec mention de provenance, consentement et messages non repris,
 * réservations en ligne annulées. Le compte du portail de la pré-demande est supprimé (R-03).
 */
export function bilanFusion(r: ResultatFusion): BilanTraitement {
  const lignes: string[] = [];
  if (r.pieces > 0) {
    lignes.push(
      `${r.pieces} ${pluriel(r.pieces, 'pièce')} ${pluriel(r.pieces, 'déplacée')} vers le dossier, ${pluriel(r.pieces, 'masquée')} au portail et ${pluriel(r.pieces, 'marquée')} « provenance non vérifiée » : vérifiez-${pluriel(r.pieces, 'la', 'les')} avant de ${pluriel(r.pieces, 'la', 'les')} partager.`,
    );
  }
  lignes.push(
    'Le contenu de la pré-demande est traité comme non vérifié : le consentement saisi en ligne et les messages n’ont pas été repris (ils restent dans la pré-demande refusée).',
  );
  if (r.compteSupprime) {
    lignes.push('Le compte du portail créé avec la pré-demande a été supprimé.');
  }
  if (r.rendezVousAnnules > 0) {
    lignes.push(ligneRendezVousAnnules(r.rendezVousAnnules, 'depuis la pré-demande'));
  }
  if (r.compteSupprime) lignes.push(LIGNE_CREER_ACCES);
  return {
    titre: `Pré-dossier fusionné avec le dossier ${r.numero}`,
    lignes,
    attention: r.compteSupprime,
  };
}

/** Message d'un échec de fusion ; 422 : trop de pièces, le pré-dossier doit être refusé (R-06). */
export function messageErreurFusion(e: unknown): string {
  if (e instanceof ErreurApi) {
    if (e.code === 'donnees_incoherentes') {
      return `Ce pré-dossier compte plus de ${PLAFOND_PIECES_FUSION} pièces : il ne peut pas être fusionné. Refusez-le (motif « Doublon d’un dossier existant »), puis demandez à la personne les pièces utiles pour son dossier existant.`;
    }
    return e.message;
  }
  return 'Erreur inattendue. Réessayez.';
}

// ---------------------------------------------------------------------------
// Validation d'un pré-dossier lié à un compte du portail (R-01)
// ---------------------------------------------------------------------------

/** Étape d'une validation avec compte : retrait de l'accès (API), puis écriture de la validation (Firestore). */
export type EtapeValidationCompte = 'retrait' | 'validation';

/** Échec d'une étape de la validation avec compte ; `retrait` : retrait déjà obtenu, à repasser au nouvel essai. */
export class ErreurValidationPreDossier extends Error {
  constructor(
    readonly etape: EtapeValidationCompte,
    readonly origine: unknown,
    readonly retrait: ReponseRetraitAccesPortail | null,
  ) {
    super(`Validation du pré-dossier : échec de l’étape « ${etape} ».`);
    this.name = 'ErreurValidationPreDossier';
  }
}

/**
 * Résultat d'une validation avec compte (cumulé sur les essais). La validation n'ouvre jamais le portail
 * (T-01) : l'adresse de la fiche a été saisie par l'auteur de la pré-demande.
 */
export interface ResultatValidationCompte {
  numero: string;
  /** Un compte a effectivement été supprimé (lors de cet essai ou d'un essai précédent). */
  compteRetire: boolean;
  rendezVousAnnules: number;
  /** Pièces déposées avec l'ancien compte, masquées au portail par l'API avec mention de provenance (R-04). */
  piecesMasquees: number;
  /** Consentement saisi en ligne remis à `absent` par l'API (T-03). */
  consentementNeutralise: boolean;
  /** La fiche a une adresse courriel valide (à confirmer avec la personne avant d'ouvrir le portail). */
  ficheAvecCourriel: boolean;
}

/** Ligne : consentement saisi en ligne neutralisé au retrait du compte (T-03). */
export const LIGNE_CONSENTEMENT_NEUTRALISE =
  'Le consentement saisi en ligne avec la demande a été remis à « absent », sans partage : recueillez-le auprès de la personne. La pièce signée en ligne reste au dossier comme trace.';

/** Bilan d'une validation d'un pré-dossier lié à un compte du portail. */
export function bilanValidationCompte(r: ResultatValidationCompte): BilanTraitement {
  const lignes: string[] = [];
  if (r.compteRetire) {
    lignes.push('Le compte du portail créé avec la pré-demande a été supprimé.');
  }
  if (r.rendezVousAnnules > 0) {
    lignes.push(ligneRendezVousAnnules(r.rendezVousAnnules, 'avec ce compte'));
  }
  if (r.piecesMasquees > 0) {
    lignes.push(
      r.piecesMasquees > 1
        ? `${r.piecesMasquees} pièces déposées avec l’ancien compte ont été masquées au portail et marquées « provenance non vérifiée » : relisez-les avec la personne avant de les rendre visibles.`
        : 'Une pièce déposée avec l’ancien compte a été masquée au portail et marquée « provenance non vérifiée » : relisez-la avec la personne avant de la rendre visible.',
    );
  }
  if (r.consentementNeutralise) lignes.push(LIGNE_CONSENTEMENT_NEUTRALISE);
  lignes.push(
    r.consentementNeutralise
      ? 'Les messages écrits avec l’ancien compte restent dans le dossier : relisez-les avec la personne.'
      : 'Les messages écrits avec l’ancien compte restent dans le dossier : relisez-les avec la personne. Si un consentement a été saisi en ligne, confirmez-le avec elle.',
  );
  // T-01 : la validation n'ouvre jamais le portail.
  if (r.ficheAvecCourriel) {
    lignes.push(
      'Le portail n’a pas été ouvert : l’adresse courriel de la fiche a été saisie en ligne par l’auteur de la demande, qui n’est pas forcément la personne.',
    );
    lignes.push(LIGNE_CREER_ACCES);
  } else {
    lignes.push(
      'Le portail n’a pas été ouvert et la fiche n’a pas d’adresse courriel valide : obtenez-la de la personne elle-même, ajoutez-la dans la fiche, puis utilisez « Créer l’accès au portail ».',
    );
  }
  return {
    titre: `Pré-dossier ${r.numero} validé`,
    lignes,
    // Une suite reste toujours à donner : confirmer l'adresse et ouvrir le portail depuis la fiche.
    attention: true,
  };
}

/** Message d'une étape échouée de la validation avec compte (l'intervenant peut réessayer). */
export function messageErreurValidationCompte(etape: EtapeValidationCompte, e: unknown): string {
  const detail = e instanceof ErreurApi ? ` ${e.message}` : '';
  return etape === 'retrait'
    ? `Le compte du portail n’a pas pu être retiré : le pré-dossier n’a pas été validé.${detail} Réessayez.`
    : 'Le compte du portail a été retiré, mais la validation n’a pas pu être enregistrée. Réessayez : le retrait ne sera pas refait.';
}
