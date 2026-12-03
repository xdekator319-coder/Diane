/**
 * Logique PURE de la fiche dossier (aucun accès Firebase ni DOM) : état du consentement, parcours
 * d'ouverture, alertes, évaluations, indicateurs d'évolution, équipe, clôture, jetons de recherche.
 * Testée dans `logique.test.ts`.
 */
import {
  cleDoublon,
  DOMAINES_EVALUATION,
  dateConservation,
  enMillisecondes,
  INDICATEURS,
  jetonsRecherche,
  type ConsentementResume,
  type Coordonnees,
  type DomaineEvaluation,
  type EvaluationDomaine,
  type Horodatage,
  type Identite,
  type Indicateur,
  type Indicateurs,
  type StatutConsentement,
  type StatutDossier,
  type TypeEvaluation,
  type Urgence,
} from '@diane/shared';

const MS_JOUR = 24 * 3600 * 1000;

/** Millisecondes d'un horodatage facultatif (0 si absent). */
export function ms(v: Horodatage | Date | number | null | undefined): number {
  return v == null ? 0 : enMillisecondes(v);
}

// ---------------------------------------------------------------------------
// Statut et droits liés au statut
// ---------------------------------------------------------------------------

/** Dossier figé : les modifications passent par la réouverture (le retrait du consentement reste possible). */
export function dossierFige(statut: StatutDossier): boolean {
  return statut === 'clos' || statut === 'archive' || statut === 'refuse';
}

/**
 * Clôture proposée seulement sur un dossier en suivi (`actif`, `en_attente`) : les règles refusent `clos`
 * depuis un pré-dossier (R-08), qui ne sort que par validation, fusion ou refus.
 */
export function statutPermetCloture(statut: StatutDossier): boolean {
  return statut === 'actif' || statut === 'en_attente';
}

// ---------------------------------------------------------------------------
// Consentement
// ---------------------------------------------------------------------------

/** Statut effectif : un consentement « valide » dont la date de validité est passée est « expiré ». */
export function statutConsentementEffectif(
  resume: ConsentementResume | null | undefined,
  aujourdhui: string,
): StatutConsentement {
  if (!resume) return 'absent';
  if (resume.statut === 'valide' && resume.expireLe && resume.expireLe < aujourdhui) return 'expire';
  return resume.statut;
}

/** Données minimales d'un consentement pour calculer le résumé du dossier. */
export interface EntreeConsentement {
  /** Identifiant de la pièce `dossiers/{id}/consentements/{id}` (devient `pieceId` du résumé « valide »). */
  id: string;
  /** Date du recueil (ms). */
  dateMs: number;
  /** Date de création (ms), pour départager deux recueils à la même date. */
  creeMs: number;
  revoque: boolean;
  valideJusquau?: string | null;
  partageEquipe: boolean;
  partagePartenaires: boolean;
}

/** Consentement le plus récent (date de recueil, puis création), ou `null`. */
export function consentementCourant<T extends EntreeConsentement>(entrees: readonly T[]): T | null {
  let courant: T | null = null;
  for (const e of entrees) {
    if (!courant || e.dateMs > courant.dateMs || (e.dateMs === courant.dateMs && e.creeMs > courant.creeMs)) {
      courant = e;
    }
  }
  return courant;
}

/**
 * Résumé `dossier.consentement` (forme EXACTE validée par les règles : `statut`, `partageEquipe`,
 * `partagePartenaires`, `expireLe?`, `pieceId?`). Le consentement le plus récent fait foi : retiré → `retire`
 * (partages suspendus), date de validité passée → `expire`, sinon `valide`. Aucun consentement → `absent`.
 * N-09 : un résumé `valide` cite la pièce qui le fonde (`pieceId`), aux mêmes partages et à la même échéance
 * (`expireLe` = `valideJusquau` de la pièce, absent si elle n'en porte pas) : les règles le vérifient.
 */
export function resumeConsentement(
  entrees: readonly EntreeConsentement[],
  aujourdhui: string,
): ConsentementResume {
  const courant = consentementCourant(entrees);
  if (!courant) return { statut: 'absent', partageEquipe: false, partagePartenaires: false };
  if (courant.revoque) return { statut: 'retire', partageEquipe: false, partagePartenaires: false };
  const expire = !!courant.valideJusquau && courant.valideJusquau < aujourdhui;
  return {
    statut: expire ? 'expire' : 'valide',
    partageEquipe: courant.partageEquipe,
    partagePartenaires: courant.partagePartenaires,
    ...(courant.valideJusquau ? { expireLe: courant.valideJusquau } : {}),
    ...(expire ? {} : { pieceId: courant.id }),
  };
}

