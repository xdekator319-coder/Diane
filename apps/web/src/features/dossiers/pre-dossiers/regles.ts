/**
 * Pré-dossiers (cahier des charges §3.6) : motifs de refus, droits d'action et forme des requêtes (logique pure).
 */
import type { AvecId, ContextePermission, Dossier } from '@diane/shared';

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
