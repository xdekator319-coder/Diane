/**
 * Calculs de dates dans le fuseau horaire de l'organisme (`config/organisme.fuseauHoraire`).
 *
 * Les rendez-vous sont stockés en instants absolus (`Timestamp`) ; l'affichage, la navigation et la
 * saisie se font en heure civile de l'organisme, quel que soit le fuseau de l'appareil. Aucune
 * dépendance : uniquement `Intl` (base de fuseaux du navigateur). Fonctions pures, testées.
 *
 * Vocabulaire :
 * - « date civile » : chaîne `AAAA-MM-JJ` (sans fuseau) ;
 * - « heure civile » : chaîne `HH:MM` (24 h).
 */

export const FUSEAU_PAR_DEFAUT = 'America/Toronto';

/** Composantes civiles d'un instant dans un fuseau. `mois` : 1 à 12. */
export interface Composantes {
  annee: number;
  mois: number;
  jour: number;
  heure: number;
  minute: number;
}

const formateurs = new Map<string, Intl.DateTimeFormat>();

function formateurComposantes(fuseau: string): Intl.DateTimeFormat {
  let f = formateurs.get(fuseau);
  if (!f) {
    f = new Intl.DateTimeFormat('en-CA', {
      timeZone: fuseau,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    formateurs.set(fuseau, f);
  }
  return f;
}

/** Vrai si `fuseau` est un identifiant IANA reconnu par le navigateur. */
export function fuseauValide(fuseau: string | null | undefined): fuseau is string {
  if (!fuseau) return false;
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: fuseau });
    return true;
  } catch {
    return false;
  }
}

/** Fuseau effectif : celui de la configuration s'il est valide, sinon America/Toronto. */
export function fuseauEffectif(fuseau: string | null | undefined): string {
  return fuseauValide(fuseau) ? fuseau : FUSEAU_PAR_DEFAUT;
}

/** Composantes civiles de `instant` dans `fuseau`. */
export function composantesDansFuseau(instant: Date, fuseau: string): Composantes {
  const parties = formateurComposantes(fuseau).formatToParts(instant);
  const valeur = (type: Intl.DateTimeFormatPartTypes): number =>
    Number(parties.find((p) => p.type === type)?.value ?? '0');
  return {
    annee: valeur('year'),
    mois: valeur('month'),
    jour: valeur('day'),
    heure: valeur('hour') % 24,
    minute: valeur('minute'),
  };
}

/** Décalage (minutes) du fuseau par rapport à UTC à cet instant (ex. −300 à Toronto en hiver). */
export function decalageMinutes(instant: Date, fuseau: string): number {
  const c = composantesDansFuseau(instant, fuseau);
  const commeUtc = Date.UTC(c.annee, c.mois - 1, c.jour, c.heure, c.minute);
  const tronque = Math.floor(instant.getTime() / 60_000) * 60_000;
  return Math.round((commeUtc - tronque) / 60_000);
}

/**
 * Instant correspondant à une heure civile dans `fuseau`.
 * Heure inexistante (passage à l'heure d'été) : décalée vers l'avant ; heure ambiguë (retour à
 * l'heure normale) : première occurrence.
 */
export function instantDepuisComposantes(c: Composantes, fuseau: string): Date {
  const commeUtc = Date.UTC(c.annee, c.mois - 1, c.jour, c.heure, c.minute);
  const d1 = decalageMinutes(new Date(commeUtc), fuseau);
  let t = commeUtc - d1 * 60_000;
  const d2 = decalageMinutes(new Date(t), fuseau);
  if (d2 !== d1) {
    // La première hypothèse est fausse (son décalage réel diffère) ; la seconde l'est aussi si
    // l'heure demandée n'existe pas : on retient alors l'instant le plus tardif.
    const t2 = commeUtc - d2 * 60_000;
    const c2 = composantesDansFuseau(new Date(t2), fuseau);
    t = c2.heure === c.heure && c2.minute === c.minute ? t2 : Math.max(t, t2);
  }
  return new Date(t);
}

// ---------------------------------------------------------------------------
// Dates civiles AAAA-MM-JJ
// ---------------------------------------------------------------------------

const REGEX_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const REGEX_HEURE = /^([01]\d|2[0-3]):([0-5]\d)$/;

function deux(n: number): string {
  return String(n).padStart(2, '0');
}

/** Analyse une date civile ; `null` si invalide. */
export function analyserDate(dateCivile: string): { annee: number; mois: number; jour: number } | null {
  const m = REGEX_DATE.exec(dateCivile);
  if (!m) return null;
  const annee = Number(m[1]);
  const mois = Number(m[2]);
  const jour = Number(m[3]);
  const d = new Date(Date.UTC(annee, mois - 1, jour));
  if (d.getUTCFullYear() !== annee || d.getUTCMonth() !== mois - 1 || d.getUTCDate() !== jour) return null;
  return { annee, mois, jour };
}

