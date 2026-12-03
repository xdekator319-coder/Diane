/**
 * Logique pure du plan d'accompagnement (sans accès aux données ni au DOM) : testée dans `logique.test.ts`.
 */
import {
  analyserDateCivile,
  DOMAINES,
  HORIZONS_OBJECTIF,
  TYPES_RESPONSABLE_ETAPE,
  type AvecId,
  type Domaine,
  type Etape,
  type EtapeSaisie,
  type HorizonObjectif,
  type Objectif,
  type ObjectifSaisie,
  type PlanRevision,
  type StatutEtape,
  type StatutObjectif,
} from '@diane/shared';

export type ObjectifAvecId = AvecId<Objectif>;
export type EtapeAvecId = AvecId<Etape>;
export type ObjectifInstantane = PlanRevision['instantane']['objectifs'][number];
export type EtapeInstantane = PlanRevision['instantane']['etapes'][number];
export interface InstantanePlan {
  objectifs: ObjectifInstantane[];
  etapes: EtapeInstantane[];
}

/** Bornes des règles Firestore pour un instantané de révision. */
export const MAX_OBJECTIFS_INSTANTANE = 200;
export const MAX_ETAPES_INSTANTANE = 1000;

/** Statuts d'étape « terminés » (ne sont jamais en retard). */
const STATUTS_TERMINES: ReadonlySet<StatutEtape> = new Set(['atteint']);

// ---------------------------------------------------------------------------
// Ordre
// ---------------------------------------------------------------------------

/** Trie par `ordre` croissant (puis par titre, pour un affichage stable). */
export function trierParOrdre<T extends { ordre: number; titre: string }>(liste: readonly T[]): T[] {
  return [...liste].sort((a, b) => a.ordre - b.ordre || a.titre.localeCompare(b.titre, 'fr-CA'));
}

/** Ordre à donner à un nouvel élément (après le dernier). */
export function prochainOrdre(liste: readonly { ordre: number }[]): number {
  return liste.reduce((max, e) => Math.max(max, e.ordre), 0) + 1;
}

/**
 * Déplacement d'un élément d'un cran vers le haut (-1) ou le bas (+1) dans une liste triée.
 * Renvoie les nouveaux ordres à écrire (deux éléments), ou `null` si le déplacement est impossible.
 * Des ordres égaux sont départagés pour que l'échange soit toujours visible.
 */
export function deplacement<T extends { id: string; ordre: number }>(
  listeTriee: readonly T[],
  id: string,
  sens: -1 | 1,
): { id: string; ordre: number }[] | null {
  const i = listeTriee.findIndex((e) => e.id === id);
  const j = i + sens;
  const a = listeTriee[i];
  const b = listeTriee[j];
  if (i < 0 || !a || !b) return null;
  if (a.ordre === b.ordre) {
    return sens === -1
      ? [
          { id: a.id, ordre: b.ordre - 0.5 },
          { id: b.id, ordre: b.ordre },
        ]
      : [
          { id: a.id, ordre: b.ordre + 0.5 },
          { id: b.id, ordre: b.ordre },
        ];
  }
  return [
    { id: a.id, ordre: b.ordre },
    { id: b.id, ordre: a.ordre },
  ];
}

// ---------------------------------------------------------------------------
// Avancement
// ---------------------------------------------------------------------------

export interface Avancement {
  total: number;
  atteintes: number;
  enRetard: number;
  /** Pourcentage arrondi (0–100). */
  pourcentage: number;
}

/** Vrai si l'échéance (`AAAA-MM-JJ`) est dépassée et que l'étape n'est pas atteinte. */
export function estEnRetard(etape: Pick<Etape, 'echeance' | 'statut'>, aujourdhui: string): boolean {
  return !!etape.echeance && etape.echeance < aujourdhui && !STATUTS_TERMINES.has(etape.statut);
}

/**
 * Avancement d'un objectif : part des étapes atteintes.
 * Un objectif « atteint » vaut 100 % ; un objectif sans étape vaut 0 % (ou 100 % s'il est atteint).
 */
export function avancementObjectif(
  objectif: Pick<Objectif, 'statut'>,
  etapes: readonly Pick<Etape, 'statut' | 'echeance'>[],
  aujourdhui: string,
): Avancement {
  const total = etapes.length;
  const atteintes = etapes.filter((e) => e.statut === 'atteint').length;
  const enRetard = etapes.filter((e) => estEnRetard(e, aujourdhui)).length;
  const pourcentage =
    objectif.statut === 'atteint' ? 100 : total === 0 ? 0 : Math.round((atteintes / total) * 100);
  return { total, atteintes, enRetard, pourcentage };
}