/** Nombre de jours (calendaires, ≥ 0 si futur) entre aujourd'hui et une date civile. */
export function joursAvant(dateCivileCible: string, aujourdhui: string): number {
  const a = Date.UTC(...decouper(aujourdhui));
  const b = Date.UTC(...decouper(dateCivileCible));
  return Math.round((b - a) / MS_JOUR);
}

function decouper(d: string): [number, number, number] {
  const [a = '0', m = '1', j = '1'] = d.split('-');
  return [Number(a), Number(m) - 1, Number(j)];
}

// ---------------------------------------------------------------------------
// Parcours d'ouverture
// ---------------------------------------------------------------------------

export type CleParcours = 'identite' | 'foyer' | 'contacts' | 'consentement' | 'evaluation' | 'plan';

export interface EtapeParcours {
  cle: CleParcours;
  libelle: string;
  fait: boolean;
  /** Ce qui manque (si non fait). */
  detail?: string;
  /** Onglet de la fiche où compléter l'étape. */
  onglet: string;
}

/** Éléments manquants pour une identité « complète » (état civil + moyen de joindre ou de localiser). */
export function elementsIdentiteManquants(identite: Identite, coordonnees: Coordonnees): string[] {
  const manquants: string[] = [];
  if (!identite.dateNaissance) manquants.push('date de naissance');
  if (!identite.genre) manquants.push('genre');
  if (identite.langues.length === 0) manquants.push('langues parlées');
  const joignable = coordonnees.telephones.length > 0 || !!coordonnees.courriel;
  if (!joignable) manquants.push('téléphone ou courriel');
  const localise = !!coordonnees.adresse || coordonnees.sansDomicileFixe;
  if (!localise) manquants.push('adresse (ou mention « sans domicile fixe »)');
  return manquants;
}

export interface EntreeParcours {
  identite: Identite;
  coordonnees: Coordonnees;
  situationMatrimoniale?: string | null;
  urgenceGlobale: Urgence | null;
  consentement: ConsentementResume | null | undefined;
  aujourdhui: string;
  nbMembresFoyer: number;
  nbContactsUrgence: number;
  /** `null` : le plan n'est pas lisible avec les droits courants (étape omise). */
  nbObjectifs: number | null;
}

/**
 * Liste de contrôle du parcours d'ouverture : identité complète, foyer, contacts d'urgence,
 * consentement, évaluation initiale (déduite de l'urgence globale, posée par toute évaluation), premier plan.
 */
export function parcoursOuverture(e: EntreeParcours): EtapeParcours[] {
  const manquants = elementsIdentiteManquants(e.identite, e.coordonnees);
  const statutConsentement = statutConsentementEffectif(e.consentement, e.aujourdhui);
  const etapes: EtapeParcours[] = [
    {
      cle: 'identite',
      libelle: 'Identité et coordonnées complètes',
      fait: manquants.length === 0,
      detail: manquants.length ? `À compléter : ${manquants.join(', ')}.` : undefined,
      onglet: 'identite',
    },
    {
      cle: 'foyer',
      libelle: 'Situation familiale et composition du foyer',
      fait: !!e.situationMatrimoniale || e.nbMembresFoyer > 0,
      detail: 'Indiquez la situation matrimoniale ou les personnes du foyer.',
      onglet: 'identite',
    },
    {
      cle: 'contacts',
      libelle: 'Personne à prévenir en cas d’urgence',
      fait: e.nbContactsUrgence > 0,
      detail: 'Ajoutez au moins un contact d’urgence.',
      onglet: 'identite',
    },
    {
      cle: 'consentement',
      libelle: 'Consentement recueilli et valide',
      fait: statutConsentement === 'valide',
      detail:
        statutConsentement === 'absent'
          ? 'Aucun consentement recueilli.'
          : statutConsentement === 'expire'
            ? 'Le consentement a expiré : recueillez-le de nouveau.'
            : statutConsentement === 'retire'
              ? 'Le consentement a été retiré.'
              : undefined,
      onglet: 'consentement',
    },
    {
      cle: 'evaluation',
      libelle: 'Évaluation initiale des besoins',
      fait: e.urgenceGlobale !== null,
      detail: 'Réalisez la grille d’évaluation des cinq domaines.',
      onglet: 'evaluations',
    },
  ];
  if (e.nbObjectifs !== null) {
    etapes.push({
      cle: 'plan',
      libelle: 'Premier plan d’accompagnement',
      fait: e.nbObjectifs > 0,
      detail: 'Définissez au moins un objectif avec la personne.',
      onglet: 'plan',
    });
  }
  return etapes.map((etape) => (etape.fait ? { ...etape, detail: undefined } : etape));
}

