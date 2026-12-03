/**
 * Recalcul des statistiques anonymisées (`statistiques/global`, `statistiques/pole_{domaine}`,
 * `statistiques/intervenant_{uid}`) à partir de requêtes groupées à projection minimale.
 *
 * Coût : 5 requêtes (runQuery) + 1 commit par tranche de 500 documents. Aucune donnée nominative de
 * personne accompagnée n'est lue (projection) ni écrite.
 */
import {
  calculerStatistiques,
  DOMAINES,
  ID_STATISTIQUES,
  type Domaine,
  type EntreeStatDossier,
  type EntreeStatEvaluation,
  type MotifCloture,
  type StatutDossier,
  type StatutOrientation,
  type StatutRendezVous,
  type Urgence,
} from '@diane/shared';

import { enMs, HEURE_SERVEUR, type DocFs, type Ecriture, type Firestore } from '../lib/firestore';

const LIMITE_LECTURE = 20_000;

/** Identifiant du dossier parent d'un document de sous-collection (`dossiers/{id}/…`). */
const dossierParent = (chemin: string): string => chemin.split('/')[1] ?? '';

const chaines = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];

export async function recalculerStatistiques(
  fs: Firestore,
  maintenant: Date = new Date(),
): Promise<{ genereLe: string; documents: number }> {
  const [dossiersBruts, orientationsBrutes, rdvBruts, evaluationsBrutes, equipeBrute] = await Promise.all([
    fs.requete({
      collection: 'dossiers',
      champs: [
        'statut',
        'domaines',
        'urgenceGlobale',
        'referentId',
        'equipeIds',
        'creeLe',
        'ouvertLe',
        'cloture.date',
        'cloture.motif',
      ],
      limite: LIMITE_LECTURE,
    }),
    fs.requete({
      collection: 'orientations',
      tousDescendants: true,
      champs: ['statut', 'domaine'],
      limite: LIMITE_LECTURE,
    }),
    fs.requete({
      collection: 'rendezVous',
      champs: ['statut', 'intervenantIds', 'dossierId'],
      limite: LIMITE_LECTURE,
    }),
    fs.requete({
      collection: 'evaluations',
      tousDescendants: true,
      champs: ['date', 'indicateurs'],
      limite: LIMITE_LECTURE,
    }),
    fs.requete({ collection: 'equipe', champs: ['nom', 'prenom', 'role', 'actif', 'poles'], limite: 2000 }),
  ]);

  const dossiers: (EntreeStatDossier & { equipeIds: string[] })[] = dossiersBruts.map((d) => {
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

  const globales = calculerStatistiques({
    dossiers,
    orientations,
    rendezVous,
    evaluations,
    equipe,
    maintenant,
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
        equipe,
        maintenant,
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
        equipe: [m],
        maintenant,
      }),
      { type: 'intervenant', uid: m.uid },
    );
  }

  for (let i = 0; i < ecritures.length; i += 500) await fs.ecrireLot(ecritures.slice(i, i + 500));
  return { genereLe: globales.genereLe, documents: ecritures.length };
}