/**
 * Progression globale : moyenne des avancements des objectifs non abandonnés (chaque objectif pèse autant).
 * `null` si aucun objectif n'est pris en compte.
 */
export function progressionGlobale(
  objectifs: readonly Pick<ObjectifAvecId, 'id' | 'statut'>[],
  etapes: readonly Pick<Etape, 'objectifId' | 'statut' | 'echeance'>[],
  aujourdhui: string,
): (Avancement & { objectifs: number; objectifsAtteints: number }) | null {
  const retenus = objectifs.filter((o) => o.statut !== 'abandonne');
  if (retenus.length === 0) return null;
  let somme = 0;
  let total = 0;
  let atteintes = 0;
  let enRetard = 0;
  for (const o of retenus) {
    const a = avancementObjectif(
      o,
      etapes.filter((e) => e.objectifId === o.id),
      aujourdhui,
    );
    somme += a.pourcentage;
    total += a.total;
    atteintes += a.atteintes;
    enRetard += a.enRetard;
  }
  return {
    total,
    atteintes,
    enRetard,
    pourcentage: Math.round(somme / retenus.length),
    objectifs: retenus.length,
    objectifsAtteints: retenus.filter((o) => o.statut === 'atteint').length,
  };
}

// ---------------------------------------------------------------------------
// Révisions : instantané et comparaison
// ---------------------------------------------------------------------------

function sansIndefinis<T extends object>(o: T): T {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
}

/** Instantané d'un objectif : champs de saisie + id, sans champs d'audit ni valeurs `undefined`. */
export function instantaneObjectif(o: ObjectifAvecId): ObjectifInstantane {
  return sansIndefinis({
    id: o.id,
    titre: o.titre,
    description: o.description,
    domaine: o.domaine,
    horizon: o.horizon,
    statut: o.statut,
    partageBeneficiaire: o.partageBeneficiaire,
    ordre: o.ordre,
  });
}

/** Instantané d'une étape : champs de saisie + id, sans champs d'audit ni valeurs `undefined`. */
export function instantaneEtape(e: EtapeAvecId): EtapeInstantane {
  return sansIndefinis({
    id: e.id,
    objectifId: e.objectifId,
    titre: e.titre,
    description: e.description,
    responsableType: e.responsableType,
    responsableId: e.responsableId,
    responsableNom: e.responsableNom,
    echeance: e.echeance,
    ressources: e.ressources,
    statut: e.statut,
    partageBeneficiaire: e.partageBeneficiaire,
    ordre: e.ordre,
  });
}

/** Instantané complet du plan (trié), borné aux limites des règles. */
export function instantanePlan(
  objectifs: readonly ObjectifAvecId[],
  etapes: readonly EtapeAvecId[],
): InstantanePlan {
  return {
    objectifs: trierParOrdre(objectifs).slice(0, MAX_OBJECTIFS_INSTANTANE).map(instantaneObjectif),
    etapes: trierParOrdre(etapes).slice(0, MAX_ETAPES_INSTANTANE).map(instantaneEtape),
  };
}

/** Vrai si le plan dépasse les bornes d'un instantané (la révision serait tronquée). */
export function planTropVolumineux(nbObjectifs: number, nbEtapes: number): boolean {
  return nbObjectifs > MAX_OBJECTIFS_INSTANTANE || nbEtapes > MAX_ETAPES_INSTANTANE;
}

export interface ChangementStatut<S extends string> {
  id: string;
  titre: string;
  de: S;
  a: S;
}

export interface ComparaisonPlan {
  objectifsAjoutes: ObjectifInstantane[];
  objectifsRetires: ObjectifInstantane[];
  objectifsStatut: ChangementStatut<StatutObjectif>[];
  etapesAjoutees: EtapeInstantane[];
  etapesRetirees: EtapeInstantane[];
  etapesStatut: ChangementStatut<StatutEtape>[];
}

