/**
 * DELETE /api/admin/dossiers/:id          superadmin — effacement définitif (Firestore + R2 + comptes), par lots
 * GET    /api/admin/dossiers/:id/export   superadmin, ou personnel de l'équipe qui pilote le suivi — export JSON
 */
import {
  estPersonnel,
  parametresDossierSchema,
  peut,
  requeteEffacerDossierSchema,
  reponseEffacerDossierSchema,
  reponseExportDossierSchema,
  type Capacite,
  type ContextePermission,
} from '@diane/shared';
import { Hono } from 'hono';

import type { AppEnv, Env } from '../env';
import type { ActeurApi } from '../lib/acteur';
import { ecritureAudit } from '../lib/audit';
import { authentifier, exigerRole } from '../lib/auth';
import {
  contexteDossier,
  dossierDepuisDoc,
  SOUS_COLLECTIONS_DOSSIER,
  type SousCollectionDossier,
} from '../lib/dossiers';
import { ErreurHttp } from '../lib/erreurs';
import {
  retirerDuTableau,
  SUPPRIMER,
  versJson,
  type DocFs,
  type Ecriture,
  type Firestore,
} from '../lib/firestore';
import { ErreurIdentite } from '../lib/identite';
import { firestoreServeur, identiteServeur } from '../lib/services';
import { lireJson, lireParametres } from '../lib/validation';

export const routesAdminDossiers = new Hono<AppEnv>();

routesAdminDossiers.use('*', authentifier());

/** Écritures maximales par appel (3 batchWrite de 500) : borne les sous-requêtes et le temps CPU. */
export const MAX_SUPPRESSIONS_PAR_APPEL = 1500;

routesAdminDossiers.delete('/:id', exigerRole('superadmin'), async (c) => {
  const { id } = lireParametres(c, parametresDossierSchema);
  const corps = await lireJson(c, requeteEffacerDossierSchema);
  const acteur = c.var.acteur;
  const fs = firestoreServeur(c.env);

  // Un pré-dossier fusionné dans ce dossier (`fusionneVers`) contient encore l'identité déclarée : il est
  // effacé d'abord, par le même mécanisme (S-13). Lu avec le dossier : une seule sous-requête de plus.
  const [doc, fusionnes] = await Promise.all([
    fs.lire(`dossiers/${id}`),
    fs.requete({
      collection: 'dossiers',
      filtres: [['fusionneVers', '==', id]],
      champs: ['__name__'],
      limite: 1,
    }),
  ]);
  if (!doc) throw new ErreurHttp('introuvable', 'Dossier introuvable.');
  const principal = dossierDepuisDoc(doc);
  if (corps.confirmationNumero.trim().toUpperCase() !== principal.numero.toUpperCase()) {
    throw new ErreurHttp('requete_invalide', 'Le numéro de confirmation ne correspond pas au dossier.');
  }
  const pre = fusionnes[0] ? await fs.lire(fusionnes[0].chemin) : null;
  const dossier = pre ? dossierDepuisDoc(pre) : principal;
  const cible = dossier.id;
  const bilan = await effacerUnDossier(c.env, fs, dossier);
  const termine = !pre && bilan.termine;

  // Journal : catégorie fermée, sans le motif libre (il peut contenir des données personnelles) ni
  // l'identité ; seuls subsistent l'identifiant, l'acteur, la date et les volumes (S-13).
  await fs.ecrireLot([
    ecritureAudit({
      acteur,
      action: 'effacement',
      cible: { type: 'dossier', id },
      details: `${termine ? 'Effacement définitif terminé' : 'Effacement définitif en cours'}${
        pre ? ` (pré-dossier fusionné ${cible})` : ''
      } : ${bilan.documentsSupprimes} document(s), ${bilan.fichiersSupprimes} fichier(s), ${
        bilan.comptesSupprimes
      } compte(s) du portail. Motif consigné hors journal.`,
    }),
  ]);

  return c.json(
    reponseEffacerDossierSchema.parse({
      ok: true,
      documentsSupprimes: bilan.documentsSupprimes,
      fichiersSupprimes: bilan.fichiersSupprimes,
      termine,
    }),
  );
});

