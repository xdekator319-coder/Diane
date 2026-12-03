import { cleR2Fichier, PLAFOND_PIECES_FUSION } from '@diane/shared';
import { beforeEach, describe, expect, it } from 'vitest';

import type { Env } from '../src/env';
import { app } from '../src/app';
import { MAX_PIECES_PAR_APPEL } from '../src/routes/fusion';
import { jetonId, requeteJson, Simulateur } from './simulateur';

let sim: Simulateur;
let env: Env;
const NB_PIECES = MAX_PIECES_PAR_APPEL + 2;
const CONSENTEMENT_CIBLE = {
  statut: 'valide',
  partageEquipe: true,
  partagePartenaires: true,
  expireLe: '2027-06-01',
};

async function fusionner(
  uid: string,
  corps: Record<string, unknown> = { preDossierId: 'pre1', dossierCibleId: 'cib1' },
) {
  const role = sim.lire(`utilisateurs/${uid}`)?.role as string;
  const res = await app.request(
    '/api/portail/fusion',
    requeteJson('POST', await jetonId({ uid, role, totp: true }), corps),
    env,
  );
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
}

/** Appels successifs jusqu'à `termine: true` (au plus 10). */
async function fusionComplete(uid = 'sup1') {
  for (let i = 0; i < 10; i++) {
    const r = await fusionner(uid);
    if (r.status !== 200 || r.json.termine === true) return r;
  }
  throw new Error('fusion non terminée');
}

beforeEach(async () => {
  sim = new Simulateur().installer();
  env = await sim.env();
  sim.utilisateur('acc1', { role: 'accueil' });
  sim.utilisateur('sup1', { role: 'superadmin' });
  sim.utilisateur('int2', { role: 'intervenant' });
  // Compte du pré-dossier : adresse vérifiée, identique à celle de la fiche cible (ancien cas « rattaché »).
  sim.utilisateur('ben1', { role: 'beneficiaire', dossierId: 'pre1', origine: 'auto_inscription' });
  sim.poser('dossiers/pre1', {
    numero: 'D-2026-PRE',
    statut: 'pre_dossier',
    canal: 'portail',
    beneficiaireUid: 'ben1',
    equipeIds: [],
    consentement: { statut: 'valide', partageEquipe: true, partagePartenaires: false, pieceId: 'k1' },
  });
  sim.poser('dossiers/cib1', {
    numero: 'D-2024-CIBLE',
    statut: 'actif',
    equipeIds: ['int1'],
    coordonnees: { courriel: 'ben1@exemple.test' },
    consentement: CONSENTEMENT_CIBLE,
  });
  for (let i = 0; i < NB_PIECES; i++) {
    const avecFichier = i % 3 === 0;
    sim.poser(`dossiers/pre1/documents/p${i}`, {
      nom: `Pièce fictive ${i}`,
      sensibilite: 'administratif',
      origine: 'portail',
      visiblePortail: true,
      statut: 'depose',
      ...(avecFichier ? { fichier: { mime: 'application/pdf', taille: 9, sha256: 'x' } } : {}),
    });
    if (avecFichier) void sim.r2.put(cleR2Fichier('pre1', `p${i}`), '%PDF-1.7\n');
  }
  sim.poser('dossiers/pre1/consentements/k1', { versionTexte: '1.0', partageEquipe: true });
  sim.poser('dossiers/pre1/evaluations/e1', { type: 'initiale', autoEvaluation: true });
  sim.poser('dossiers/pre1/evaluations/e2', { type: 'suivi', autoEvaluation: false });
  // Rendez-vous posé par l'équipe sur le pré-dossier.
  sim.poser('rendezVous/r1', {
    dossierId: 'pre1',
    dossierNumero: 'D-2026-PRE',
    statut: 'planifie',
    beneficiaireUid: 'ben1',
    visiblePortail: true,
  });
  sim.poser('dossiers/pre1/foyer/f1', { prenom: 'Membre', lien: 'enfant' });
  sim.poser('dossiers/pre1/messages/m1', { texte: 'Bonjour', auteurId: 'ben1' });
});

