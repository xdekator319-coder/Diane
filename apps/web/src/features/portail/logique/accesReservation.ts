/**
 * Accès à la réservation en ligne (N-12, N-03). Les règles Firestore ne laissent lire les créneaux
 * qu'au titulaire d'un dossier « actif » ou « pré-dossier », et l'API refuse la réservation sur un
 * pré-dossier tant que l'adresse courriel du compte n'est pas confirmée. On n'ouvre l'écoute des
 * créneaux que lorsque ces conditions sont réunies : sinon la requête serait refusée en bloc.
 */
import type { StatutDossier } from '@diane/shared';

export type EtatAccesReservation =
  /** Dossier encore en cours de lecture. */
  | 'chargement'
  /** Créneaux lisibles et réservation possible. */
  | 'ouverte'
  /** Pré-dossier : l'adresse courriel doit d'abord être confirmée. */
  | 'courriel_a_confirmer'
  /** Pas de dossier, ou dossier dans un statut sans réservation en ligne. */
  | 'indisponible';

export function etatAccesReservation(o: {
  dossierId: string | null;
  statut: StatutDossier | null | undefined;
  chargement: boolean;
  courrielConfirme: boolean;
}): EtatAccesReservation {
  if (!o.dossierId) return 'indisponible';
  if (!o.statut) return o.chargement ? 'chargement' : 'indisponible';
  if (o.statut === 'actif') return 'ouverte';
  if (o.statut === 'pre_dossier') return o.courrielConfirme ? 'ouverte' : 'courriel_a_confirmer';
  return 'indisponible';
}