/**
 * Efface un dossier par lots, de façon idempotente (S-13 / Q-36) : rappeler jusqu'à `termine`.
 * Aucune borne silencieuse : toute requête d'inventaire qui atteint sa limite rend `termine: false`.
 *
 * Effacé : sous-collections, fichiers R2, rendez-vous du dossier (créneaux libérés), participation aux
 * rendez-vous de groupe, tâches, notifications, comptes du portail (Auth + profil), document du dossier.
 * Conservé : le journal d'audit (identifiants, acteurs, dates, volumes ; aucune identité ni motif libre) et
 * le journal des courriels (adresses masquées).
 */
async function effacerUnDossier(
  env: Env,
  fs: Firestore,
  dossier: ReturnType<typeof dossierDepuisDoc>,
): Promise<{
  termine: boolean;
  documentsSupprimes: number;
  fichiersSupprimes: number;
  comptesSupprimes: number;
}> {
  const id = dossier.id;
  const limite = MAX_SUPPRESSIONS_PAR_APPEL + 1;
  const LIMITE_PARTICIPANT = 200;
  const LIMITE_COMPTES = 20;
  const [sous, rdvLies, rdvParticipant, taches, notifications, comptes] = await Promise.all([
    Promise.all(
      SOUS_COLLECTIONS_DOSSIER.map((col) =>
        fs.requete({ collection: col, champs: ['__name__'], limite }, { parent: `dossiers/${id}` }),
      ),
    ),
    fs.requete({
      collection: 'rendezVous',
      filtres: [['dossierId', '==', id]],
      champs: ['creneauId'],
      limite,
    }),
    fs.requete({
      collection: 'rendezVous',
      filtres: [['participantsDossierIds', 'array-contains', id]],
      champs: ['__name__'],
      limite: LIMITE_PARTICIPANT,
    }),
    fs.requete({ collection: 'taches', filtres: [['dossierId', '==', id]], champs: ['__name__'], limite }),
    fs.requete({
      collection: 'notifications',
      filtres: [['dossierId', '==', id]],
      champs: ['__name__'],
      limite,
    }),
    fs.requete({
      collection: 'utilisateurs',
      filtres: [['dossierId', '==', id]],
      champs: ['role'],
      limite: LIMITE_COMPTES,
    }),
  ]);

  // 1. Comptes du portail : supprimés d'Authentication AVANT toute dissociation (un échec laisse le lien
  //    en place, l'appel suivant reprend). Jamais un compte du personnel.
  const uids = new Set<string>(comptes.filter((u) => u.donnees.role === 'beneficiaire').map((u) => u.id));
  if (dossier.beneficiaireUid) uids.add(dossier.beneficiaireUid);
  const profils = uids.size > 0 ? await fs.lireLot([...uids].map((u) => `utilisateurs/${u}`)) : new Map();
  const beneficiaires = [...uids].filter((u) => {
    const p = profils.get(`utilisateurs/${u}`) as DocFs | null | undefined;
    return !p || p.donnees.role === 'beneficiaire';
  });
  const idt = identiteServeur(env);
  const resultats = await Promise.allSettled(
    beneficiaires.map((u) =>
      idt.supprimer(u).catch((e: unknown) => {
        if (e instanceof ErreurIdentite && e.code.startsWith('USER_NOT_FOUND')) return;
        throw e;
      }),
    ),
  );
  if (resultats.some((r) => r.status === 'rejected')) {
    throw new ErreurHttp('service_indisponible', 'Un compte du portail n’a pas pu être supprimé. Réessayez.');
  }

  // 2. Fichiers R2 (liaison Cloudflare : hors des 50 sous-requêtes externes).
  const liste = await env.DOCUMENTS.list({ prefix: `dossiers/${id}/`, limit: 1000 });
  if (liste.objects.length > 0) await env.DOCUMENTS.delete(liste.objects.map((o) => o.key));
  const fichiersSupprimes = liste.objects.length;

  // 3. Écritures : liaisons à défaire, puis suppressions.
  const ecritures: Ecriture[] = [];
  for (const u of beneficiaires) {
    if (profils.get(`utilisateurs/${u}`)) ecritures.push({ type: 'supprimer', chemin: `utilisateurs/${u}` });
  }
  for (const r of rdvLies) {
    const creneauId = r.donnees.creneauId;
    if (typeof creneauId === 'string' && creneauId) {
      ecritures.push({
        type: 'modifier',
        chemin: `creneaux/${creneauId}`,
        champs: { statut: 'libre', rendezVousId: SUPPRIMER },
      });
    }
  }
  for (const r of rdvParticipant) {
    if (rdvLies.some((x) => x.id === r.id)) continue;
    ecritures.push({
      type: 'modifier',
      chemin: r.chemin,
      champs: { participantsDossierIds: retirerDuTableau(id) },
    });
  }
  const aSupprimer: DocFs[] = [...sous.flat(), ...rdvLies, ...taches, ...notifications];
  for (const d of aSupprimer) ecritures.push({ type: 'supprimer', chemin: d.chemin });

  const borneAtteinte =
    sous.some((l) => l.length >= limite) ||
    [rdvLies, taches, notifications].some((l) => l.length >= limite) ||
    rdvParticipant.length >= LIMITE_PARTICIPANT ||
    comptes.length >= LIMITE_COMPTES;
  const termine = ecritures.length <= MAX_SUPPRESSIONS_PAR_APPEL && !liste.truncated && !borneAtteinte;
  const lot = ecritures.slice(0, MAX_SUPPRESSIONS_PAR_APPEL);
  let documentsSupprimes = 0;
  for (let i = 0; i < lot.length; i += 500) {
    const tranche = lot.slice(i, i + 500);
    const { reussies, echecs } = await fs.ecrireLotNonAtomique(tranche);
    documentsSupprimes += Math.min(reussies, tranche.filter((e) => e.type === 'supprimer').length);
    if (echecs > 0) return { termine: false, documentsSupprimes, fichiersSupprimes, comptesSupprimes: 0 };
  }

  // 4. Le document du dossier en dernier (la reprise reste possible tant qu'il reste des éléments).
  if (termine) {
    await fs.ecrireLot([{ type: 'supprimer', chemin: `dossiers/${id}` }]);
    documentsSupprimes += 1;
  }
  return { termine, documentsSupprimes, fichiersSupprimes, comptesSupprimes: beneficiaires.length };
}

