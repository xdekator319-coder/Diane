/**
 * DELETE /api/admin/dossiers/:id          superadmin — effacement définitif (Firestore + R2), par lots
 * GET    /api/admin/dossiers/:id/export   superadmin ou équipe du dossier — export complet JSON (droit d'accès)
 */
import {
  parametresDossierSchema,
  peut,
  requeteEffacerDossierSchema,
  reponseEffacerDossierSchema,
  reponseExportDossierSchema,
  type Capacite,
  type ContextePermission,
} from '@diane/shared';
import { Hono } from 'hono';

import type { AppEnv } from '../env';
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
import { retirerDuTableau, SUPPRIMER, versJson, type DocFs, type Ecriture } from '../lib/firestore';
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

  const doc = await fs.lire(`dossiers/${id}`);
  if (!doc) throw new ErreurHttp('introuvable', 'Dossier introuvable.');
  const dossier = dossierDepuisDoc(doc);
  if (corps.confirmationNumero.trim().toUpperCase() !== dossier.numero.toUpperCase()) {
    throw new ErreurHttp('requete_invalide', 'Le numéro de confirmation ne correspond pas au dossier.');
  }

  // 1. Inventaire (requêtes en parallèle, projection minimale).
  const limite = MAX_SUPPRESSIONS_PAR_APPEL + 1;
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
      limite: 200,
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
      champs: ['__name__'],
      limite: 20,
    }),
  ]);

  // 2. Fichiers R2 (les liaisons Cloudflare ne comptent pas dans les 50 sous-requêtes externes).
  const prefixe = `dossiers/${id}/`;
  let fichiersSupprimes = 0;
  const liste = await c.env.DOCUMENTS.list({ prefix: prefixe, limit: 1000 });
  if (liste.objects.length > 0) {
    await c.env.DOCUMENTS.delete(liste.objects.map((o) => o.key));
    fichiersSupprimes = liste.objects.length;
  }
  const r2Reste = liste.truncated;

  // 3. Écritures : liaisons à défaire d'abord, puis suppressions.
  const ecritures: Ecriture[] = [];
  const uidsBeneficiaires = new Set<string>(comptes.map((u) => u.id));
  if (dossier.beneficiaireUid) uidsBeneficiaires.add(dossier.beneficiaireUid);
  for (const uid of uidsBeneficiaires) {
    // Dissociation et désactivation du compte bénéficiaire (le compte n'est pas supprimé : trace d'accès).
    ecritures.push({
      type: 'modifier',
      chemin: `utilisateurs/${uid}`,
      champs: { actif: false, dossierId: SUPPRIMER },
    });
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

  const budget = MAX_SUPPRESSIONS_PAR_APPEL;
  const termine = ecritures.length <= budget && !r2Reste;
  const lot = ecritures.slice(0, budget);
  let documentsSupprimes = 0;
  for (let i = 0; i < lot.length; i += 500) {
    const tranche = lot.slice(i, i + 500);
    const { reussies } = await fs.ecrireLotNonAtomique(tranche);
    documentsSupprimes += Math.min(reussies, tranche.filter((e) => e.type === 'supprimer').length);
  }

  // 4. Comptes d'authentification des bénéficiaires : désactivés et sessions révoquées.
  if (uidsBeneficiaires.size > 0) {
    const idt = identiteServeur(c.env);
    await Promise.all(
      [...uidsBeneficiaires].slice(0, 5).map((uid) => idt.desactiver(uid, true).catch(() => undefined)),
    );
  }

  // 5. Le document du dossier est supprimé en dernier (permet la reprise tant qu'il reste des éléments).
  const final: Ecriture[] = [];
  if (termine) {
    final.push({ type: 'supprimer', chemin: `dossiers/${id}` });
    documentsSupprimes += 1;
  }
  final.push(
    ecritureAudit({
      acteur,
      action: 'effacement',
      cible: { type: 'dossier', id },
      details: `${termine ? 'Effacement définitif terminé' : 'Effacement définitif en cours'} : ${documentsSupprimes} document(s), ${fichiersSupprimes} fichier(s). Motif : ${corps.motif}`,
    }),
  );
  await fs.ecrireLot(final);

  return c.json(
    reponseEffacerDossierSchema.parse({ ok: true, documentsSupprimes, fichiersSupprimes, termine }),
  );
});

/** Capacité de lecture requise pour chaque sous-collection exportée (hors notes et documents, filtrés au cas par cas). */
const CAPACITE_EXPORT: Record<Exclude<SousCollectionDossier, 'notes' | 'documents' | 'interne'>, Capacite> = {
  contacts: 'dossier.lireBase',
  foyer: 'dossier.lireBase',
  consentements: 'dossier.lireBase',
  evaluations: 'dossier.lireSensible',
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
  if (acteur.role !== 'superadmin' && !dossier.equipeIds.includes(acteur.uid)) {
    // Même réponse qu'un dossier inexistant : ne révèle pas l'existence du dossier.
    throw new ErreurHttp('introuvable', 'Dossier introuvable.');
  }
  const ctx = contexteDossier(dossier, { securite: c.var.configSecurite });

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
  sousCollections.rendezVous = rdv.map((d) => ({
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