/** Comparaison simple entre deux états du plan : ajouts, retraits et changements de statut. */
export function comparerPlans(avant: InstantanePlan, apres: InstantanePlan): ComparaisonPlan {
  const oAvant = new Map(avant.objectifs.map((o) => [o.id, o]));
  const oApres = new Map(apres.objectifs.map((o) => [o.id, o]));
  const eAvant = new Map(avant.etapes.map((e) => [e.id, e]));
  const eApres = new Map(apres.etapes.map((e) => [e.id, e]));
  return {
    objectifsAjoutes: apres.objectifs.filter((o) => !oAvant.has(o.id)),
    objectifsRetires: avant.objectifs.filter((o) => !oApres.has(o.id)),
    objectifsStatut: apres.objectifs.flatMap((o) => {
      const p = oAvant.get(o.id);
      return p && p.statut !== o.statut ? [{ id: o.id, titre: o.titre, de: p.statut, a: o.statut }] : [];
    }),
    etapesAjoutees: apres.etapes.filter((e) => !eAvant.has(e.id)),
    etapesRetirees: avant.etapes.filter((e) => !eApres.has(e.id)),
    etapesStatut: apres.etapes.flatMap((e) => {
      const p = eAvant.get(e.id);
      return p && p.statut !== e.statut ? [{ id: e.id, titre: e.titre, de: p.statut, a: e.statut }] : [];
    }),
  };
}

/** Vrai si la comparaison ne relève aucun changement. */
export function comparaisonVide(c: ComparaisonPlan): boolean {
  return Object.values(c).every((l: unknown[]) => l.length === 0);
}

// ---------------------------------------------------------------------------
// Point d'extension (assistante Ari) : pré-remplissage à partir d'une suggestion
// ---------------------------------------------------------------------------

/** Suggestion d'étape (texte libre, non fiable : nettoyée avant usage). */
export interface SuggestionEtape {
  titre: string;
  description?: string;
  ressources?: string;
  responsableType?: string;
  /** Échéance `AAAA-MM-JJ` proposée. */
  echeance?: string;
}

/** Suggestion d'objectif (ex. produite par Ari à partir de l'évaluation). */
export interface SuggestionObjectif {
  titre: string;
  description?: string;
  domaine?: string;
  horizon?: string;
  etapes?: SuggestionEtape[];
}

/** Valeurs de départ du formulaire d'objectif (sans `ordre`, calculé à l'enregistrement). */
export type ValeursObjectif = Omit<ObjectifSaisie, 'ordre'>;
/** Valeurs de départ du formulaire d'étape (sans `objectifId` ni `ordre`). */
export type ValeursEtape = Omit<EtapeSaisie, 'objectifId' | 'ordre'>;

const nettoyer = (v: string | undefined, max: number): string | undefined => {
  const t = v?.replace(/\s+/g, ' ').trim().slice(0, max);
  return t ? t : undefined;
};
const nettoyerLong = (v: string | undefined, max: number): string | undefined => {
  const t = v?.trim().slice(0, max);
  return t ? t : undefined;
};

function estDomaine(v: string | undefined): v is Domaine {
  return (DOMAINES as readonly string[]).includes(v ?? '');
}
function estHorizon(v: string | undefined): v is HorizonObjectif {
  return (HORIZONS_OBJECTIF as readonly string[]).includes(v ?? '');
}

/**
 * Valeurs de formulaire d'objectif à partir d'une suggestion : textes bornés, domaine et horizon
 * validés (repli : `domaineParDefaut`, horizon court), statut actif, NON partagé (l'humain décide).
 */
export function objectifDepuisSuggestion(s: SuggestionObjectif, domaineParDefaut: Domaine): ValeursObjectif {
  return {
    titre: nettoyer(s.titre, 200) ?? '',
    description: nettoyerLong(s.description, 2000),
    domaine: estDomaine(s.domaine) ? s.domaine : domaineParDefaut,
    horizon: estHorizon(s.horizon) ? s.horizon : 'court',
    statut: 'actif',
    partageBeneficiaire: false,
  };
}

/** Valeurs de formulaire d'étape à partir d'une suggestion (responsable validé, repli : intervenant). */
export function etapeDepuisSuggestion(s: SuggestionEtape): ValeursEtape {
  const type = TYPES_RESPONSABLE_ETAPE.find((t) => t === s.responsableType) ?? 'intervenant';
  const echeance = s.echeance && analyserDateCivile(s.echeance) ? s.echeance : undefined;
  return {
    titre: nettoyer(s.titre, 200) ?? '',
    description: nettoyerLong(s.description, 2000),
    ressources: nettoyerLong(s.ressources, 2000),
    responsableType: type,
    echeance,
    statut: 'a_planifier',
    partageBeneficiaire: false,
  };
}
