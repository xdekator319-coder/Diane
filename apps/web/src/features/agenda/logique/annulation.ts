/**
 * Annulation de rendez-vous (logique pure) : choix des rendez-vous à annuler et des créneaux à libérer.
 * La libération d'un créneau réservé n'est permise (Q-21) que dans le même lot que l'annulation du
 * rendez-vous lié, et seulement s'il est encore réservé pour lui : un lot qui libérerait un créneau déjà
 * libéré serait refusé en entier.
 */
import type { Horodatage, StatutRendezVous } from '@diane/shared';

/** Statuts d'un rendez-vous encore à venir (ni réalisé, ni manqué, ni annulé). */
export const STATUTS_RDV_ANNULABLES: readonly StatutRendezVous[] = ['planifie', 'confirme'];

/** Rendez-vous non annulés qui commencent à partir de `maintenant`, triés par début. */
export function rendezVousAAnnuler<T extends { statut: StatutRendezVous; debut: Horodatage }>(
  rdvs: readonly T[],
  maintenant: Date,
): T[] {
  const seuil = maintenant.getTime();
  return rdvs
    .filter((r) => STATUTS_RDV_ANNULABLES.includes(r.statut) && r.debut.seconds * 1000 >= seuil)
    .sort((a, b) => a.debut.seconds - b.debut.seconds);
}

/** Le créneau lu est-il encore réservé pour ce rendez-vous (donc à libérer avec son annulation) ? */
export function creneauALiberer(
  creneau: { id: string; statut: string; rendezVousId?: string } | null,
  rendezVousId: string,
): string | null {
  return creneau && creneau.statut === 'reserve' && creneau.rendezVousId === rendezVousId ? creneau.id : null;
}