/** Capacité de lecture requise pour chaque sous-collection exportée (hors notes et documents, filtrés au cas par cas). */
const CAPACITE_EXPORT: Record<Exclude<SousCollectionDossier, 'notes' | 'documents' | 'interne'>, Capacite> = {
  contacts: 'dossier.lireBase',
  foyer: 'dossier.lireBase',
  consentements: 'dossier.lireBase',
  evaluations: 'dossier.lireSensible',
  // Bilans de clôture archivés à la réouverture (N-06) : lecture « sensible », comme dans les règles.
  clotures: 'dossier.lireSensible',
  historique: 'dossier.lireSensible',
  objectifs: 'plan.lire',
  etapes: 'plan.lire',
  planRevisions: 'plan.lire',
  orientations: 'orientation.lire',
  messages: 'message.lire',
};

function lisible(acteur: ActeurApi, col: SousCollectionDossier, d: DocFs, ctx: ContextePermission): boolean {
  if (acteur.role === 'superadmin') return true;
  if (col === 'interne') return false;
  if (col === 'notes') {
    const n = d.donnees;
    return peut(acteur, 'note.lire', {
      ...ctx,
      note: {
        confidentialite: n.confidentialite === 'equipe' ? 'equipe' : 'confidentielle',
        cercle: Array.isArray(n.cercle) ? (n.cercle as string[]) : [],
        auteurId: typeof n.auteurId === 'string' ? n.auteurId : '',
      },
    });
  }
  if (col === 'documents') {
    return peut(acteur, 'document.lire', {
      ...ctx,
      document: { sensibilite: d.donnees.sensibilite === 'administratif' ? 'administratif' : 'sensible' },
    });
  }
  // Plan : le contexte `plan` n'intervient que pour le bénéficiaire (non concerné ici).
  return peut(acteur, CAPACITE_EXPORT[col], ctx);
}

