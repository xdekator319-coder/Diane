/**
 * Aides de format de dates (date-fns, locale fr-CA).
 *
 * Deux natures de dates coexistent (docs/ARCHITECTURE.md §4) :
 * - horodatages Firestore (`Timestamp`, ou tout objet `{ seconds, nanoseconds }`) ;
 * - dates civiles `AAAA-MM-JJ` (chaînes, sans fuseau : une date de naissance n'a pas d'heure).
 * Toutes les fonctions acceptent l'une ou l'autre (ainsi que `Date` et millisecondes) et renvoient
 * une chaîne vide pour une valeur absente ou invalide : l'affichage ne plante jamais.
 */
import { analyserDateCivile, dateCivile, type Horodatage } from '@diane/shared';
import { differenceInCalendarDays, format, formatDistanceStrict, isValid } from 'date-fns';
import { frCA } from 'date-fns/locale';
import { Timestamp } from 'firebase/firestore';

/** Valeur temporelle acceptée par les aides de ce module. */
export type ValeurDate = Date | number | string | Horodatage | null | undefined;

const REGEX_DATE_CIVILE = /^\d{4}-\d{2}-\d{2}$/;

/** Vrai si `v` est une date civile `AAAA-MM-JJ` valide. */
export function estDateCivile(v: unknown): v is string {
  return typeof v === 'string' && REGEX_DATE_CIVILE.test(v) && analyserDateCivile(v) !== null;
}

/**
 * Convertit une valeur en `Date` (ou `null`).
 * Une date civile est interprétée à minuit, heure locale ; une autre chaîne est analysée comme ISO 8601.
 */
export function versDate(v: ValeurDate): Date | null {
  if (v == null) return null;
  if (v instanceof Date) return isValid(v) ? v : null;
  if (typeof v === 'number') return Number.isFinite(v) ? new Date(v) : null;
  if (typeof v === 'string') {
    if (REGEX_DATE_CIVILE.test(v)) return analyserDateCivile(v);
    const d = new Date(v);
    return isValid(d) ? d : null;
  }
  if (typeof v === 'object' && typeof v.seconds === 'number' && typeof v.nanoseconds === 'number') {
    return new Date(v.seconds * 1000 + Math.floor(v.nanoseconds / 1e6));
  }
  return null;
}

/** `Timestamp` Firestore à partir d'une valeur (pour écrire un horodatage choisi par l'utilisateur). */
export function versTimestamp(v: ValeurDate): Timestamp | null {
  const d = versDate(v);
  return d ? Timestamp.fromDate(d) : null;
}

/** Date civile `AAAA-MM-JJ` (fuseau local) d'une valeur. */
export function versDateCivile(v: ValeurDate): string | null {
  const d = versDate(v);
  return d ? dateCivile(d) : null;
}

/** Date civile du jour (fuseau local). */
export function dateCivileAujourdhui(maintenant: Date = new Date()): string {
  return dateCivile(maintenant);
}

/** Formats prédéfinis (motifs date-fns). */
export const FORMATS_DATE = {
  /** 3 décembre 2026 */
  long: 'd MMMM yyyy',
  /** 3 déc. 2026 */
  court: 'd MMM yyyy',
  /** 2026-12-03 */
  iso: 'yyyy-MM-dd',
  /** jeudi 3 décembre 2026 */
  complet: 'EEEE d MMMM yyyy',
  /** 14 h 05 */
  heure: "H 'h' mm",
  /** 3 déc. 2026, 14 h 05 */
  dateHeure: "d MMM yyyy, H 'h' mm",
} as const;

/** Formate une valeur avec un motif date-fns (défaut : « 3 décembre 2026 »). */
export function formaterDate(v: ValeurDate, motif: string = FORMATS_DATE.long): string {
  const d = versDate(v);
  return d ? format(d, motif, { locale: frCA }) : '';
}

/** « 3 déc. 2026, 14 h 05 » */
export function formaterDateHeure(v: ValeurDate): string {
  return formaterDate(v, FORMATS_DATE.dateHeure);
}

/** « 14 h 05 » */
export function formaterHeure(v: ValeurDate): string {
  return formaterDate(v, FORMATS_DATE.heure);
}

/**
 * Durée relative lisible : « il y a 3 jours », « dans 2 heures », « à l'instant ».
 * Pour une date civile, on compte en jours calendaires (« aujourd'hui », « hier », « demain »).
 */
export function formaterRelatif(v: ValeurDate, maintenant: Date = new Date()): string {
  const d = versDate(v);
  if (!d) return '';
  if (estDateCivile(v)) {
    const ecart = differenceInCalendarDays(d, maintenant);
    if (ecart === 0) return 'aujourd’hui';
    if (ecart === -1) return 'hier';
    if (ecart === 1) return 'demain';
  }
  if (Math.abs(d.getTime() - maintenant.getTime()) < 45_000) return 'à l’instant';
  return formatDistanceStrict(d, maintenant, { locale: frCA, addSuffix: true });
}

/** Âge révolu (réexport de `calculerAge` de @diane/shared, pour avoir toutes les aides de dates ici). */
export { calculerAge } from '@diane/shared';
