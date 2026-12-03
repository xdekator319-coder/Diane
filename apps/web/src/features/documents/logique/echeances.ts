/**
 * Échéances des pièces justificatives (dates d'expiration civiles `AAAA-MM-JJ`).
 * Logique pure (aucune dépendance Firebase ni DOM) : testée dans `echeances.test.ts`.
 */

/** Fenêtre d'alerte par défaut (jours) si la configuration n'en fournit pas. */
export const FENETRE_ALERTE_DEFAUT = 30;

export type EtatEcheance =
  | { type: 'aucune' }
  | { type: 'expiree'; jours: number }
  | { type: 'bientot'; jours: number }
  | { type: 'valide'; jours: number };

const MS_PAR_JOUR = 86_400_000;

function versJourUtc(dateCivile: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateCivile);
  if (!m) return null;
  const [annee, mois, jour] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = Date.UTC(annee, mois - 1, jour);
  const d = new Date(t);
  if (d.getUTCFullYear() !== annee || d.getUTCMonth() !== mois - 1 || d.getUTCDate() !== jour) return null;
  return t / MS_PAR_JOUR;
}

/** Nombre de jours civils de `depuis` à `jusqua` (négatif si `jusqua` est passé), ou `null` si une date est invalide. */
export function joursEntre(depuis: string, jusqua: string): number | null {
  const a = versJourUtc(depuis);
  const b = versJourUtc(jusqua);
  return a === null || b === null ? null : b - a;
}

/**
 * Fenêtre d'alerte (jours) à partir de `config/securite.alerteExpirationJours` : le plus grand seuil.
 */
export function fenetreAlerte(seuils: readonly number[] | undefined): number {
  const valides = (seuils ?? []).filter((s) => Number.isInteger(s) && s > 0);
  return valides.length > 0 ? Math.max(...valides) : FENETRE_ALERTE_DEFAUT;
}

/**
 * État d'échéance d'une pièce.
 * - `expiree` : la date d'expiration est passée (le jour même compte encore comme valide) ;
 * - `bientot` : expire dans `fenetre` jours ou moins ;
 * - `valide` : au-delà ; `aucune` : pas de date (ou date invalide).
 */
export function etatEcheance(
  dateExpiration: string | undefined | null,
  aujourdhui: string,
  fenetre: number = FENETRE_ALERTE_DEFAUT,
): EtatEcheance {
  if (!dateExpiration) return { type: 'aucune' };
  const jours = joursEntre(aujourdhui, dateExpiration);
  if (jours === null) return { type: 'aucune' };
  if (jours < 0) return { type: 'expiree', jours: -jours };
  if (jours <= fenetre) return { type: 'bientot', jours };
  return { type: 'valide', jours };
}

/** Libellé court d'un état d'échéance (badge). */
export function libelleEcheance(etat: EtatEcheance): string | null {
  switch (etat.type) {
    case 'aucune':
      return null;
    case 'expiree':
      return etat.jours === 0 ? 'Expirée' : `Expirée depuis ${etat.jours} jour${etat.jours > 1 ? 's' : ''}`;
    case 'bientot':
      if (etat.jours === 0) return 'Expire aujourd’hui';
      if (etat.jours === 1) return 'Expire demain';
      return `Expire dans ${etat.jours} jours`;
    case 'valide':
      return null;
  }
}

/**
 * Tri par échéance : les dates les plus proches (ou dépassées) d'abord, puis les pièces sans date.
 * Stable pour des dates égales (ordre d'entrée conservé).
 */
export function comparerEcheances(
  a: { dateExpiration?: string | null },
  b: { dateExpiration?: string | null },
): number {
  const da = a.dateExpiration ?? null;
  const db = b.dateExpiration ?? null;
  if (da === db) return 0;
  if (da === null) return 1;
  if (db === null) return -1;
  return da < db ? -1 : 1;
}

/** Pièces à signaler en tête d'onglet (expirées ou bientôt expirées), triées par échéance. */
export function piecesEnAlerte<T extends { dateExpiration?: string | null; statut: string }>(
  documents: readonly T[],
  aujourdhui: string,
  fenetre: number,
): { document: T; etat: Extract<EtatEcheance, { type: 'expiree' | 'bientot' }> }[] {
  const resultat: { document: T; etat: Extract<EtatEcheance, { type: 'expiree' | 'bientot' }> }[] = [];
  for (const document of [...documents].sort(comparerEcheances)) {
    // Une pièce demandée ou refusée n'est pas (encore) une pièce valable : pas d'alerte de péremption.
    if (document.statut === 'demande' || document.statut === 'refuse') continue;
    const etat = etatEcheance(document.dateExpiration, aujourdhui, fenetre);
    if (etat.type === 'expiree' || etat.type === 'bientot') resultat.push({ document, etat });
  }
  return resultat;
}