// ---------------------------------------------------------------------------
// Alertes
// ---------------------------------------------------------------------------

export type NiveauAlerte = 'critique' | 'avertissement' | 'info';

export interface AlerteDossier {
  cle: string;
  niveau: NiveauAlerte;
  titre: string;
  description?: string;
  onglet?: string;
}

export interface EntreeAlertes {
  statut: StatutDossier;
  urgenceGlobale: Urgence | null;
  consentement: ConsentementResume | null | undefined;
  dernierContactLe?: Horodatage | null;
  ouvertLe?: Horodatage | null;
  creeLe?: Horodatage | null;
  conservationJusquau?: string | null;
  /** Maintenant (ms). */
  maintenant: number;
  aujourdhui: string;
  /** `config/securite.inactiviteAlerteJours`. */
  inactiviteJours: number;
  /** `config/securite.alerteExpirationJours` (on retient le plus grand délai). */
  alerteExpirationJours: readonly number[];
}

/** Alertes de la fiche, de la plus grave à la moins grave. */
export function alertesDossier(e: EntreeAlertes): AlerteDossier[] {
  const alertes: AlerteDossier[] = [];
  const consentement = statutConsentementEffectif(e.consentement, e.aujourdhui);

  if (e.urgenceGlobale === 'critique' && !dossierFige(e.statut)) {
    alertes.push({
      cle: 'urgence',
      niveau: 'critique',
      titre: 'Urgence critique',
      description: 'Une prise en charge prioritaire est recommandée.',
      onglet: 'evaluations',
    });
  }
  if (consentement === 'retire') {
    alertes.push({
      cle: 'consentement',
      niveau: 'critique',
      titre: 'Consentement retiré',
      description: 'Le partage d’informations est suspendu, y compris avec les partenaires.',
      onglet: 'consentement',
    });
  } else if (consentement === 'expire') {
    alertes.push({
      cle: 'consentement',
      niveau: 'avertissement',
      titre: 'Consentement expiré',
      description: 'Recueillez de nouveau le consentement de la personne.',
      onglet: 'consentement',
    });
  } else if (consentement === 'absent') {
    alertes.push({
      cle: 'consentement',
      niveau: 'avertissement',
      titre: 'Consentement non recueilli',
      description: 'Le consentement éclairé doit être recueilli avant tout partage d’informations.',
      onglet: 'consentement',
    });
  } else if (e.consentement?.expireLe) {
    const jours = joursAvant(e.consentement.expireLe, e.aujourdhui);
    const delai = Math.max(0, ...e.alerteExpirationJours);
    if (jours <= delai) {
      alertes.push({
        cle: 'consentement',
        niveau: 'info',
        titre:
          jours === 0
            ? 'Le consentement expire aujourd’hui'
            : `Le consentement expire dans ${jours} jour${jours > 1 ? 's' : ''}`,
        description: 'Prévoyez son renouvellement avec la personne.',
        onglet: 'consentement',
      });
    }
  }

  if (e.statut === 'actif') {
    const reference = ms(e.dernierContactLe) || ms(e.ouvertLe) || ms(e.creeLe);
    if (reference > 0) {
      const jours = Math.floor((e.maintenant - reference) / MS_JOUR);
      if (jours >= e.inactiviteJours) {
        alertes.push({
          cle: 'inactivite',
          niveau: 'avertissement',
          titre: e.dernierContactLe ? `Aucun contact depuis ${jours} jours` : 'Aucun contact consigné',
          description: `Le seuil d’alerte est de ${e.inactiviteJours} jours sans contact.`,
          onglet: 'notes',
        });
      }
    }
  }

  if (e.statut === 'pre_dossier') {
    alertes.push({
      cle: 'statut',
      niveau: 'info',
      titre: 'Pré-dossier à valider',
      description: 'Ce dossier provient du portail et attend la validation de l’équipe.',
    });
  } else if (e.statut === 'clos' || e.statut === 'archive') {
    alertes.push({
      cle: 'statut',
      niveau: 'info',
      titre: e.statut === 'clos' ? 'Dossier clos' : 'Dossier archivé',
      description: 'Rouvrez le dossier pour reprendre l’accompagnement.',
      onglet: 'cloture',
    });
  }
  if (e.conservationJusquau && e.conservationJusquau < e.aujourdhui) {
    alertes.push({
      cle: 'conservation',
      niveau: 'avertissement',
      titre: 'Durée de conservation atteinte',
      description: 'L’effacement définitif relève du super administrateur (conformité).',
    });
  }

  const rang: Record<NiveauAlerte, number> = { critique: 0, avertissement: 1, info: 2 };
  return alertes.sort((a, b) => rang[a.niveau] - rang[b.niveau]);
}

