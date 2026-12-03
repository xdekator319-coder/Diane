/**
 * Détection des chevauchements : salle déjà occupée, intervenant·e déjà pris·e.
 * Fonctions pures : l'appelant fournit les occupations existantes (rendez-vous et créneaux)
 * de la fenêtre concernée, déjà chargées.
 */

/** Plage absolue en millisecondes (fin exclue). */
export interface Plage {
  debut: number;
  fin: number;
}

/** Vrai si deux plages se chevauchent (des plages bout à bout ne se chevauchent pas). */
export function chevauche(a: Plage, b: Plage): boolean {
  return a.debut < b.fin && b.debut < a.fin;
}

/** Occupation d'une ressource : rendez-vous ou créneau publié. */
export interface Occupation extends Plage {
  id: string;
  nature: 'rendezVous' | 'creneau';
  intervenantIds: readonly string[];
  salleId: string | null;
  /** Une occupation annulée ne bloque rien. */
  annulee: boolean;
}

/** Projet de rendez-vous ou de créneau à vérifier. */
export interface Proposition extends Plage {
  /** Identifiant du document modifié (exclu de la comparaison), absent pour une création. */
  id?: string;
  intervenantIds: readonly string[];
  salleId: string | null;
}

export interface Conflits {
  /** Occupations de la même salle sur la plage. */
  salle: Occupation[];
  /** Occupations partageant au moins un·e intervenant·e, avec les uid concernés. */
  intervenants: { occupation: Occupation; uids: string[] }[];
}

/** Conflits d'une proposition avec des occupations existantes. */
export function detecterConflits(proposition: Proposition, occupations: readonly Occupation[]): Conflits {
  const resultat: Conflits = { salle: [], intervenants: [] };
  for (const o of occupations) {
    if (o.annulee || (proposition.id && o.id === proposition.id) || !chevauche(proposition, o)) continue;
    if (proposition.salleId && o.salleId === proposition.salleId) resultat.salle.push(o);
    const uids = proposition.intervenantIds.filter((u) => o.intervenantIds.includes(u));
    if (uids.length > 0) resultat.intervenants.push({ occupation: o, uids });
  }
  return resultat;
}

/** Vrai si aucun conflit. */
export function sansConflit(c: Conflits): boolean {
  return c.salle.length === 0 && c.intervenants.length === 0;
}

/**
 * Sépare une liste de propositions (ex. série de créneaux) en acceptées / rejetées, en tenant compte
 * des occupations existantes ET des propositions déjà acceptées de la même liste.
 */
export function filtrerSansConflit<P extends Proposition>(
  propositions: readonly P[],
  occupations: readonly Occupation[],
): { acceptees: P[]; rejetees: P[] } {
  const acceptees: P[] = [];
  const rejetees: P[] = [];
  const deja: Occupation[] = [...occupations];
  propositions.forEach((p, i) => {
    if (sansConflit(detecterConflits(p, deja))) {
      acceptees.push(p);
      deja.push({ ...p, id: `__proposition_${i}`, nature: 'creneau', annulee: false });
    } else {
      rejetees.push(p);
    }
  });
  return { acceptees, rejetees };
}
