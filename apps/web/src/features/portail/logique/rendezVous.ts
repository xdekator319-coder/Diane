/**
 * Logique pure des rendez-vous du portail : regroupement des créneaux libres par jour,
 * séparation à venir / passés, règles d'annulation et de réservation en ligne.
 */
import {
  dateCivile,
  LIBELLES_TYPE_LIEU_RDV,
  type CategorieCreneau,
  type Horodatage,
  type LieuRendezVous,
  type StatutRendezVous,
} from '@diane/shared';

/**
 * Délais appliqués par l'API (`apps/api/src/routes/portail.ts`) : réservation au plus tard 2 h avant,
 * annulation en ligne jusqu'à 24 h avant. Reproduits ici pour ne proposer que ce qui sera accepté.
 */
export const DELAI_RESERVATION_HEURES = 2;
export const DELAI_ANNULATION_HEURES = 24;

const HEURE_MS = 3_600_000;

/** Millisecondes d'un horodatage Firestore. */
export function enMs(h: Horodatage): number {
  return h.seconds * 1000 + Math.floor(h.nanoseconds / 1e6);
}

// ---------------------------------------------------------------------------
// Créneaux libres
// ---------------------------------------------------------------------------

export interface CreneauMinimal {
  id: string;
  debut: Horodatage;
  fin: Horodatage;
  categorie: CategorieCreneau;
}

export interface JourCreneaux<C extends CreneauMinimal> {
  /** Date civile locale `AAAA-MM-JJ`. */
  jour: string;
  creneaux: C[];
}

/**
 * Regroupe les créneaux réservables par jour (heure locale), dans l'ordre chronologique.
 * Les créneaux trop proches (moins de `DELAI_RESERVATION_HEURES`) et ceux d'une autre catégorie
 * que celles demandées sont écartés.
 */
export function regrouperCreneauxParJour<C extends CreneauMinimal>(
  creneaux: readonly C[],
  options: { maintenant: number; categories?: readonly CategorieCreneau[] },
): JourCreneaux<C>[] {
  const limite = options.maintenant + DELAI_RESERVATION_HEURES * HEURE_MS;
  const jours = new Map<string, C[]>();
  const tries = creneaux
    .filter((c) => enMs(c.debut) >= limite)
    .filter((c) => !options.categories || options.categories.includes(c.categorie))
    .sort((a, b) => enMs(a.debut) - enMs(b.debut));
  for (const c of tries) {
    const jour = dateCivile(new Date(enMs(c.debut)));
    const liste = jours.get(jour);
    if (liste) liste.push(c);
    else jours.set(jour, [c]);
  }
  return [...jours.entries()].map(([jour, liste]) => ({ jour, creneaux: liste }));
}

// ---------------------------------------------------------------------------
// Rendez-vous de la personne
// ---------------------------------------------------------------------------

export interface RendezVousMinimal {
  id: string;
  debut: Horodatage;
  fin: Horodatage;
  statut: StatutRendezVous;
}

const STATUTS_ACTIFS: readonly StatutRendezVous[] = ['planifie', 'confirme'];

/** Un rendez-vous est « à venir » s'il n'est ni terminé ni annulé. */
export function estAVenir(r: RendezVousMinimal, maintenant: number): boolean {
  return STATUTS_ACTIFS.includes(r.statut) && enMs(r.fin) >= maintenant;
}

/** Sépare les rendez-vous à venir (du plus proche au plus lointain) des autres (du plus récent au plus ancien). */
export function separerRendezVous<R extends RendezVousMinimal>(
  rendezVous: readonly R[],
  maintenant: number,
): { aVenir: R[]; passes: R[] } {
  const aVenir = rendezVous
    .filter((r) => estAVenir(r, maintenant))
    .sort((a, b) => enMs(a.debut) - enMs(b.debut));
  const passes = rendezVous
    .filter((r) => !estAVenir(r, maintenant))
    .sort((a, b) => enMs(b.debut) - enMs(a.debut));
  return { aVenir, passes };
}

/** Prochain rendez-vous à venir, ou `null`. */
export function prochainRendezVous<R extends RendezVousMinimal>(
  rendezVous: readonly R[],
  maintenant: number,
): R | null {
  return separerRendezVous(rendezVous, maintenant).aVenir[0] ?? null;
}

/** L'annulation en ligne est-elle encore possible ? */
export function annulationPossible(r: RendezVousMinimal, maintenant: number): boolean {
  return (
    STATUTS_ACTIFS.includes(r.statut) && enMs(r.debut) - maintenant >= DELAI_ANNULATION_HEURES * HEURE_MS
  );
}

/** Libellé simple du statut d'un rendez-vous pour la personne. */
export function libelleStatutRendezVous(r: RendezVousMinimal, maintenant: number): string {
  switch (r.statut) {
    case 'annule':
      return 'Annulé';
    case 'manque':
      return 'Manqué';
    case 'realise':
      return 'Terminé';
    case 'confirme':
      return enMs(r.fin) < maintenant ? 'Passé' : 'Confirmé';
    case 'planifie':
      return enMs(r.fin) < maintenant ? 'Passé' : 'Prévu';
  }
}

/** Description lisible d'un lieu (sans information interne). */
export function decrireLieu(lieu: LieuRendezVous | undefined): string {
  if (!lieu) return 'Lieu à confirmer';
  const morceaux: string[] = [];
  if (lieu.type === 'salle')
    morceaux.push(lieu.salleNom ? `Dans nos locaux — ${lieu.salleNom}` : 'Dans nos locaux');
  else morceaux.push(LIBELLES_TYPE_LIEU_RDV[lieu.type]);
  if (lieu.adresse) morceaux.push(lieu.adresse);
  if (lieu.details) morceaux.push(lieu.details);
  return morceaux.join(' · ');
}