routesAdminDossiers.get('/:id/export', async (c) => {
  const { id } = lireParametres(c, parametresDossierSchema);
  const acteur = c.var.acteur;
  const fs = firestoreServeur(c.env);
  const doc = await fs.lire(`dossiers/${id}`);
  if (!doc) throw new ErreurHttp('introuvable', 'Dossier introuvable.');
  const dossier = dossierDepuisDoc(doc);
  const ctx = contexteDossier(dossier, { securite: c.var.configSecurite });
  // S-03 : appartenance à l'équipe ET capacités (personnel qui pilote le suivi) ; un bénévole ou un compte
  // tiers ajouté à `equipeIds` n'obtient rien.
  if (
    acteur.role !== 'superadmin' &&
    !(
      estPersonnel(acteur.role) &&
      dossier.equipeIds.includes(acteur.uid) &&
      peut(acteur, 'dossier.lireBase', ctx) &&
      peut(acteur, 'dossier.piloter', { ...ctx, pilotage: 'statut' })
    )
  ) {
    // Même réponse qu'un dossier inexistant : ne révèle pas l'existence du dossier.
    throw new ErreurHttp('introuvable', 'Dossier introuvable.');
  }

  const [sous, rdv] = await Promise.all([
    Promise.all(
      SOUS_COLLECTIONS_DOSSIER.map((col) =>
        fs.requete({ collection: col, limite: 2000 }, { parent: `dossiers/${id}` }),
      ),
    ),
    fs.requete({ collection: 'rendezVous', filtres: [['dossierId', '==', id]], limite: 2000 }),
  ]);

  const sousCollections: Record<string, Record<string, unknown>[]> = {};
  const fichiers: { documentId: string; nomOriginal: string; mime: string; taille: number }[] = [];
  SOUS_COLLECTIONS_DOSSIER.forEach((col, i) => {
    const docs = (sous[i] ?? []).filter((d) => lisible(acteur, col, d, ctx));
    sousCollections[col] = docs.map((d) => ({
      id: d.id,
      ...(versJson(d.donnees) as Record<string, unknown>),
    }));
    if (col === 'documents') {
      for (const d of docs) {
        const f = d.donnees.fichier as
          { nomOriginal?: unknown; mime?: unknown; taille?: unknown } | undefined;
        if (
          f &&
          typeof f.nomOriginal === 'string' &&
          typeof f.mime === 'string' &&
          typeof f.taille === 'number'
        ) {
          fichiers.push({ documentId: d.id, nomOriginal: f.nomOriginal, mime: f.mime, taille: f.taille });
        }
      }
    }
  });
  // S-03 : rendez-vous filtrés par le droit de lecture de l'agenda.
  sousCollections.rendezVous = rdv
    .filter((d) =>
      peut(acteur, 'agenda.lire', {
        ...ctx,
        rendezVous: {
          beneficiaireUid: typeof d.donnees.beneficiaireUid === 'string' ? d.donnees.beneficiaireUid : null,
        },
      } as ContextePermission),
    )
    .map((d) => ({
      id: d.id,
      ...(versJson(d.donnees) as Record<string, unknown>),
    }));

  await fs.ecrireLot([
    ecritureAudit({
      acteur,
      action: 'export',
      cible: { type: 'dossier', id, dossierId: id },
      details: 'Export complet du dossier (droit d’accès)',
    }),
  ]);

  return c.json(
    reponseExportDossierSchema.parse({
      exporteLe: new Date().toISOString(),
      dossierId: id,
      dossier: versJson(dossier.donnees),
      sousCollections,
      fichiers,
    }),
  );
});
