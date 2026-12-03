/**
 * Statistiques anonymisées (documents `statistiques/*`) : types des agrégats et calcul pur.
 * Aucune donnée nominative, à l'exception de la file active par intervenant (personnel, uid + nom).
 */
import {
  DOMAINES,
  INDICATEURS,
  MOTIFS_CLOTURE,
  SEUIL_PETITS_EFFECTIFS,
  STATUTS_DOSSIER,
  STATUTS_ORIENTATION,
  STATUTS_RDV,
  URGENCES,
  type Domaine,
  type Indicateur,
  type MotifCloture,
  type StatutDossier,
  type StatutOrientation,
  type StatutRendezVous,
  type Urgence,
} from './constantes';
import type { Horodatage } from './types';

/** Instant accepté en entrée : Date, millisecondes, chaîne ISO ou Horodatage Firestore. */
export type Instant = Date | number | string | Horodatage;

export function instantEnMs(v: Instant | null | undefined): number | null {
  if (v == null) return null;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.getTime();
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string') {
    const t = Date.parse(v);
    return Number.isNaN(t) ? null : t;
  }
  return v.seconds * 1000 + Math.floor(v.nanoseconds / 1e6);
}

// ---------------------------------------------------------------------------
// Types des agrégats
// ---------------------------------------------------------------------------

export type CleUrgenceStat = Urgence | 'non_evaluee';

export interface FileActiveIntervenant {
  uid: string;
  nom: string;
  /** Dossiers actifs ou en attente dont l'intervenant est référent. */
  dossiers: number;
}

export interface MoisActivite {
  /** `AAAA-MM`. */
  mois: string;
  ouvertures: number;
  clotures: number;
}

export interface EvolutionIndicateur {
  /** Moyenne des valeurs à la première évaluation (dossiers ayant au moins deux mesures). */
  initiale: number | null;
  /** Moyenne des valeurs à la dernière évaluation. */
  derniere: number | null;
  /** Évolution moyenne (dernière − initiale). */
  evolution: number | null;
  /** Nombre de dossiers pris en compte. */
  dossiers: number;
}

export interface StatistiquesGlobales {
  /** ISO 8601. */
  genereLe: string;
  dossiers: {
    total: number;
    parStatut: Record<StatutDossier, number>;
    /** Dossiers actifs ou en attente, par domaine (un dossier peut compter dans plusieurs domaines). */
    parDomaine: Record<Domaine, number>;
    /** Dossiers actifs ou en attente, par urgence globale. */
    parUrgence: Record<CleUrgenceStat, number>;
  };
  fileActive: FileActiveIntervenant[];
  delais: {
    /** Délai moyen (jours) entre la création du dossier et son ouverture officielle. */
    priseEnChargeMoyenJours: number | null;
    /** Même délai, par urgence globale. */
    priseEnChargeParUrgenceJours: Record<CleUrgenceStat, number | null>;
    /** Nombre de dossiers dont le délai est connu. */
    echantillon: number;
    /** Effectif de chaque délai par urgence (Q-18) ; un délai calculé sur moins de 5 dossiers vaut `null`. */
    echantillonParUrgence?: Record<CleUrgenceStat, number>;
  };
  orientations: {
    total: number;
    parStatut: Record<StatutOrientation, number>;
    /** Acceptées / (acceptées + refusées), en pourcentage ; `null` si aucune orientation aboutie. */
    tauxReussite: number | null;
  };
  rendezVous: {
    total: number;
    parStatut: Record<StatutRendezVous, number>;
    /** Manqués / (réalisés + manqués), en pourcentage. */
    tauxAbsence: number | null;
  };
  /** 12 derniers mois (le plus ancien d'abord, mois courant inclus). */
  mensuel: MoisActivite[];
  motifsCloture: Record<MotifCloture, number>;
  indicateurs: Record<Indicateur, EvolutionIndicateur>;
  /**
   * Vrai si au moins une lecture a atteint sa borne : les chiffres sont alors un minorant (jamais une
   * troncature silencieuse, Q-01).
   */
  partiel?: boolean;
}

