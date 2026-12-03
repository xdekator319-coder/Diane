/**
 * Dates civiles dans le fuseau de l'organisme (le Worker s'exécute en UTC).
 */
import { FUSEAU_HORAIRE_DEFAUT } from '@diane/shared';

export function partiesDate(d: Date, fuseau: string): { annee: number; mois: number; jour: number } {
  let parties: Intl.DateTimeFormatPart[];
  try {
    parties = new Intl.DateTimeFormat('en-CA', {
      timeZone: fuseau,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(d);
  } catch {
    return partiesDate(d, FUSEAU_HORAIRE_DEFAUT);
  }
  const v = (t: string): number => Number(parties.find((p) => p.type === t)?.value ?? '0');
  return { annee: v('year'), mois: v('month'), jour: v('day') };
}

const deux = (n: number): string => String(n).padStart(2, '0');

/** `AAAA-MM-JJ` dans le fuseau donné. */
export function dateCivileFuseau(d: Date, fuseau: string): string {
  const p = partiesDate(d, fuseau);
  return `${p.annee}-${deux(p.mois)}-${deux(p.jour)}`;
}

/** `AAAA-MM` dans le fuseau donné. */
export function moisFuseau(d: Date, fuseau: string): string {
  return dateCivileFuseau(d, fuseau).slice(0, 7);
}

/** Date « locale » (getters locaux = date civile du fuseau), pour `genererNumeroDossier`. */
export function dateLocaleFuseau(d: Date, fuseau: string): Date {
  const p = partiesDate(d, fuseau);
  return new Date(p.annee, p.mois - 1, p.jour, 12);
}

/** Ajoute des jours à une date civile `AAAA-MM-JJ`. */
export function ajouterJours(dateCivile: string, jours: number): string {
  const [a, m, j] = dateCivile.split('-').map(Number);
  const d = new Date(Date.UTC(a!, m! - 1, j! + jours));
  return `${d.getUTCFullYear()}-${deux(d.getUTCMonth() + 1)}-${deux(d.getUTCDate())}`;
}

/** Nombre de jours entre deux dates civiles (b − a). */
export function ecartJours(a: string, b: string): number {
  const ms = (s: string): number => {
    const [x, y, z] = s.split('-').map(Number);
    return Date.UTC(x!, y! - 1, z!);
  };
  return Math.round((ms(b) - ms(a)) / 86_400_000);
}
