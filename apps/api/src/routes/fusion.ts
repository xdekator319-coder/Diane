/**
 * POST /api/portail/fusion — rattachement d'un pré-dossier (doublon d'une personne déjà suivie) à un dossier
 * existant, par un membre du personnel habilité à valider les pré-dossiers
 * (`dossier.piloter` avec `pilotage: 'validation_pre_dossier'`, sur les deux dossiers).
 *
 * 1. Pièces : métadonnées recréées sous la cible (même identifiant), objets R2 copiés
 *    `dossiers/{pre}/{doc}` → `dossiers/{cible}/{doc}` puis supprimés de la source APRÈS validation du commit.
 *    Au plus `MAX_PIECES_PAR_APPEL` pièces par appel : au-delà, `{ termine: false }` et le client rappelle.
 * 2. Une fois toutes les pièces déplacées : consentement(s) et évaluation « besoins exprimés »
 *    (`autoEvaluation: true`) recopiés dans la cible ; rendez-vous du pré-dossier rattachés à la cible ;
 *    lien du compte (`beneficiaireUid` de la cible, `utilisateurs/{uid}.dossierId`) ; pré-dossier passé à
 *    `refuse` avec `fusionneVers` (et sans `beneficiaireUid`) ; journal d'audit sur les deux dossiers.
 *
 * Sous-requêtes (pire cas) : authentification ≤ 3, lecture 1, inventaire 1, R2 2 × 8 + 1, commits 2,
 * requêtes finales 3 → ≈ 30.
 */
import {
  cleR2Fichier,
  estPersonnel,
  peut,
  reponseFusionPreDossierSchema,
  requeteFusionPreDossierSchema,
  type ContextePermission,
} from '@diane/shared';
import { Hono } from 'hono';

import type { AppEnv } from '../env';
import { ecritureAudit } from '../lib/audit';
import { authentifier } from '../lib/auth';
import { contexteDossier, dossierDepuisDoc } from '../lib/dossiers';
import { ErreurHttp } from '../lib/erreurs';
import { ErreurFirestore, HEURE_SERVEUR, SUPPRIMER, type Ecriture } from '../lib/firestore';
import { firestoreServeur } from '../lib/services';
import { lireJson } from '../lib/validation';

export const routesFusion = new Hono<AppEnv>();

/** Pièces déplacées au plus par appel (2 opérations R2 chacune + 1 suppression groupée). */
export const MAX_PIECES_PAR_APPEL = 8;

const reponse = (documentsDeplaces: number, termine: boolean) =>
  reponseFusionPreDossierSchema.parse({ ok: true, documentsDeplaces, termine });