// ---------------------------------------------------------------------------
// Évaluations et indicateurs
// ---------------------------------------------------------------------------

/** Grille vierge : tous les domaines à « faible », sans besoin. */
export function domainesParDefaut(): Record<DomaineEvaluation, EvaluationDomaine> {
  return Object.fromEntries(
    DOMAINES_EVALUATION.map((d) => [d, { niveau: 'faible' as Urgence, besoins: [] as string[] }]),
  ) as Record<DomaineEvaluation, EvaluationDomaine>;
}

/** Urgences par domaine (`dossier.urgences`) à partir d'une grille. */
export function urgencesDepuisDomaines(
  domaines: Partial<Record<DomaineEvaluation, { niveau: Urgence }>>,
): Partial<Record<DomaineEvaluation, Urgence>> {
  const res: Partial<Record<DomaineEvaluation, Urgence>> = {};
  for (const d of DOMAINES_EVALUATION) {
    const e = domaines[d];
    if (e) res[d] = e.niveau;
  }
  return res;
}

/** Nettoie les besoins (espaces, vides, doublons insensibles à la casse) en gardant l'ordre. */
export function nettoyerBesoins(besoins: readonly string[]): string[] {
  const vus = new Set<string>();
  const res: string[] = [];
  for (const b of besoins) {
    const t = b.trim().replace(/\s+/g, ' ');
    const cle = t.toLocaleLowerCase('fr-CA');
    if (!t || vus.has(cle)) continue;
    vus.add(cle);
    res.push(t);
  }
  return res;
}

/** Point de la grille comparative (une évaluation qui porte des indicateurs). */
export interface PointIndicateurs {
  id: string;
  libelle: string;
  type: TypeEvaluation;
  dateMs: number;
  indicateurs: Indicateurs;
  valide: boolean;
}

/**
 * Série chronologique des évaluations portant des indicateurs, avec un libellé court :
 * « Ouverture » (première évaluation initiale), « Bilan 1 », « Bilan 2 »…, « Finale ».
 */
export function serieIndicateurs(
  evaluations: readonly {
    id: string;
    type: TypeEvaluation;
    date: Horodatage;
    creeLe?: Horodatage | null;
    indicateurs?: Indicateurs;
    valide?: unknown;
  }[],
): PointIndicateurs[] {
  const triees = evaluations
    .filter((e): e is typeof e & { indicateurs: Indicateurs } => !!e.indicateurs)
    .slice()
    .sort((a, b) => ms(a.date) - ms(b.date) || ms(a.creeLe) - ms(b.creeLe));
  let nbInitiales = 0;
  let nbBilans = 0;
  let nbFinales = 0;
  return triees.map((e) => {
    let libelle: string;
    if (e.type === 'initiale') {
      nbInitiales += 1;
      libelle = nbInitiales === 1 ? 'Ouverture' : `Réévaluation ${nbInitiales - 1}`;
    } else if (e.type === 'bilan') {
      nbBilans += 1;
      libelle = `Bilan ${nbBilans}`;
    } else {
      nbFinales += 1;
      libelle = nbFinales === 1 ? 'Finale' : `Finale ${nbFinales}`;
    }
    return {
      id: e.id,
      libelle,
      type: e.type,
      dateMs: ms(e.date),
      indicateurs: e.indicateurs,
      valide: !!e.valide,
    };
  });
}

/** Évolution d'un indicateur entre le premier et le dernier point (`null` si moins de deux points). */
export function evolutionIndicateur(
  serie: readonly PointIndicateurs[],
  indicateur: Indicateur,
): { premier: number; dernier: number; ecart: number } | null {
  if (serie.length < 2) return null;
  const premier = serie[0]!.indicateurs[indicateur];
  const dernier = serie[serie.length - 1]!.indicateurs[indicateur];
  return { premier, dernier, ecart: dernier - premier };
}

/** Moyenne des quatre indicateurs (arrondie à une décimale). */
export function moyenneIndicateurs(indicateurs: Indicateurs): number {
  const somme = INDICATEURS.reduce((s, i) => s + indicateurs[i], 0);
  return Math.round((somme / INDICATEURS.length) * 10) / 10;
}

