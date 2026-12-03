/**
 * Logique pure des vues de l'agenda : périodes affichées, grilles (mois, semaine) et disposition des
 * rendez-vous qui se chevauchent dans une journée. Toutes les dates sont des dates civiles de
 * l'organisme (`AAAA-MM-JJ`) ; les instants sont convertis avec `./fuseau`.
 */
import {
  ajouterJours,
  ajouterMois,
  dateCivileDansFuseau,
  debutJour,
  debutMois,
  debutSemaine,
  ecartJours,
  formaterDateCivile,
} from './fuseau';

export const VUES_AGENDA = ['jour', 'semaine', 'mois', 'liste'] as const;
export type VueAgenda = (typeof VUES_AGENDA)[number];

export const LIBELLES_VUE: Record<VueAgenda, string> = {
  jour: 'Jour',
  semaine: 'Semaine',
  mois: 'Mois',
  liste: 'Liste',
};

/** Période affichée : dates civiles, fin EXCLUE. */
export interface Periode {
  debut: string;
  finExclue: string;
}

/**
 * Période couverte par une vue autour de la date de référence.
 * - jour : la journée ; semaine : lundi → dimanche ;
 * - mois : semaines complètes englobant le mois (jours débordants inclus, comme la grille) ;
 * - liste : le mois civil.
 */
export function periodeVue(vue: VueAgenda, reference: string): Periode {
  switch (vue) {
    case 'jour':
      return { debut: reference, finExclue: ajouterJours(reference, 1) };
    case 'semaine': {
      const lundi = debutSemaine(reference);
      return { debut: lundi, finExclue: ajouterJours(lundi, 7) };
    }
    case 'mois': {
      const premier = debutMois(reference);
      const dernier = ajouterJours(ajouterMois(premier, 1), -1);
      return { debut: debutSemaine(premier), finExclue: ajouterJours(debutSemaine(dernier), 7) };
    }
    case 'liste': {
      const premier = debutMois(reference);
      return { debut: premier, finExclue: ajouterMois(premier, 1) };
    }
  }
}

/** Bornes absolues d'une période dans le fuseau (pour les requêtes Firestore). */
export function bornesPeriode(periode: Periode, fuseau: string): { debut: Date; fin: Date } {
  return { debut: debutJour(periode.debut, fuseau), fin: debutJour(periode.finExclue, fuseau) };
}

/** Date de référence après un pas de navigation (`sens` = −1 précédent, +1 suivant). */
export function deplacerReference(vue: VueAgenda, reference: string, sens: -1 | 1): string {
  switch (vue) {
    case 'jour':
      return ajouterJours(reference, sens);
    case 'semaine':
      return ajouterJours(reference, 7 * sens);
    case 'mois':
    case 'liste':
      return ajouterMois(reference, sens);
  }
}

/** Libellé de la période (« semaine du 30 novembre au 6 décembre 2026 », « décembre 2026 »…). */
export function titrePeriode(vue: VueAgenda, reference: string): string {
  switch (vue) {
    case 'jour':
      return formaterDateCivile(reference, 'complet');
    case 'semaine': {
      const lundi = debutSemaine(reference);
      const dimanche = ajouterJours(lundi, 6);
      return `Semaine du ${formaterDateCivile(lundi, 'long')} au ${formaterDateCivile(dimanche, 'long')}`;
    }
    case 'mois':
    case 'liste': {
      const t = formaterDateCivile(reference, 'mois');
      return t.charAt(0).toUpperCase() + t.slice(1);
    }
  }
}

/** Dates civiles d'une période, dans l'ordre. */
export function joursPeriode(periode: Periode): string[] {
  const n = ecartJours(periode.debut, periode.finExclue);
  return Array.from({ length: Math.max(0, n) }, (_, i) => ajouterJours(periode.debut, i));
}

/** Grille du mois : semaines (lundi → dimanche) couvrant tout le mois de la référence. */
export function grilleMois(reference: string): string[][] {
  const jours = joursPeriode(periodeVue('mois', reference));
  const semaines: string[][] = [];
  for (let i = 0; i < jours.length; i += 7) semaines.push(jours.slice(i, i + 7));
  return semaines;
}

/** Vrai si la date appartient au mois de la référence. */
export function dansLeMois(dateCivile: string, reference: string): boolean {
  return dateCivile.slice(0, 7) === reference.slice(0, 7);
}

// ---------------------------------------------------------------------------
// Événements dans les jours
// ---------------------------------------------------------------------------

/** Événement minimal (instants absolus). */
export interface EvenementPlage {
  id: string;
  debut: Date;
  fin: Date;
}

/** Portion d'un événement dans une journée (minutes depuis minuit, heure de l'organisme). */
export interface Segment {
  id: string;
  date: string;
  debutMin: number;
  finMin: number;
  /** L'événement commence avant ce jour. */
  suiteVeille: boolean;
  /** L'événement se poursuit après ce jour. */
  suiteLendemain: boolean;
}

/**
 * Découpe des événements par jour de la période (un événement de nuit apparaît sur deux jours).
 * Les minutes sont mesurées depuis minuit civil : une journée de changement d'heure dure 23 h ou 25 h,
 * on borne donc à [0, 1440].
 */
