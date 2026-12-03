/**
 * Recalcul des statistiques anonymisées (`statistiques/global`, `statistiques/pole_{domaine}`,
 * `statistiques/intervenant_{uid}`) — Q-01 :
 *
 * - Marqueur `systeme/statistiques.dernierCalcul` : si aucun dossier, rendez-vous, orientation ou évaluation
 *   n'a été modifié depuis (`modifieLe >`, 4 agrégations `count`), le calcul est sauté — sauf `forcer` ou
 *   dernier calcul complet de plus de 7 jours.
 * - Compteurs globaux exacts par agrégation (`runAggregationQuery`, sans rapatrier les documents) :
 *   dossiers par statut, motifs de clôture, rendez-vous par statut, orientations par statut.
 * - Lectures bornées par PÉRIODE (13 mois glissants) et par plafond `LIMITE_LECTURE` : dossiers actifs ou en
 *   attente (répartitions, file active), dossiers ouverts ou clos sur la période (mensuel, délais),
 *   rendez-vous, orientations et évaluations de la période (pôles, intervenants, indicateurs).
 * - Une lecture qui atteint son plafond rend `partiel: true` (jamais de troncature silencieuse).
 *
 * Sous-requêtes : 1 lecture groupée + 4 agrégations (marqueur) + 22 agrégations + 7 requêtes + 1 commit
 * ≈ 35 (+ jeton). Aucune donnée nominative de personne accompagnée n'est lue (projection) ni écrite.
 */
import {
  calculerStatistiques,
  DOMAINES,
  ID_STATISTIQUES,
  MOTIFS_CLOTURE,
  STATUTS_DOSSIER,
  STATUTS_ORIENTATION,
  STATUTS_RDV,
  type Domaine,
  type EntreeStatDossier,
  type EntreeStatEvaluation,
  type MotifCloture,
  type StatutDossier,
  type StatutOrientation,
  type StatutRendezVous,
  type Urgence,
} from '@diane/shared';

import { configDepuisDoc } from '../lib/config';
import {
  enMs,
  HEURE_SERVEUR,
  HorodatageFs,
  type DocFs,
  type Ecriture,
  type Filtre,
  type Firestore,
  type Requete,
} from '../lib/firestore';

/** Plafond de chaque lecture de documents (au-delà : `partiel`). */
export const LIMITE_LECTURE = 3_000;
/** Période couverte par les lectures de détail (mois). */
export const PERIODE_MOIS = 13;
/** Recalcul complet forcé au moins tous les N jours, même sans modification détectée. */
export const RECALCUL_FORCE_JOURS = 7;
export const CHEMIN_MARQUEUR = 'systeme/statistiques';

const JOUR = 86_400_000;

/** Identifiant du dossier parent d'un document de sous-collection (`dossiers/{id}/…`). */
const dossierParent = (chemin: string): string => chemin.split('/')[1] ?? '';

const chaines = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];

export interface ResultatRecalcul {
  genereLe: string;
  documents: number;
  /** `false` : aucune modification depuis le dernier calcul, statistiques conservées. */
  recalcule: boolean;
  partiel: boolean;
}