// ---------------------------------------------------------------------------
// Entrées du calcul
// ---------------------------------------------------------------------------

export interface EntreeStatDossier {
  id: string;
  statut: StatutDossier;
  domaines: readonly Domaine[];
  urgenceGlobale: Urgence | null;
  referentId: string | null;
  creeLe: Instant;
  ouvertLe?: Instant | null;
  cloture?: { date: Instant; motif: MotifCloture } | null;
}

export interface EntreeStatEvaluation {
  dossierId: string;
  date: Instant;
  indicateurs?: Partial<Record<Indicateur, number>> | null;
}

export interface EntreesStatistiques {
  dossiers: readonly EntreeStatDossier[];
  orientations?: readonly { statut: StatutOrientation }[];
  rendezVous?: readonly { statut: StatutRendezVous }[];
  evaluations?: readonly EntreeStatEvaluation[];
  /** Personnel affiché dans la file active (les intervenants sans dossier y figurent avec 0). */
  equipe?: readonly { uid: string; nom: string; role?: string; actif?: boolean }[];
  /** Instant de référence (défaut : maintenant). */
  maintenant?: Date;
  /** Fuseau de l'organisme pour le découpage mensuel (Q-19) ; défaut : fuseau local. */
  fuseau?: string;
  /**
   * Compteurs exacts obtenus par agrégation côté serveur (`runAggregationQuery`) : prioritaires sur les
   * décomptes faits à partir des listes, qui peuvent alors être bornées à une période (Q-01).
   */
  comptes?: {
    dossiersParStatut?: Partial<Record<StatutDossier, number>>;
    motifsCloture?: Partial<Record<MotifCloture, number>>;
    rendezVousParStatut?: Partial<Record<StatutRendezVous, number>>;
    orientationsParStatut?: Partial<Record<StatutOrientation, number>>;
  };
  /** Reporté tel quel dans le résultat (voir `StatistiquesGlobales.partiel`). */
  partiel?: boolean;
}

// ---------------------------------------------------------------------------
// Calcul
// ---------------------------------------------------------------------------

function compteurs<K extends string>(cles: readonly K[]): Record<K, number> {
  return Object.fromEntries(cles.map((k) => [k, 0])) as Record<K, number>;
}

const moyenne = (valeurs: readonly number[]): number | null =>
  valeurs.length === 0 ? null : valeurs.reduce((a, b) => a + b, 0) / valeurs.length;

const arrondir = (v: number | null, decimales = 1): number | null =>
  v === null ? null : Math.round(v * 10 ** decimales) / 10 ** decimales;

const pourcentage = (num: number, den: number): number | null =>
  den === 0 ? null : arrondir((num / den) * 100);

const cleMoisLocale = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

/** `AAAA-MM` de l'instant dans le fuseau donné (Q-19) ; fuseau local à défaut. */
function fabriqueCleMois(fuseau?: string): (d: Date) => string {
  if (!fuseau) return cleMoisLocale;
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: fuseau, year: 'numeric', month: '2-digit' });
  return (d) => {
    const p = f.formatToParts(d);
    return `${p.find((x) => x.type === 'year')?.value}-${p.find((x) => x.type === 'month')?.value}`;
  };
}

/** Écart minimal entre création et ouverture pour entrer dans le délai de prise en charge (Q-17). */
export const DELAI_MINIMAL_PRISE_EN_CHARGE_MS = 60_000;

const STATUTS_FILE_ACTIVE: readonly StatutDossier[] = ['actif', 'en_attente'];
const JOUR_MS = 86_400_000;
const CLES_URGENCE: readonly CleUrgenceStat[] = [...URGENCES, 'non_evaluee'];