/** Vrai si la grille vient d'une évaluation au moins aussi récente que toutes les autres. */
export function estLaPlusRecente(
  candidate: { id: string; dateMs: number },
  autres: readonly { id: string; dateMs: number }[],
): boolean {
  return autres.every((a) => a.id === candidate.id || a.dateMs <= candidate.dateMs);
}

// ---------------------------------------------------------------------------
// Équipe et référent
// ---------------------------------------------------------------------------

/**
 * Équipe après un changement de référent : le nouveau référent est ajouté ; l'ancien est retiré si
 * demandé (forme compatible avec la restriction de l'accueil : l'équipe ne gagne que le nouveau
 * référent et ne perd que l'ancien).
 */
export function equipeApresChangementReferent(
  equipeIds: readonly string[],
  ancienReferent: string | null,
  nouveauReferent: string,
  retirerAncien: boolean,
): string[] {
  const res = equipeIds.filter((u) => !(retirerAncien && u === ancienReferent && u !== nouveauReferent));
  if (!res.includes(nouveauReferent)) res.push(nouveauReferent);
  return res;
}

/** Une écriture élémentaire de l'équipe (un lot), traduite en `arrayUnion` / `arrayRemove`. */
export interface EtapeEquipe {
  /** Présent seulement quand le référent change dans ce lot. */
  referentId?: string | null;
  ajouts: string[];
  retraits: string[];
}

/**
 * Découpe un changement d'équipe en écritures élémentaires acceptées par les règles (Q-08, S-02) : jamais
 * de tableau complet (qui écraserait une modification concurrente), au plus un ajout ET au plus un retrait
 * par lot ; ajout et retrait dans le même lot seulement pour le remplacement du référent (nouveau ajouté,
 * ancien retiré). Ordre : changement de référent, puis un lot par ajout, puis un lot par retrait restant.
 */
export function etapesEquipe(
  avant: { equipeIds: readonly string[]; referentId: string | null },
  apres: { equipeIds: readonly string[]; referentId: string | null },
): EtapeEquipe[] {
  const ajouts = apres.equipeIds.filter((u) => !avant.equipeIds.includes(u));
  const retraits = avant.equipeIds.filter((u) => !apres.equipeIds.includes(u));
  const etapes: EtapeEquipe[] = [];
  if (apres.referentId !== avant.referentId) {
    const nouveau = apres.referentId;
    const etape: EtapeEquipe = { referentId: nouveau, ajouts: [], retraits: [] };
    if (nouveau && ajouts.includes(nouveau)) {
      etape.ajouts.push(nouveau);
      ajouts.splice(ajouts.indexOf(nouveau), 1);
    }
    const ancien = avant.referentId;
    if (ancien && retraits.includes(ancien)) {
      etape.retraits.push(ancien);
      retraits.splice(retraits.indexOf(ancien), 1);
    }
    etapes.push(etape);
  }
  for (const u of ajouts) etapes.push({ ajouts: [u], retraits: [] });
  // S-02 : une écriture ne retire qu'un seul membre (`arrayRemove(a, b)` est refusé).
  for (const u of retraits) etapes.push({ ajouts: [], retraits: [u] });
  return etapes;
}

// ---------------------------------------------------------------------------
// Clôture et conservation
// ---------------------------------------------------------------------------

/** Date de fin de conservation d'un dossier clos aujourd'hui (`config/securite.conservationAnnees`). */
export function conservationPourCloture(aujourdhui: Date, annees: number): string {
  return dateConservation(aujourdhui, annees);
}

// ---------------------------------------------------------------------------
// Recherche
// ---------------------------------------------------------------------------

/** Nombre maximal de jetons `recherche` accepté par les règles. */
export const MAX_JETONS_RECHERCHE = 100;

/**
 * `recherche` et `cleDoublon` recalculés après une modification de l'identité ou des coordonnées.
 * Au-delà de 100 jetons (limite des règles), les préfixes les plus courts sont abandonnés en premier.
 */
export function champsRecherche(
  numero: string,
  identite: Identite,
  coordonnees: Coordonnees,
): { recherche: string[]; cleDoublon: string } {
  let recherche = jetonsRecherche({ numero, identite, coordonnees });
  if (recherche.length > MAX_JETONS_RECHERCHE) {
    recherche = recherche
      .slice()
      .sort((a, b) => b.length - a.length || a.localeCompare(b))
      .slice(0, MAX_JETONS_RECHERCHE)
      .sort();
  }
  return { recherche, cleDoublon: cleDoublon(identite) };
}