export async function recalculerStatistiques(
  fs: Firestore,
  maintenant: Date = new Date(),
  o: { forcer?: boolean } = {},
): Promise<ResultatRecalcul> {
  const debutCalcul = HorodatageFs.depuisDate(maintenant);
  const lus = await fs.lireLot([CHEMIN_MARQUEUR, 'config/organisme']);
  const marqueur = lus.get(CHEMIN_MARQUEUR)?.donnees ?? {};
  const fuseau = configDepuisDoc('organisme', lus.get('config/organisme')).fuseauHoraire;

  // --- Marqueur : rien n'a changé ? -------------------------------------------------------------------
  const dernier = marqueur.dernierCalcul;
  const dernierMs = enMs(dernier);
  const recent = dernierMs !== null && maintenant.getTime() - dernierMs < RECALCUL_FORCE_JOURS * JOUR;
  if (!o.forcer && dernier instanceof HorodatageFs && recent) {
    const depuis: Filtre = ['modifieLe', '>', dernier];
    const changements = await Promise.all([
      fs.compter({ collection: 'dossiers', filtres: [depuis], limite: 1 }),
      fs.compter({ collection: 'rendezVous', filtres: [depuis], limite: 1 }),
      fs.compter({ collection: 'orientations', tousDescendants: true, filtres: [depuis], limite: 1 }),
      fs.compter({ collection: 'evaluations', tousDescendants: true, filtres: [depuis], limite: 1 }),
    ]);
    if (changements.every((n) => n === 0)) {
      return {
        genereLe: new Date(dernierMs).toISOString(),
        documents: 0,
        recalcule: false,
        partiel: marqueur.partiel === true,
      };
    }
  }

  // --- Compteurs exacts par agrégation ---------------------------------------------------------------
  const compterPar = async <K extends string>(
    q: Omit<Requete, 'filtres'>,
    champ: string,
    valeurs: readonly K[],
  ): Promise<Record<K, number>> => {
    const n = await Promise.all(valeurs.map((v) => fs.compter({ ...q, filtres: [[champ, '==', v]] })));
    return Object.fromEntries(valeurs.map((v, i) => [v, n[i]!])) as Record<K, number>;
  };

  // --- Lectures bornées par période ------------------------------------------------------------------
  const depuisPeriode = new Date(maintenant.getTime() - PERIODE_MOIS * 31 * JOUR);
  const lire = (q: Requete): Promise<DocFs[]> => fs.requete({ ...q, limite: LIMITE_LECTURE });
  const champsDossier = [
    'statut',
    'domaines',
    'urgenceGlobale',
    'referentId',
    'equipeIds',
    'creeLe',
    'ouvertLe',
    'cloture.date',
    'cloture.motif',
  ];
  const [
    dossiersParStatut,
    motifsCloture,
    rendezVousParStatut,
    orientationsParStatut,
    actifs,
    ouverts,
    clos,
    rdvBruts,
    orientationsBrutes,
    evaluationsBrutes,
    equipeBrute,
  ] = await Promise.all([
    compterPar({ collection: 'dossiers' }, 'statut', STATUTS_DOSSIER),
    compterPar({ collection: 'dossiers' }, 'cloture.motif', MOTIFS_CLOTURE),
    compterPar({ collection: 'rendezVous' }, 'statut', STATUTS_RDV),
    compterPar({ collection: 'orientations', tousDescendants: true }, 'statut', STATUTS_ORIENTATION),
    lire({
      collection: 'dossiers',
      filtres: [['statut', 'in', ['actif', 'en_attente']]],
      champs: champsDossier,
    }),
    lire({ collection: 'dossiers', filtres: [['ouvertLe', '>=', depuisPeriode]], champs: champsDossier }),
    lire({ collection: 'dossiers', filtres: [['cloture.date', '>=', depuisPeriode]], champs: champsDossier }),
    lire({
      collection: 'rendezVous',
      filtres: [['debut', '>=', depuisPeriode]],
      champs: ['statut', 'intervenantIds', 'dossierId'],
    }),
    lire({
      collection: 'orientations',
      tousDescendants: true,
      filtres: [['creeLe', '>=', depuisPeriode]],
      champs: ['statut', 'domaine'],
    }),
    lire({
      collection: 'evaluations',
      tousDescendants: true,
      filtres: [['date', '>=', depuisPeriode]],
      champs: ['date', 'indicateurs'],
    }),
    fs.requete({ collection: 'equipe', champs: ['nom', 'prenom', 'role', 'actif', 'poles'], limite: 2000 }),
  ]);
  const partiel = [actifs, ouverts, clos, rdvBruts, orientationsBrutes, evaluationsBrutes].some(
    (l) => l.length >= LIMITE_LECTURE,
  );

  const parId = new Map<string, DocFs>();
  for (const d of [...actifs, ...ouverts, ...clos]) parId.set(d.id, d);
  const dossiers: (EntreeStatDossier & { equipeIds: string[] })[] = [...parId.values()].map((d) => {
    const x = d.donnees;
    const cl = x.cloture as { date?: unknown; motif?: unknown } | undefined;
    const clotureDate = enMs(cl?.date);
    return {
      id: d.id,
      statut: String(x.statut ?? 'actif') as StatutDossier,
      domaines: chaines(x.domaines) as Domaine[],
      urgenceGlobale: (typeof x.urgenceGlobale === 'string' ? x.urgenceGlobale : null) as Urgence | null,
      referentId: typeof x.referentId === 'string' ? x.referentId : null,
      equipeIds: chaines(x.equipeIds),
      creeLe: enMs(x.creeLe) ?? maintenant.getTime(),
      ouvertLe: enMs(x.ouvertLe),
      cloture:
        cl && clotureDate !== null && typeof cl.motif === 'string'
          ? { date: clotureDate, motif: cl.motif as MotifCloture }
          : null,
    };
  });
  const orientations = orientationsBrutes.map((o) => ({
    dossierId: dossierParent(o.chemin),
    statut: String(o.donnees.statut) as StatutOrientation,
    domaine: o.donnees.domaine as Domaine | undefined,
  }));
  const rendezVous = rdvBruts.map((r) => ({
    statut: String(r.donnees.statut) as StatutRendezVous,
    intervenantIds: chaines(r.donnees.intervenantIds),
    dossierId: typeof r.donnees.dossierId === 'string' ? r.donnees.dossierId : null,
  }));
  const evaluations: EntreeStatEvaluation[] = evaluationsBrutes
    .map((e: DocFs) => ({
      dossierId: dossierParent(e.chemin),
      date: enMs(e.donnees.date) ?? 0,
      indicateurs: (e.donnees.indicateurs ?? null) as EntreeStatEvaluation['indicateurs'],
    }))
    .filter((e) => e.date > 0);
  const equipe = equipeBrute.map((m) => ({
    uid: m.id,
    nom: `${String(m.donnees.prenom ?? '')} ${String(m.donnees.nom ?? '')}`.trim(),
    role: typeof m.donnees.role === 'string' ? m.donnees.role : undefined,
    actif: m.donnees.actif !== false,
  }));

  const ecritures: Ecriture[] = [];
  const ecrire = (id: string, stats: object, perimetre: Record<string, string>): void => {
    ecritures.push({
      type: 'remplacer',
      chemin: `statistiques/${id}`,
      donnees: { ...stats, perimetre, majLe: HEURE_SERVEUR },
    });
  };
  const commun = { equipe, maintenant, fuseau, ...(partiel ? { partiel } : {}) };

  const globales = calculerStatistiques({
    dossiers,
    orientations,
    rendezVous,
    evaluations,
    ...commun,
    comptes: { dossiersParStatut, motifsCloture, rendezVousParStatut, orientationsParStatut },
  });
  ecrire(ID_STATISTIQUES.global, globales, { type: 'global' });

  for (const dom of DOMAINES) {
    const ds = dossiers.filter((d) => d.domaines.includes(dom));
    const ids = new Set(ds.map((d) => d.id));
    ecrire(
      ID_STATISTIQUES.pole(dom),
      calculerStatistiques({
        dossiers: ds,
        orientations: orientations.filter((o) => o.domaine === dom || (!o.domaine && ids.has(o.dossierId))),
        rendezVous: rendezVous.filter((r) => r.dossierId !== null && ids.has(r.dossierId)),
        evaluations: evaluations.filter((e) => ids.has(e.dossierId)),
        ...commun,
      }),
      { type: 'pole', domaine: dom },
    );
  }

  for (const m of equipe) {
    if (m.role !== 'intervenant' || !m.actif) continue;
    const ds = dossiers.filter((d) => d.referentId === m.uid || d.equipeIds.includes(m.uid));
    const ids = new Set(ds.map((d) => d.id));
    ecrire(
      ID_STATISTIQUES.intervenant(m.uid),
      calculerStatistiques({
        dossiers: ds,
        orientations: orientations.filter((o) => ids.has(o.dossierId)),
        rendezVous: rendezVous.filter((r) => r.intervenantIds.includes(m.uid)),
        evaluations: evaluations.filter((e) => ids.has(e.dossierId)),
        ...commun,
        equipe: [m],
      }),
      { type: 'intervenant', uid: m.uid },
    );
  }

  ecritures.push({
    type: 'remplacer',
    chemin: CHEMIN_MARQUEUR,
    // Instant de DÉBUT du calcul : une modification concurrente sera vue au prochain passage.
    donnees: { dernierCalcul: debutCalcul, partiel, majLe: HEURE_SERVEUR },
  });
  for (let i = 0; i < ecritures.length; i += 500) await fs.ecrireLot(ecritures.slice(i, i + 500));
  return { genereLe: globales.genereLe, documents: ecritures.length - 1, recalcule: true, partiel };
}