describe('POST /api/portail/fusion', () => {
  it('fusionne en plusieurs appels, sans jamais lier le compte, puis devient idempotente', async () => {
    const r1 = await fusionner('sup1');
    expect(r1).toEqual({
      status: 200,
      json: {
        ok: true,
        documentsDeplaces: MAX_PIECES_PAR_APPEL,
        termine: false,
        rendezVousAnnules: 0,
        compteSupprime: false,
      },
    });
    expect(sim.lire('dossiers/pre1')?.statut).toBe('pre_dossier');

    const r2 = await fusionner('sup1');
    expect(r2.json).toEqual({
      ok: true,
      documentsDeplaces: 2,
      termine: true,
      rendezVousAnnules: 0,
      compteSupprime: true,
    });

    // Pièces et fichiers déplacés, masqués au portail, avec mention de provenance (R-04).
    expect(sim.collection('dossiers/pre1/documents')).toHaveLength(0);
    const pieces = sim.collection('dossiers/cib1/documents').map((c) => sim.lire(c)!);
    expect(pieces).toHaveLength(NB_PIECES);
    for (const p of pieces) {
      expect(p).toMatchObject({ visiblePortail: false, fusionDepuis: 'pre1' });
      expect(String(p.description)).toContain('provenance non vérifiée');
    }
    const cles = [...sim.r2.objets.keys()];
    expect(cles.every((k) => k.startsWith('dossiers/cib1/'))).toBe(true);
    expect(cles).toHaveLength(Math.ceil(NB_PIECES / 3));

    // R-04 : consentement et messages laissés dans le pré-dossier ; résumé de la cible intact.
    expect(sim.lire('dossiers/cib1/consentements/k1')).toBeNull();
    expect(sim.lire('dossiers/pre1/consentements/k1')).not.toBeNull();
    expect(sim.lire('dossiers/cib1')?.consentement).toEqual(CONSENTEMENT_CIBLE);
    expect(sim.collection('dossiers/cib1/messages')).toHaveLength(0);
    expect(sim.lire('dossiers/pre1/messages/m1')).toMatchObject({ texte: 'Bonjour' });

    // Besoins exprimés et foyer recopiés (pas l'évaluation de suivi).
    expect(sim.lire('dossiers/cib1/evaluations/e1')).toMatchObject({ autoEvaluation: true });
    expect(sim.lire('dossiers/cib1/evaluations/e2')).toBeNull();
    expect(sim.lire('dossiers/cib1/foyer/f1')).toMatchObject({ fusionDepuis: 'pre1' });

    // R-03 : aucun compte lié à la cible ; compte du pré-dossier supprimé (profil et authentification),
    // sans réinitialisation ni lien envoyé.
    expect(sim.lire('dossiers/cib1')?.beneficiaireUid).toBeUndefined();
    expect(sim.lire('utilisateurs/ben1')).toBeNull();
    expect(sim.comptes.has('ben1')).toBe(false);
    expect(sim.liensEnvoyes).toEqual([]);

    // Rendez-vous de l'équipe : rattaché à la cible (sans compte : détaché), visibilité conservée.
    expect(sim.lire('rendezVous/r1')).toMatchObject({
      dossierId: 'cib1',
      dossierNumero: 'D-2024-CIBLE',
      beneficiaireUid: null,
      visiblePortail: true,
    });
    const pre = sim.lire('dossiers/pre1')!;
    expect(pre).toMatchObject({ statut: 'refuse', fusionneVers: 'cib1' });
    expect(pre.beneficiaireUid).toBeUndefined();
    const audits = sim.collection('audit').map((c) => String(sim.lire(c)!.details));
    expect(audits.filter((d) => d.includes('compte du portail supprimé'))).toHaveLength(2);

    expect((await fusionner('sup1')).json).toEqual({
      ok: true,
      documentsDeplaces: 0,
      termine: true,
      rendezVousAnnules: 0,
      compteSupprime: false,
    });
  });

  it('R-04 : cible déjà liée à un compte → compte de la cible conservé, rendez-vous de l’équipe rattachés', async () => {
    sim.poser('dossiers/cib1', { ...sim.lire('dossiers/cib1')!, beneficiaireUid: 'ben-cible' });
    expect((await fusionComplete()).json).toMatchObject({ termine: true, compteSupprime: true });
    expect(sim.lire('dossiers/cib1')?.beneficiaireUid).toBe('ben-cible');
    expect(sim.lire('rendezVous/r1')).toMatchObject({ dossierId: 'cib1', beneficiaireUid: 'ben-cible' });
  });

  it('pièce posée par l’équipe : masquée, sans mention de provenance', async () => {
    sim.poser('dossiers/pre1/documents/p0', {
      nom: 'Pièce de l’équipe',
      sensibilite: 'administratif',
      origine: 'equipe',
      visiblePortail: true,
      statut: 'demande',
      description: 'Demandée à l’accueil',
    });
    await fusionComplete();
    expect(sim.lire('dossiers/cib1/documents/p0')).toMatchObject({
      visiblePortail: false,
      description: 'Demandée à l’accueil',
    });
  });

  it('R-05 : identifiant déjà présent dans la cible → recopiée sous un identifiant neuf, rien n’est écrasé', async () => {
    const pieceCible = {
      nom: 'Pièce de la cible',
      sensibilite: 'administratif',
      origine: 'equipe',
      visiblePortail: true,
      statut: 'valide',
      fichier: { mime: 'application/pdf', taille: 9 },
    };
    sim.poser('dossiers/cib1/documents/p0', pieceCible);
    await sim.r2.put(cleR2Fichier('cib1', 'p0'), '%PDF-CIBLE');
    expect((await fusionComplete()).json).toMatchObject({ termine: true });
    expect(sim.lire('dossiers/cib1/documents/p0')).toMatchObject(pieceCible);
    expect(new TextDecoder().decode(sim.r2.objets.get(cleR2Fichier('cib1', 'p0'))!.octets)).toBe(
      '%PDF-CIBLE',
    );
    const copies = sim
      .collection('dossiers/cib1/documents')
      .map((c) => ({ id: c.split('/').pop()!, d: sim.lire(c)! }))
      .filter((x) => x.d.nom === 'Pièce fictive 0');
    expect(copies).toHaveLength(1);
    expect(copies[0]!.id).not.toBe('p0');
    expect(sim.r2.objets.has(cleR2Fichier('cib1', copies[0]!.id))).toBe(true);
    expect(sim.collection('dossiers/cib1/documents')).toHaveLength(NB_PIECES + 1);
  });

  it(`R-06 : plus de ${PLAFOND_PIECES_FUSION} pièces → 422, rien n’est déplacé ; au plafond → accepté`, async () => {
    for (let i = NB_PIECES; i <= PLAFOND_PIECES_FUSION; i++) {
      sim.poser(`dossiers/pre1/documents/p${i}`, {
        nom: `Pièce ${i}`,
        sensibilite: 'administratif',
        origine: 'portail',
        visiblePortail: true,
        statut: 'depose',
      });
    }
    const r = await fusionner('sup1');
    expect(r.status).toBe(422);
    expect(String((r.json.erreur as { message: string }).message)).toContain('Refusez le pré-dossier');
    expect(sim.collection('dossiers/cib1/documents')).toHaveLength(0);
    expect(sim.lire('dossiers/pre1')?.statut).toBe('pre_dossier');
    sim.docs.delete(`dossiers/pre1/documents/p${PLAFOND_PIECES_FUSION}`);
    expect((await fusionner('sup1')).status).toBe(200);
  });

  it('N-04 : rattrapage des pièces déplacées visibles par une version antérieure', async () => {
    sim.poser('dossiers/cib1/documents/ancienne', {
      nom: 'Déplacée auparavant',
      sensibilite: 'administratif',
      origine: 'portail',
      visiblePortail: true,
      statut: 'depose',
      fusionDepuis: 'pre1',
    });
    await fusionComplete();
    expect(sim.lire('dossiers/cib1/documents/ancienne')?.visiblePortail).toBe(false);
  });

  it('un message de la cible n’est jamais touché', async () => {
    sim.poser('dossiers/cib1/messages/m1', { texte: 'Message de l’équipe', auteurId: 'int1' });
    expect((await fusionComplete()).json).toMatchObject({ termine: true });
    expect(sim.lire('dossiers/cib1/messages/m1')).toMatchObject({ texte: 'Message de l’équipe' });
    expect(sim.lire('dossiers/pre1/messages/m1')).toMatchObject({ texte: 'Bonjour' });
  });

  describe('N-03, R-04 : rendez-vous réservés en ligne', () => {
    beforeEach(() => {
      sim.poser('rendezVous/r2', {
        dossierId: 'pre1',
        dossierNumero: 'D-2026-PRE',
        statut: 'planifie',
        beneficiaireUid: 'ben1',
        visiblePortail: true,
        reserveEnLigne: true,
        creneauId: 'c1',
        intervenantIds: ['int1'],
      });
      sim.poser('creneaux/c1', { statut: 'reserve', rendezVousId: 'r2', intervenantId: 'int1' });
    });

    it('toujours annulée (même adresse vérifiée identique), créneau libéré, intervenant prévenu', async () => {
      expect((await fusionComplete()).json).toMatchObject({ rendezVousAnnules: 1, compteSupprime: true });
      expect(sim.lire('rendezVous/r2')).toMatchObject({
        statut: 'annule',
        dossierId: 'pre1',
        beneficiaireUid: null,
        visiblePortail: false,
      });
      const creneau = sim.lire('creneaux/c1')!;
      expect(creneau.statut).toBe('libre');
      expect(creneau.rendezVousId).toBeUndefined();
      const notes = sim.collection('notifications').map((c) => sim.lire(c)!);
      expect(notes.some((n) => n.destinataireId === 'int1' && n.lien === '/agenda/')).toBe(true);
      // Le rendez-vous posé par l'équipe suit la cible.
      expect(sim.lire('rendezVous/r1')).toMatchObject({ dossierId: 'cib1' });
    });

    it('réservation en ligne passée ou annulée : rattachée à la cible, détachée et masquée', async () => {
      sim.poser('rendezVous/r2', { ...sim.lire('rendezVous/r2')!, statut: 'realise' });
      await fusionComplete();
      expect(sim.lire('rendezVous/r2')).toMatchObject({
        statut: 'realise',
        dossierId: 'cib1',
        beneficiaireUid: null,
        visiblePortail: false,
      });
    });

    it('créneau réattribué à un autre rendez-vous → non libéré', async () => {
      sim.poser('creneaux/c1', { statut: 'reserve', rendezVousId: 'r-autre', intervenantId: 'int1' });
      await fusionComplete();
      expect(sim.lire('rendezVous/r2')?.statut).toBe('annule');
      expect(sim.lire('creneaux/c1')).toMatchObject({ statut: 'reserve', rendezVousId: 'r-autre' });
    });
  });

  describe('R-03 : compte du pré-dossier', () => {
    it('échec de la suppression du compte d’authentification → fusion terminée, profil supprimé', async () => {
      sim.suppressionEnEchec = true;
      expect((await fusionComplete()).json).toMatchObject({ termine: true, compteSupprime: true });
      expect(sim.lire('utilisateurs/ben1')).toBeNull();
      expect(sim.lire('dossiers/pre1')?.statut).toBe('refuse');
      // Compte restant sans profil : il n'ouvre plus rien.
      const r = await app.request(
        '/api/moi',
        { headers: { authorization: `Bearer ${await jetonId({ uid: 'ben1' })}` } },
        env,
      );
      expect(r.status).toBe(403);
    });

    it('profil désignant un autre dossier → détaché, compte conservé', async () => {
      sim.poser('utilisateurs/ben1', { ...sim.lire('utilisateurs/ben1')!, dossierId: 'autre' });
      expect((await fusionComplete()).json).toMatchObject({ termine: true, compteSupprime: false });
      expect(sim.comptes.has('ben1')).toBe(true);
      expect(sim.lire('utilisateurs/ben1')).toMatchObject({ dossierId: 'autre' });
      expect(sim.lire('dossiers/cib1')?.beneficiaireUid).toBeUndefined();
    });

    it('compte du personnel → jamais supprimé', async () => {
      sim.poser('dossiers/pre1', { ...sim.lire('dossiers/pre1')!, beneficiaireUid: 'int2' });
      expect((await fusionComplete()).json).toMatchObject({ termine: true, compteSupprime: false });
      expect(sim.comptes.has('int2')).toBe(true);
      expect(sim.lire('utilisateurs/int2')).not.toBeNull();
    });

    it('pré-dossier sans compte → compteSupprime: false', async () => {
      const { beneficiaireUid: _b, ...sansCompte } = sim.lire('dossiers/pre1')!;
      sim.poser('dossiers/pre1', sansCompte);
      expect((await fusionComplete()).json).toMatchObject({ termine: true, compteSupprime: false });
      expect(sim.comptes.has('ben1')).toBe(true);
    });
  });

  it('S-01 c : l’accueil ne peut pas fusionner (pilotage de la cible requis)', async () => {
    const r = await fusionner('acc1');
    expect(r.status).toBe(403);
    expect(sim.collection('dossiers/cib1/documents')).toHaveLength(0);
  });

  it('Q-05 : cible close ou archivée → 409', async () => {
    for (const statut of ['clos', 'archive']) {
      sim.poser('dossiers/cib1', { ...sim.lire('dossiers/cib1')!, statut });
      expect((await fusionner('sup1')).status).toBe(409);
    }
    expect(sim.collection('dossiers/cib1/documents')).toHaveLength(0);
  });

  it('refusée sans habilitation (intervenant hors équipe, bénéficiaire)', async () => {
    expect([403, 404]).toContain((await fusionner('int2')).status);
    expect((await fusionner('ben1')).status).toBe(403);
    expect(sim.lire('dossiers/pre1')?.statut).toBe('pre_dossier');
    expect(sim.collection('dossiers/cib1/documents')).toHaveLength(0);
  });

  it('source non pré-dossier → 409', async () => {
    sim.poser('dossiers/pre2', { numero: 'D-2026-P2', statut: 'actif', equipeIds: [] });
    expect((await fusionner('sup1', { preDossierId: 'pre2', dossierCibleId: 'cib1' })).status).toBe(409);
  });
});
