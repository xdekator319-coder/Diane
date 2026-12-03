/**
 * POST /api/portail/fusion — rattachement d'un pré-dossier (doublon d'une personne déjà suivie) à un dossier
 * existant, par un membre du personnel habilité à valider les pré-dossiers ET à piloter le dossier cible
 * (`dossier.piloter` avec `pilotage: 'validation_pre_dossier'` sur le pré-dossier, `pilotage: 'statut'` sur la
 * cible : l'accueil seul ne peut pas fusionner, S-01 c). Cible `clos`, `archive`, `refuse` ou `pre_dossier`
 * refusée (Q-05).
 *
 * Compte du portail (S-01 b) : les données sont toujours fusionnées, mais le compte n'est rattaché à la
 * cible que si (1) la cible n'a pas de compte et l'adresse du compte, vérifiée, est identique à celle du
 * dossier cible, ou (2) le personnel atteste `identiteVerifieeEnPersonne` (tracé au journal). Sinon le compte
 * est détaché (plus aucun dossier visible) et les rendez-vous migrés ne sont plus visibles au portail.
 *
 * 1. Pièces : métadonnées recréées sous la cible (même identifiant), objets R2 copiés
 *    `dossiers/{pre}/{doc}` → `dossiers/{cible}/{doc}` puis supprimés de la source APRÈS validation du commit.
 *    Au plus `MAX_PIECES_PAR_APPEL` pièces par appel : au-delà, `{ termine: false }` et le client rappelle.
 * 1 bis. Messages (`messages`, Q-07) déplacés par lots de `MAX_MESSAGES_PAR_APPEL`.
 * 2. Une fois toutes les pièces déplacées : consentement(s), membres du foyer (Q-07) et évaluation « besoins
 *    exprimés » (`autoEvaluation: true`) recopiés dans la cible (`fusionDepuis`) ; résumé `consentement` de la
 *    cible recalculé, le plus restrictif l'emportant (Q-06) ; rendez-vous du pré-dossier rattachés à la cible ;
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
import { firestoreServeur, identiteServeur } from '../lib/services';
import { lireJson } from '../lib/validation';

export const routesFusion = new Hono<AppEnv>();

/** Pièces déplacées au plus par appel (2 opérations R2 chacune + 1 suppression groupée). */
export const MAX_PIECES_PAR_APPEL = 8;
/** Messages déplacés au plus par appel (création + suppression : 2 écritures chacun). */
export const MAX_MESSAGES_PAR_APPEL = 150;

const reponse = (documentsDeplaces: number, termine: boolean, compteRattache?: boolean) =>
  reponseFusionPreDossierSchema.parse({
    ok: true,
    documentsDeplaces,
    termine,
    ...(compteRattache !== undefined ? { compteRattache } : {}),
  });

interface ResumeConsentement {
  statut?: unknown;
  partageEquipe?: unknown;
  partagePartenaires?: unknown;
  expireLe?: unknown;
}

/**
 * Résumé `consentement` de la cible après fusion (Q-06) : un retrait de la cible est conservé ; sinon, parmi
 * les consentements valides, le plus restrictif l'emporte (ET des partages, échéance la plus proche).
 */
export function fusionnerResumesConsentement(
  cible: ResumeConsentement | undefined,
  pre: ResumeConsentement | undefined,
): Record<string, unknown> | null {
  if (cible?.statut === 'retire') return null;
  const valides = [cible, pre].filter((r): r is ResumeConsentement => r?.statut === 'valide');
  if (valides.length === 0) return null;
  const echeances = valides
    .map((r) => r.expireLe)
    .filter((e): e is string => typeof e === 'string')
    .sort();
  return {
    statut: 'valide',
    partageEquipe: valides.every((r) => r.partageEquipe === true),
    partagePartenaires: valides.every((r) => r.partagePartenaires === true),
    ...(echeances[0] ? { expireLe: echeances[0] } : {}),
  };
}