export function segmenterParJour(
  evenements: readonly EvenementPlage[],
  jours: readonly string[],
  fuseau: string,
): Map<string, Segment[]> {
  const resultat = new Map<string, Segment[]>(jours.map((j) => [j, []]));
  if (jours.length === 0) return resultat;
  const minuits = [...jours, ajouterJours(jours[jours.length - 1]!, 1)].map((j) =>
    debutJour(j, fuseau).getTime(),
  );
  for (const e of evenements) {
    const d = e.debut.getTime();
    const f = Math.max(e.fin.getTime(), d);
    jours.forEach((jour, i) => {
      const debutJ = minuits[i]!;
      const finJ = minuits[i + 1]!;
      const chevauche = d < finJ && (f > debutJ || (f === d && d >= debutJ));
      if (!chevauche) return;
      const debutMin = Math.max(0, Math.round((Math.max(d, debutJ) - debutJ) / 60_000));
      const finMin = Math.min(1440, Math.round((Math.min(f, finJ) - debutJ) / 60_000));
      resultat.get(jour)!.push({
        id: e.id,
        date: jour,
        debutMin,
        finMin: Math.max(finMin, debutMin),
        suiteVeille: d < debutJ,
        suiteLendemain: f > finJ,
      });
    });
  }
  for (const liste of resultat.values()) liste.sort((a, b) => a.debutMin - b.debutMin || b.finMin - a.finMin);
  return resultat;
}

/** Regroupe des événements par date civile de DÉBUT (vue mois, vue liste). */
export function grouperParJour<T extends { debut: Date }>(
  evenements: readonly T[],
  fuseau: string,
): Map<string, T[]> {
  const groupes = new Map<string, T[]>();
  const tries = [...evenements].sort((a, b) => a.debut.getTime() - b.debut.getTime());
  for (const e of tries) {
    const jour = dateCivileDansFuseau(e.debut, fuseau);
    const liste = groupes.get(jour);
    if (liste) liste.push(e);
    else groupes.set(jour, [e]);
  }
  return groupes;
}

/** Position d'un segment dans la grille horaire d'une journée. */
export interface Disposition {
  id: string;
  /** Colonne (0…colonnes−1) dans son groupe de chevauchement. */
  colonne: number;
  colonnes: number;
}

/**
 * Disposition côte à côte des segments qui se chevauchent : chaque groupe d'événements reliés par
 * chevauchement partage la largeur ; chaque événement prend la première colonne libre.
 * Durée d'affichage minimale (`dureeMinAffichage`) pour qu'un rendez-vous très court reste cliquable.
 */
export function disposerSegments(segments: readonly Segment[], dureeMinAffichage = 15): Disposition[] {
  const tries = [...segments].sort((a, b) => a.debutMin - b.debutMin || b.finMin - a.finMin);
  const resultat: Disposition[] = [];
  let groupe: { seg: Segment; colonne: number }[] = [];
  let finsColonnes: number[] = [];
  let finGroupe = -1;

  const clore = () => {
    const n = finsColonnes.length;
    for (const g of groupe) resultat.push({ id: g.seg.id, colonne: g.colonne, colonnes: n });
    groupe = [];
    finsColonnes = [];
  };

  for (const seg of tries) {
    const fin = Math.max(seg.finMin, seg.debutMin + dureeMinAffichage);
    if (groupe.length > 0 && seg.debutMin >= finGroupe) clore();
    let colonne = finsColonnes.findIndex((f) => f <= seg.debutMin);
    if (colonne === -1) {
      colonne = finsColonnes.length;
      finsColonnes.push(fin);
    } else {
      finsColonnes[colonne] = fin;
    }
    groupe.push({ seg, colonne });
    finGroupe = groupe.length === 1 ? fin : Math.max(finGroupe, fin);
  }
  if (groupe.length > 0) clore();
  return resultat;
}

/**
 * Plage horaire affichée par la grille jour/semaine : 7 h → 20 h par défaut, élargie pour inclure
 * tous les segments (heures entières).
 */
export function plageAffichee(
  segments: Iterable<Segment>,
  defaut: { debutH: number; finH: number } = { debutH: 7, finH: 20 },
): {
  debutH: number;
  finH: number;
} {
  let debutH = defaut.debutH;
  let finH = defaut.finH;
  for (const s of segments) {
    debutH = Math.min(debutH, Math.floor(s.debutMin / 60));
    finH = Math.max(finH, Math.ceil(Math.max(s.finMin, s.debutMin + 15) / 60));
  }
  return { debutH: Math.max(0, debutH), finH: Math.min(24, Math.max(finH, debutH + 1)) };
}

/** Nouvelle date sélectionnée dans la grille du mois après une touche de navigation (ou `null`). */
export function dateApresTouche(dateCivile: string, touche: string): string | null {
  switch (touche) {
    case 'ArrowLeft':
      return ajouterJours(dateCivile, -1);
    case 'ArrowRight':
      return ajouterJours(dateCivile, 1);
    case 'ArrowUp':
      return ajouterJours(dateCivile, -7);
    case 'ArrowDown':
      return ajouterJours(dateCivile, 7);
    case 'Home':
      return debutSemaine(dateCivile);
    case 'End':
      return ajouterJours(debutSemaine(dateCivile), 6);
    case 'PageUp':
      return ajouterMois(dateCivile, -1);
    case 'PageDown':
      return ajouterMois(dateCivile, 1);
    default:
      return null;
  }
}
