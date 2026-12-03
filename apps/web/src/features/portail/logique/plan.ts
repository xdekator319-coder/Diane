/**
 * Logique pure de « Mon plan » : regroupement des étapes partagées par objectif, avancement,
 * « ce que je dois faire » et prochaines échéances — en langage simple, sans nom de tiers.
 */
import type { HorizonObjectif, StatutEtape, StatutObjectif, TypeResponsableEtape } from '@diane/shared';

export interface ObjectifMinimal {
  id: string;
  titre: string;
  statut: StatutObjectif;
  ordre: number;
}

export interface EtapeMinimale {
  id: string;
  objectifId: string;
  titre: string;
  statut: StatutEtape;
  responsableType: TypeResponsableEtape;
  echeance?: string;
  ordre: number;
}

export interface ObjectifResume<O extends ObjectifMinimal, E extends EtapeMinimale> {
  objectif: O;
  etapes: E[];
  faites: number;
  total: number;
  /** 0 à 100. */
  pourcentage: number;
}

export interface ResumePlan<O extends ObjectifMinimal, E extends EtapeMinimale> {
  /** Objectifs en cours, avec leurs étapes partagées. */
  enCours: ObjectifResume<O, E>[];
  /** Objectifs atteints (« ce que vous avez déjà accompli »). */
  atteints: ObjectifResume<O, E>[];
  /** Étapes partagées dont l'objectif n'est pas partagé. */
  autresEtapes: E[];
  /** Étapes non terminées dont la personne est responsable, par échéance. */
  aFaire: E[];
  /** Étapes non terminées avec une échéance, de la plus proche à la plus lointaine. */
  prochainesEcheances: E[];
}

const comparerOrdre = (a: { ordre: number }, b: { ordre: number }) => a.ordre - b.ordre;

/** Étape terminée (ne demande plus d'action). */
export function etapeTerminee(e: Pick<EtapeMinimale, 'statut'>): boolean {
  return e.statut === 'atteint';
}

/** Tri par échéance (sans échéance en dernier), puis par ordre. */
export function comparerEcheance(a: EtapeMinimale, b: EtapeMinimale): number {
  if (a.echeance && b.echeance && a.echeance !== b.echeance) return a.echeance < b.echeance ? -1 : 1;
  if (a.echeance && !b.echeance) return -1;
  if (!a.echeance && b.echeance) return 1;
  return a.ordre - b.ordre;
}

/** Construit le résumé du plan partagé. Les objectifs abandonnés ne sont pas présentés. */
export function resumerPlan<O extends ObjectifMinimal, E extends EtapeMinimale>(
  objectifs: readonly O[],
  etapes: readonly E[],
): ResumePlan<O, E> {
  const visibles = objectifs.filter((o) => o.statut !== 'abandonne').sort(comparerOrdre);
  const ids = new Set(objectifs.map((o) => o.id));
  const parObjectif = new Map<string, E[]>();
  for (const e of [...etapes].sort(comparerOrdre)) {
    const liste = parObjectif.get(e.objectifId);
    if (liste) liste.push(e);
    else parObjectif.set(e.objectifId, [e]);
  }
  const resume = (o: O): ObjectifResume<O, E> => {
    const liste = parObjectif.get(o.id) ?? [];
    const faites = liste.filter(etapeTerminee).length;
    const total = liste.length;
    const pourcentage = o.statut === 'atteint' ? 100 : total === 0 ? 0 : Math.round((faites / total) * 100);
    return { objectif: o, etapes: liste, faites, total, pourcentage };
  };
  const abandonnes = new Set(objectifs.filter((o) => o.statut === 'abandonne').map((o) => o.id));
  const actives = etapes.filter((e) => !abandonnes.has(e.objectifId) && !etapeTerminee(e));
  return {
    enCours: visibles.filter((o) => o.statut === 'actif').map(resume),
    atteints: visibles.filter((o) => o.statut === 'atteint').map(resume),
    autresEtapes: etapes.filter((e) => !ids.has(e.objectifId)).sort(comparerOrdre),
    aFaire: actives.filter((e) => e.responsableType === 'beneficiaire').sort(comparerEcheance),
    prochainesEcheances: actives.filter((e) => !!e.echeance).sort(comparerEcheance),
  };
}

/** Libellés simples des statuts d'étape. */
export const STATUT_ETAPE_SIMPLE: Record<StatutEtape, string> = {
  a_planifier: 'À venir',
  en_cours: 'En cours',
  en_attente_tiers: 'En attente d’une réponse',
  atteint: 'Fait',
  reporte: 'Reporté',
};

/** Qui s'occupe de l'étape (jamais le nom d'un tiers). */
export const RESPONSABLE_SIMPLE: Record<TypeResponsableEtape, string> = {
  beneficiaire: 'Vous',
  intervenant: 'Votre intervenant·e',
  partenaire: 'Un organisme partenaire',
  benevole: 'Un·e bénévole',
};

/** Horizon d'un objectif en langage simple. */
export const HORIZON_SIMPLE: Record<HorizonObjectif, string> = {
  court: 'Dans les prochaines semaines',
  moyen: 'Dans les prochains mois',
  long: 'À plus long terme',
};

/** L'échéance est-elle dépassée (date civile strictement antérieure à aujourd'hui) ? */
export function echeanceDepassee(echeance: string | undefined, aujourdhui: string): boolean {
  return !!echeance && echeance < aujourdhui;
}