routesFusion.post('/', authentifier(), async (c) => {
  const corps = await lireJson(c, requeteFusionPreDossierSchema);
  const a = c.var.acteur;
  if (!estPersonnel(a.role)) throw new ErreurHttp('acces_refuse');
  if (corps.preDossierId === corps.dossierCibleId) {
    throw new ErreurHttp('requete_invalide', 'Le pré-dossier et le dossier cible doivent être différents.');
  }
  const fs = firestoreServeur(c.env);
  const cheminPre = `dossiers/${corps.preDossierId}`;
  const cheminCible = `dossiers/${corps.dossierCibleId}`;
  const lus = await fs.lireLot([cheminPre, cheminCible]);
  const docPre = lus.get(cheminPre);
  const docCible = lus.get(cheminCible);
  if (!docPre || !docCible) throw new ErreurHttp('introuvable', 'Dossier introuvable.');
  const pre = dossierDepuisDoc(docPre);
  const cible = dossierDepuisDoc(docCible);

  const securite = c.var.configSecurite;
  const ctx = (d: typeof pre): ContextePermission => ({
    ...contexteDossier(d, { securite }),
    pilotage: 'validation_pre_dossier',
  });
  if (!peut(a, 'dossier.lireBase', ctx(pre)) || !peut(a, 'dossier.lireBase', ctx(cible))) {
    throw new ErreurHttp('introuvable', 'Dossier introuvable.');
  }
  if (!peut(a, 'dossier.piloter', ctx(pre)) || !peut(a, 'dossier.piloter', ctx(cible))) {
    throw new ErreurHttp('acces_refuse');
  }

  if (pre.statut !== 'pre_dossier') {
    // Rappel après une fusion terminée : réponse idempotente.
    if (pre.statut === 'refuse' && pre.donnees.fusionneVers === cible.id) return c.json(reponse(0, true));
    throw new ErreurHttp('conflit', 'Seul un pré-dossier peut être fusionné.');
  }
  if (cible.statut === 'pre_dossier' || cible.statut === 'refuse') {
    throw new ErreurHttp('conflit', 'Le dossier cible doit être un dossier validé.');
  }
  const uid = pre.beneficiaireUid;
  if (cible.beneficiaireUid && cible.beneficiaireUid !== uid) {
    throw new ErreurHttp('conflit', 'Le dossier cible est déjà lié à un autre compte du portail.');
  }

  // --- 1. Pièces --------------------------------------------------------------------------------
  const pieces = await fs.requete(
    { collection: 'documents', limite: MAX_PIECES_PAR_APPEL + 1 },
    { parent: cheminPre },
  );
  const lot = pieces.slice(0, MAX_PIECES_PAR_APPEL);
  const sourcesR2: string[] = [];
  const deplacements: Ecriture[] = [];
  for (const p of lot) {
    if (p.donnees.fichier) {
      const src = cleR2Fichier(pre.id, p.id);
      const objet = await c.env.DOCUMENTS.get(src);
      if (objet) {
        await c.env.DOCUMENTS.put(cleR2Fichier(cible.id, p.id), await objet.arrayBuffer(), {
          httpMetadata: objet.httpMetadata,
          customMetadata: objet.customMetadata,
        });
        sourcesR2.push(src);
      }
    }
    deplacements.push(
      {
        type: 'creer',
        chemin: `${cheminCible}/documents/${p.id}`,
        donnees: { ...p.donnees, fusionDepuis: pre.id, modifieLe: HEURE_SERVEUR, modifiePar: a.uid },
      },
      { type: 'supprimer', chemin: p.chemin },
    );
  }
  if (deplacements.length > 0) {
    try {
      await fs.ecrireLot(deplacements);
    } catch (e) {
      if (e instanceof ErreurFirestore && e.estConflit) {
        throw new ErreurHttp('conflit', 'Les pièces ont été modifiées entre-temps. Réessayez.');
      }
      throw e;
    }
    // Sources supprimées seulement après le commit : un échec laisse une copie, jamais une perte.
    if (sourcesR2.length > 0) await c.env.DOCUMENTS.delete(sourcesR2);
  }
  if (pieces.length > MAX_PIECES_PAR_APPEL) return c.json(reponse(lot.length, false));

  // --- 2. Consentement, besoins exprimés, rendez-vous, lien du compte, clôture du pré-dossier ---------
  const [consentements, evaluations, rdv] = await Promise.all([
    fs.requete({ collection: 'consentements', limite: 20 }, { parent: cheminPre }),
    fs.requete(
      { collection: 'evaluations', filtres: [['autoEvaluation', '==', true]], limite: 5 },
      { parent: cheminPre },
    ),
    fs.requete({ collection: 'rendezVous', filtres: [['dossierId', '==', pre.id]], limite: 100 }),
  ]);

  const ecritures: Ecriture[] = [];
  for (const [col, docs] of [
    ['consentements', consentements],
    ['evaluations', evaluations],
  ] as const) {
    for (const d of docs) {
      ecritures.push({
        type: 'remplacer',
        chemin: `${cheminCible}/${col}/${d.id}`,
        donnees: { ...d.donnees, fusionDepuis: pre.id },
      });
    }
  }
  for (const r of rdv) {
    ecritures.push({
      type: 'modifier',
      chemin: r.chemin,
      champs: {
        dossierId: cible.id,
        dossierNumero: cible.numero,
        modifieLe: HEURE_SERVEUR,
        modifiePar: a.uid,
      },
    });
  }
  ecritures.push({
    type: 'modifier',
    chemin: cheminCible,
    champs: {
      ...(uid ? { beneficiaireUid: uid } : {}),
      modifieLe: HEURE_SERVEUR,
      modifiePar: a.uid,
    },
    precondition: { majLe: cible.majLe },
  });
  if (uid) {
    ecritures.push({
      type: 'modifier',
      chemin: `utilisateurs/${uid}`,
      champs: { dossierId: cible.id, modifieLe: HEURE_SERVEUR },
    });
  }
  ecritures.push({
    type: 'modifier',
    chemin: cheminPre,
    champs: {
      statut: 'refuse',
      fusionneVers: cible.id,
      beneficiaireUid: SUPPRIMER,
      modifieLe: HEURE_SERVEUR,
      modifiePar: a.uid,
    },
    precondition: { majLe: pre.majLe },
  });
  const details = `Pré-dossier ${pre.numero} fusionné dans le dossier ${cible.numero}`;
  ecritures.push(
    ecritureAudit({
      acteur: a,
      action: 'modification',
      cible: { type: 'dossier', id: pre.id, dossierId: pre.id },
      details,
    }),
    ecritureAudit({
      acteur: a,
      action: 'modification',
      cible: { type: 'dossier', id: cible.id, dossierId: cible.id },
      details,
    }),
  );
  try {
    await fs.ecrireLot(ecritures);
  } catch (e) {
    if (e instanceof ErreurFirestore && e.estConflit) {
      throw new ErreurHttp('conflit', 'Un des dossiers a été modifié entre-temps. Réessayez.');
    }
    throw e;
  }
  return c.json(reponse(lot.length, true));
});