/** Analyse une heure civile `HH:MM` ; `null` si invalide. Renvoie des minutes depuis minuit. */
export function analyserHeure(heure: string): number | null {
  const m = REGEX_HEURE.exec(heure);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/** `HH:MM` à partir de minutes depuis minuit (0 à 1439). */
export function heureDepuisMinutes(minutes: number): string {
  const m = ((Math.round(minutes) % 1440) + 1440) % 1440;
  return `${deux(Math.floor(m / 60))}:${deux(m % 60)}`;
}

function versUtc(dateCivile: string): number {
  const d = analyserDate(dateCivile);
  if (!d) throw new RangeError(`Date civile invalide : ${dateCivile}`);
  return Date.UTC(d.annee, d.mois - 1, d.jour);
}

function depuisUtc(ms: number): string {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${deux(d.getUTCMonth() + 1)}-${deux(d.getUTCDate())}`;
}

/** Ajoute `n` jours (négatif accepté) à une date civile. */
export function ajouterJours(dateCivile: string, n: number): string {
  return depuisUtc(versUtc(dateCivile) + n * 86_400_000);
}

/** Ajoute `n` mois ; le jour est borné à la fin du mois (31 janv. + 1 mois → 28/29 févr.). */
export function ajouterMois(dateCivile: string, n: number): string {
  const d = analyserDate(dateCivile);
  if (!d) throw new RangeError(`Date civile invalide : ${dateCivile}`);
  const cible = new Date(Date.UTC(d.annee, d.mois - 1 + n, 1));
  const dernierJour = new Date(Date.UTC(cible.getUTCFullYear(), cible.getUTCMonth() + 1, 0)).getUTCDate();
  return depuisUtc(Date.UTC(cible.getUTCFullYear(), cible.getUTCMonth(), Math.min(d.jour, dernierJour)));
}

/** Nombre de jours de `a` à `b` (b − a). */
export function ecartJours(a: string, b: string): number {
  return Math.round((versUtc(b) - versUtc(a)) / 86_400_000);
}

/** Jour de la semaine ISO : 1 = lundi … 7 = dimanche. */
export function jourSemaine(dateCivile: string): number {
  const j = new Date(versUtc(dateCivile)).getUTCDay();
  return j === 0 ? 7 : j;
}

/** Lundi de la semaine contenant la date. */
export function debutSemaine(dateCivile: string): string {
  return ajouterJours(dateCivile, 1 - jourSemaine(dateCivile));
}

/** Premier jour du mois. */
export function debutMois(dateCivile: string): string {
  return `${dateCivile.slice(0, 7)}-01`;
}

/** Date civile de `instant` dans `fuseau`. */
export function dateCivileDansFuseau(instant: Date, fuseau: string): string {
  const c = composantesDansFuseau(instant, fuseau);
  return `${c.annee}-${deux(c.mois)}-${deux(c.jour)}`;
}

/** Heure civile `HH:MM` de `instant` dans `fuseau`. */
export function heureDansFuseau(instant: Date, fuseau: string): string {
  const c = composantesDansFuseau(instant, fuseau);
  return `${deux(c.heure)}:${deux(c.minute)}`;
}

/** Instant d'une date civile + heure civile (`HH:MM`) dans `fuseau`. */
export function instantCivil(dateCivile: string, heure: string, fuseau: string): Date {
  const d = analyserDate(dateCivile);
  const minutes = analyserHeure(heure);
  if (!d || minutes === null) throw new RangeError('Date ou heure invalide.');
  return instantDepuisComposantes({ ...d, heure: Math.floor(minutes / 60), minute: minutes % 60 }, fuseau);
}

/** Minuit (début) de la date civile dans `fuseau`. */
export function debutJour(dateCivile: string, fuseau: string): Date {
  return instantCivil(dateCivile, '00:00', fuseau);
}

// ---------------------------------------------------------------------------
// Formats d'affichage (fr-CA) dans le fuseau de l'organisme
// ---------------------------------------------------------------------------

/** « 14 h 05 » */
export function formaterHeureFuseau(instant: Date, fuseau: string): string {
  const c = composantesDansFuseau(instant, fuseau);
  return `${c.heure} h ${deux(c.minute)}`;
}

/** Plage horaire « 14 h 05 – 15 h » (minutes nulles omises en fin) ; suffixe de date si la fin tombe un autre jour. */
export function formaterPlageHoraire(debut: Date, fin: Date, fuseau: string): string {
  const memeJour = dateCivileDansFuseau(debut, fuseau) === dateCivileDansFuseau(fin, fuseau);
  const finTexte = formaterHeureFuseau(fin, fuseau);
  return memeJour
    ? `${formaterHeureFuseau(debut, fuseau)} – ${finTexte}`
    : `${formaterHeureFuseau(debut, fuseau)} – ${formaterDateCivile(dateCivileDansFuseau(fin, fuseau), 'court')} ${finTexte}`;
}

const formatsDate = {
  /** jeudi 3 décembre 2026 */
  complet: { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' },
  /** jeu. 3 déc. */
  court: { weekday: 'short', day: 'numeric', month: 'short' },
  /** 3 décembre 2026 */
  long: { day: 'numeric', month: 'long', year: 'numeric' },
  /** décembre 2026 */
  mois: { month: 'long', year: 'numeric' },
  /** jeudi */
  jourSemaine: { weekday: 'long' },
  /** jeu. */
  jourSemaineCourt: { weekday: 'short' },
} as const satisfies Record<string, Intl.DateTimeFormatOptions>;

export type FormatDateCivile = keyof typeof formatsDate;

/** Formate une date civile (indépendant du fuseau : c'est une date, pas un instant). */
export function formaterDateCivile(dateCivile: string, format: FormatDateCivile = 'complet'): string {
  return new Intl.DateTimeFormat('fr-CA', { ...formatsDate[format], timeZone: 'UTC' }).format(
    new Date(versUtc(dateCivile)),
  );
}

/** « jeudi 3 décembre 2026, 14 h 05 » (dans le fuseau de l'organisme). */
export function formaterDateHeureFuseau(
  instant: Date,
  fuseau: string,
  format: FormatDateCivile = 'complet',
): string {
  return `${formaterDateCivile(dateCivileDansFuseau(instant, fuseau), format)}, ${formaterHeureFuseau(instant, fuseau)}`;
}
