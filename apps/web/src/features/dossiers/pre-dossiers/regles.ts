/**
 * Pré-dossiers (cahier des charges §3.6) : motifs de refus, droits d'action et forme des requêtes (logique pure).
 */
import { adresseCourrielSchema, type AvecId, type ContextePermission, type Dossier } from '@diane/shared';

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

// ---------------------------------------------------------------------------
// Fusion : bilan affiché à l'intervenant (N-01, N-02, N-03, N-04)
// ---------------------------------------------------------------------------

/** Résultat cumulé des appels à `/api/portail/fusion`. */
export interface ResultatFusion {
  numero: string;
  pieces: number;
  /** `true` rattaché, `false` détaché, `undefined` : la pré-demande n'avait pas de compte du portail. */
  compteRattache: boolean | undefined;
  rendezVousAnnules: number;
  rendezVousRepris: number;
}

const pluriel = (n: number, mot: string, motPluriel = `${mot}s`) => (n > 1 ? motPluriel : mot);

/** Bilan d'une fusion : ce qui a été repris, et ce que l'intervenant doit faire ensuite. */
export function bilanFusion(r: ResultatFusion): {
  titre: string;
  lignes: string[];
  /** Le compte n'a pas été rattaché : l'accès au portail est à ouvrir depuis la fiche. */
  accesPortailARefaire: boolean;
} {
  const lignes: string[] = [];
  if (r.pieces > 0) {
    lignes.push(
      `${r.pieces} ${pluriel(r.pieces, 'pièce')} ${pluriel(r.pieces, 'déplacée')} vers le dossier.`,
    );
  }
  if (r.compteRattache === true) {
    lignes.push(
      'Le compte du portail de la pré-demande a été rattaché au dossier : son adresse vérifiée est celle de la fiche. Par sécurité, son mot de passe a été remplacé, ses sessions fermées, et un lien de définition du mot de passe a été envoyé à cette adresse.',
    );
  } else if (r.compteRattache === false) {
    lignes.push(
      'Le compte du portail de la pré-demande n’a pas été rattaché au dossier (son adresse n’est pas, ou pas de façon vérifiée, celle de la fiche, ou le dossier a déjà un compte).',
      'Les messages écrits depuis la pré-demande n’ont pas été repris, et les pièces déposées sont masquées au portail.',
      'Pour ouvrir le portail à la personne, utilisez « Créer l’accès au portail » dans les actions de la fiche du dossier : le lien de définition du mot de passe sera envoyé à l’adresse courriel de la fiche.',
    );
  }
  if (r.rendezVousAnnules > 0) {
    const n = r.rendezVousAnnules;
    lignes.push(
      `${n} ${pluriel(n, 'rendez-vous réservé', 'rendez-vous réservés')} en ligne depuis la pré-demande ${pluriel(n, 'a été annulé', 'ont été annulés')} et ${pluriel(n, 'son créneau libéré', 'leurs créneaux libérés')}.`,
    );
  }
  if (r.rendezVousRepris > 0) {
    const n = r.rendezVousRepris;
    lignes.push(
      `${n} ${pluriel(n, 'rendez-vous réservé', 'rendez-vous réservés')} en ligne ${pluriel(n, 'a été repris', 'ont été repris')} dans le dossier : vérifiez ${pluriel(n, 'le', 'les')} dans l’onglet Rendez-vous.`,
    );
  }
  return {
    titre: `Pré-dossier fusionné avec le dossier ${r.numero}`,
    lignes,
    accesPortailARefaire: r.compteRattache === false,
  };
}

// ---------------------------------------------------------------------------
// Validation d'un pré-dossier lié à un compte du portail (N-02)
// ---------------------------------------------------------------------------

/** Adresse normalisée comme l'API et les schémas (sans espaces, en minuscules), ou `null` si invalide. */
export function normaliserCourriel(v: string | null | undefined): string | null {
  const r = adresseCourrielSchema.safeParse(v ?? '');
  return r.success ? r.data : null;
}

/**
 * Courriel à écrire dans la fiche lors de la validation : les règles exigent que `coordonnees.courriel`
 * (après l'écriture) soit EXACTEMENT l'adresse du compte lié. Renvoie `null` si la fiche porte déjà cette
 * adresse (aucune correction), l'adresse normalisée sinon ; `invalide` si la saisie n'est pas une adresse.
 */
export function correctionCourrielFiche(
  courrielFiche: string | null | undefined,
  courrielCompte: string,
): { invalide: true } | { invalide: false; correction: string | null } {
  const compte = normaliserCourriel(courrielCompte);
  if (!compte) return { invalide: true };
  return { invalide: false, correction: (courrielFiche ?? '') === compte ? null : compte };
}

/** Message affiché quand les règles refusent la validation d'un pré-dossier lié à un compte. */
export const MESSAGE_REFUS_VALIDATION_COMPTE =
  'L’adresse courriel de la fiche ne correspond pas à celle du compte du portail lié à la demande. Vérifiez l’adresse avec la personne, corrigez-la lors de la validation, ou refusez la demande et ouvrez un dossier sans ce compte.';