const normaliserCourriel = (v: unknown): string => (typeof v === 'string' ? v.trim().toLowerCase() : '');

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
  if (
    !peut(a, 'dossier.piloter', ctx(pre)) ||
    !peut(a, 'dossier.piloter', ctx(cible)) ||
    // S-01 c : fusionner modifie la cible (consentement, compte, rendez-vous) → pilotage complet requis.
    !peut(a, 'dossier.piloter', { ...contexteDossier(cible, { securite }), pilotage: 'statut' })
  ) {
    throw new ErreurHttp(
      'acces_refuse',
      'La fusion est réservée aux personnes qui pilotent le dossier cible.',
    );
  }

  if (pre.statut !== 'pre_dossier') {
    // Rappel après une fusion terminée : réponse idempotente.
    if (pre.statut === 'refuse' && pre.donnees.fusionneVers === cible.id) return c.json(reponse(0, true));
    throw new ErreurHttp('conflit', 'Seul un pré-dossier peut être fusionné.');
  }
  if (['pre_dossier', 'refuse', 'clos', 'archive'].includes(cible.statut)) {
    throw new ErreurHttp('conflit', 'Le dossier cible doit être un dossier validé et ouvert.');
  }
  const uid = pre.beneficiaireUid;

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

  // --- 1 bis. Messages (Q-07) --------------------------------------------------------------------
  const messages = await fs.requete(
    { collection: 'messages', limite: MAX_MESSAGES_PAR_APPEL + 1 },
    { parent: cheminPre },
  );
  if (messages.length > 0) {
    const lotMessages = messages.slice(0, MAX_MESSAGES_PAR_APPEL);
    await fs.ecrireLot(
      lotMessages.flatMap((m): Ecriture[] => [
        {
          type: 'remplacer',
          chemin: `${cheminCible}/messages/${m.id}`,
          donnees: { ...m.donnees, fusionDepuis: pre.id },
        },
        { type: 'supprimer', chemin: m.chemin },
      ]),
    );
    if (messages.length > MAX_MESSAGES_PAR_APPEL) return c.json(reponse(lot.length, false));
  }

  // --- Compte du portail : rattacher ou détacher (S-01 b) ------------------------------------------
  let rattacher = false;
  if (uid) {
    if (cible.beneficiaireUid === uid) rattacher = true;
    else if (!cible.beneficiaireUid && corps.identiteVerifieeEnPersonne) rattacher = true;
    else if (!cible.beneficiaireUid) {
      const compte = await identiteServeur(c.env).lire(uid);
      const courrielCible = normaliserCourriel(
        (cible.donnees.coordonnees as { courriel?: unknown } | undefined)?.courriel,
      );
      rattacher =
        !!compte &&
        compte.courrielVerifie &&
        courrielCible !== '' &&
        normaliserCourriel(compte.courriel) === courrielCible;
    }
  }

  // --- 2. Consentement, besoins exprimés, rendez-vous, lien du compte, clôture du pré-dossier ---------
  const [consentements, evaluations, rdv, foyer] = await Promise.all([
    fs.requete({ collection: 'consentements', limite: 20 }, { parent: cheminPre }),
    fs.requete(
      { collection: 'evaluations', filtres: [['autoEvaluation', '==', true]], limite: 5 },
      { parent: cheminPre },
    ),
    fs.requete({ collection: 'rendezVous', filtres: [['dossierId', '==', pre.id]], limite: 100 }),
    fs.requete({ collection: 'foyer', limite: 30 }, { parent: cheminPre }),
  ]);

  const ecritures: Ecriture[] = [];
  for (const [col, docs] of [
    ['consentements', consentements],
    ['evaluations', evaluations],
    ['foyer', foyer],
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
        // Compte non rattaché : le rendez-vous n'est plus visible au portail (S-01 b).
        ...(uid && rattacher ? { beneficiaireUid: uid } : { beneficiaireUid: null, visiblePortail: false }),
        modifieLe: HEURE_SERVEUR,
        modifiePar: a.uid,
      },
    });
  }
  const resume = fusionnerResumesConsentement(
    cible.donnees.consentement as ResumeConsentement | undefined,
    pre.donnees.consentement as ResumeConsentement | undefined,
  );
  ecritures.push({
    type: 'modifier',
    chemin: cheminCible,
    champs: {
      ...(uid && rattacher ? { beneficiaireUid: uid } : {}),
      ...(resume ? { consentement: resume } : {}),
      modifieLe: HEURE_SERVEUR,
      modifiePar: a.uid,
    },
    precondition: { majLe: cible.majLe },
  });
  if (uid) {
    ecritures.push({
      type: 'modifier',
      chemin: `utilisateurs/${uid}`,
      // Détaché : le compte ne voit plus aucun dossier (message neutre du portail).
      champs: { dossierId: rattacher ? cible.id : SUPPRIMER, modifieLe: HEURE_SERVEUR },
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
  const details = `Pré-dossier ${pre.numero} fusionné dans le dossier ${cible.numero}${
    !uid
      ? ''
      : rattacher
        ? corps.identiteVerifieeEnPersonne && cible.beneficiaireUid !== uid
          ? ` — compte du portail rattaché (identité vérifiée en personne par ${a.uid})`
          : ' — compte du portail rattaché (adresse vérifiée identique)'
        : ' — compte du portail détaché (identité non établie)'
  }`;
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
  return c.json(reponse(lot.length, true, uid ? rattacher : undefined));
});