/** Agrège des entités simples en statistiques anonymisées. Fonction pure. */
export function calculerStatistiques(entrees: EntreesStatistiques): StatistiquesGlobales {
  const maintenant = entrees.maintenant ?? new Date();
  const dossiers = entrees.dossiers;
  const cleMois = fabriqueCleMois(entrees.fuseau);
  const comptes = entrees.comptes;

  // --- Dossiers ---------------------------------------------------------------
  const parStatut = compteurs(STATUTS_DOSSIER);
  const parDomaine = compteurs(DOMAINES);
  const parUrgence = compteurs(CLES_URGENCE);
  const motifsCloture = compteurs(MOTIFS_CLOTURE);
  const fileParUid = new Map<string, number>();
  const delais: number[] = [];
  const delaisParUrgence = new Map<CleUrgenceStat, number[]>(CLES_URGENCE.map((u) => [u, []]));

  // 12 derniers mois
  const mois: MoisActivite[] = [];
  const [anCourant, moisCourant] = cleMois(maintenant).split('-').map(Number) as [number, number];
  for (let i = 11; i >= 0; i--) {
    const d = new Date(Date.UTC(anCourant, moisCourant - 1 - i, 1));
    mois.push({
      mois: `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`,
      ouvertures: 0,
      clotures: 0,
    });
  }
  const indexMois = new Map(mois.map((m, i) => [m.mois, i]));

  for (const d of dossiers) {
    parStatut[d.statut]++;
    const urgence: CleUrgenceStat = d.urgenceGlobale ?? 'non_evaluee';
    if (STATUTS_FILE_ACTIVE.includes(d.statut)) {
      for (const dom of new Set(d.domaines)) parDomaine[dom]++;
      parUrgence[urgence]++;
      if (d.referentId) fileParUid.set(d.referentId, (fileParUid.get(d.referentId) ?? 0) + 1);
    }

    const cree = instantEnMs(d.creeLe);
    const ouvert = instantEnMs(d.ouvertLe ?? null);
    // Q-17 : un dossier ouvert dès sa création par le personnel (délai nul) n'est pas une prise en charge.
    if (cree !== null && ouvert !== null && ouvert - cree >= DELAI_MINIMAL_PRISE_EN_CHARGE_MS) {
      const jours = (ouvert - cree) / JOUR_MS;
      delais.push(jours);
      delaisParUrgence.get(urgence)?.push(jours);
    }
    if (ouvert !== null) {
      const i = indexMois.get(cleMois(new Date(ouvert)));
      if (i !== undefined) mois[i]!.ouvertures++;
    }
    if (d.cloture) {
      motifsCloture[d.cloture.motif]++;
      const clos = instantEnMs(d.cloture.date);
      if (clos !== null) {
        const i = indexMois.get(cleMois(new Date(clos)));
        if (i !== undefined) mois[i]!.clotures++;
      }
    }
  }

  // --- File active ----------------------------------------------------------
  const noms = new Map((entrees.equipe ?? []).map((m) => [m.uid, m.nom]));
  const fileActive: FileActiveIntervenant[] = [];
  for (const m of entrees.equipe ?? []) {
    if (m.actif === false && !fileParUid.has(m.uid)) continue;
    if (m.role && m.role !== 'intervenant' && !fileParUid.has(m.uid)) continue;
    fileActive.push({ uid: m.uid, nom: m.nom, dossiers: fileParUid.get(m.uid) ?? 0 });
  }
  for (const [uid, n] of fileParUid) {
    if (!noms.has(uid)) fileActive.push({ uid, nom: 'Intervenant·e inconnu·e', dossiers: n });
  }
  fileActive.sort((a, b) => b.dossiers - a.dossiers || a.nom.localeCompare(b.nom, 'fr'));

  // --- Orientations et rendez-vous ----------------------------------------
  const orientationsParStatut = compteurs(STATUTS_ORIENTATION);
  for (const o of entrees.orientations ?? []) orientationsParStatut[o.statut]++;
  const rdvParStatut = compteurs(STATUTS_RDV);
  for (const r of entrees.rendezVous ?? []) rdvParStatut[r.statut]++;
  if (comptes?.dossiersParStatut) Object.assign(parStatut, comptes.dossiersParStatut);
  if (comptes?.motifsCloture) Object.assign(motifsCloture, comptes.motifsCloture);
  if (comptes?.rendezVousParStatut) Object.assign(rdvParStatut, comptes.rendezVousParStatut);
  if (comptes?.orientationsParStatut) Object.assign(orientationsParStatut, comptes.orientationsParStatut);
  const somme = (r: Record<string, number>): number => Object.values(r).reduce((a, b) => a + b, 0);

  // --- Indicateurs d'évolution -------------------------------------------
  const evalsParDossier = new Map<string, { t: number; ind: Partial<Record<Indicateur, number>> }[]>();
  for (const e of entrees.evaluations ?? []) {
    const t = instantEnMs(e.date);
    if (t === null || !e.indicateurs) continue;
    const liste = evalsParDossier.get(e.dossierId) ?? [];
    liste.push({ t, ind: e.indicateurs });
    evalsParDossier.set(e.dossierId, liste);
  }
  const indicateurs = Object.fromEntries(
    INDICATEURS.map((ind): [Indicateur, EvolutionIndicateur] => {
      const initiales: number[] = [];
      const dernieres: number[] = [];
      for (const liste of evalsParDossier.values()) {
        const mesures = liste
          .filter((e) => typeof e.ind[ind] === 'number')
          .sort((a, b) => a.t - b.t)
          .map((e) => e.ind[ind] as number);
        if (mesures.length < 2) continue;
        initiales.push(mesures[0]!);
        dernieres.push(mesures[mesures.length - 1]!);
      }
      const mi = moyenne(initiales);
      const md = moyenne(dernieres);
      return [
        ind,
        {
          initiale: arrondir(mi, 2),
          derniere: arrondir(md, 2),
          evolution: mi === null || md === null ? null : arrondir(md - mi, 2),
          dossiers: initiales.length,
        },
      ];
    }),
  ) as Record<Indicateur, EvolutionIndicateur>;

  return {
    genereLe: maintenant.toISOString(),
    dossiers: {
      total: comptes?.dossiersParStatut ? somme(parStatut) : dossiers.length,
      parStatut,
      parDomaine,
      parUrgence,
    },
    fileActive,
    delais: {
      priseEnChargeMoyenJours: arrondir(moyenne(delais)),
      // Q-18 / S-24 : un délai moyen calculé sur moins de SEUIL dossiers n'est pas stocké.
      priseEnChargeParUrgenceJours: Object.fromEntries(
        CLES_URGENCE.map((u) => {
          const v = delaisParUrgence.get(u) ?? [];
          return [u, v.length < SEUIL_PETITS_EFFECTIFS ? null : arrondir(moyenne(v))];
        }),
      ) as Record<CleUrgenceStat, number | null>,
      echantillon: delais.length,
      echantillonParUrgence: Object.fromEntries(
        CLES_URGENCE.map((u) => [u, delaisParUrgence.get(u)?.length ?? 0]),
      ) as Record<CleUrgenceStat, number>,
    },
    orientations: {
      total: comptes?.orientationsParStatut
        ? somme(orientationsParStatut)
        : (entrees.orientations?.length ?? 0),
      parStatut: orientationsParStatut,
      tauxReussite: pourcentage(
        orientationsParStatut.acceptee,
        orientationsParStatut.acceptee + orientationsParStatut.refusee,
      ),
    },
    rendezVous: {
      total: comptes?.rendezVousParStatut ? somme(rdvParStatut) : (entrees.rendezVous?.length ?? 0),
      parStatut: rdvParStatut,
      tauxAbsence: pourcentage(rdvParStatut.manque, rdvParStatut.realise + rdvParStatut.manque),
    },
    mensuel: mois,
    motifsCloture,
    indicateurs,
    ...(entrees.partiel ? { partiel: true } : {}),
  };
}

/**
 * Masque les petits effectifs (1 à `seuil − 1`) dans les exports : retourne `"< seuil"`.
 * Zéro et les effectifs ≥ seuil sont conservés.
 */
export function masquerPetitsEffectifs(n: number, seuil: number = SEUIL_PETITS_EFFECTIFS): number | string {
  return n > 0 && n < seuil ? `< ${seuil}` : n;
}

/** Identifiants des documents `statistiques/*`. */
export const ID_STATISTIQUES = {
  global: 'global',
  pole: (domaine: Domaine) => `pole_${domaine}`,
  intervenant: (uid: string) => `intervenant_${uid}`,
} as const;
