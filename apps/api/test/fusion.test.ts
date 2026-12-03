import { cleR2Fichier } from '@diane/shared';
import { beforeEach, describe, expect, it } from 'vitest';

import type { Env } from '../src/env';
import { app } from '../src/app';
import { HorodatageFs } from '../src/lib/firestore';
import { fusionnerResumesConsentement, MAX_PIECES_PAR_APPEL } from '../src/routes/fusion';
import { jetonId, requeteJson, Simulateur } from './simulateur';

let sim: Simulateur;
let env: Env;
const NB_PIECES = MAX_PIECES_PAR_APPEL + 2;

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

beforeEach(async () => {
  sim = new Simulateur().installer();
  env = await sim.env();
  sim.utilisateur('acc1', { role: 'accueil' });
  sim.utilisateur('sup1', { role: 'superadmin' });
  sim.utilisateur('int2', { role: 'intervenant' });
  sim.utilisateur('ben1', { role: 'beneficiaire', dossierId: 'pre1' });
  sim.poser('dossiers/pre1', {
    numero: 'D-2026-PRE',
    statut: 'pre_dossier',
    canal: 'portail',
    beneficiaireUid: 'ben1',
    equipeIds: [],
  });
  sim.poser('dossiers/cib1', {
    numero: 'D-2024-CIBLE',
    statut: 'actif',
    equipeIds: ['int1'],
    coordonnees: { courriel: 'ben1@exemple.test' },
    consentement: { statut: 'valide', partageEquipe: true, partagePartenaires: true, expireLe: '2027-06-01' },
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
  sim.poser('rendezVous/r1', {
    dossierId: 'pre1',
    dossierNumero: 'D-2026-PRE',
    statut: 'planifie',
    beneficiaireUid: 'ben1',
    visiblePortail: true,
  });
  sim.poser('dossiers/pre1/foyer/f1', { prenom: 'Membre', lien: 'enfant' });
  sim.poser('dossiers/pre1/messages/m1', { texte: 'Bonjour', auteurId: 'ben1' });
  sim.poser('dossiers/pre1', {
    ...sim.lire('dossiers/pre1')!,
    consentement: { statut: 'valide', partageEquipe: true, partagePartenaires: false },
  });
});

describe('POST /api/portail/fusion', () => {
  it('fusionne en plusieurs appels si nécessaire, puis devient idempotente', async () => {
    const r1 = await fusionner('sup1');
    expect(r1).toEqual({
      status: 200,
      json: {
        ok: true,
        documentsDeplaces: MAX_PIECES_PAR_APPEL,
        termine: false,
        rendezVousAnnules: 0,
        rendezVousRepris: 0,
      },
    });
    expect(sim.lire('dossiers/pre1')?.statut).toBe('pre_dossier');

    const r2 = await fusionner('sup1');
    expect(r2.json).toEqual({
      ok: true,
      documentsDeplaces: 2,
      termine: true,
      compteRattache: true,
      rendezVousAnnules: 0,
      rendezVousRepris: 0,
    });

    // Pièces et fichiers déplacés.
    expect(sim.collection('dossiers/pre1/documents')).toHaveLength(0);
    expect(sim.collection('dossiers/cib1/documents')).toHaveLength(NB_PIECES);
    const cles = [...sim.r2.objets.keys()];
    expect(cles.every((k) => k.startsWith('dossiers/cib1/'))).toBe(true);
    expect(cles).toHaveLength(Math.ceil(NB_PIECES / 3));

    // Consentement et besoins exprimés recopiés (pas l'évaluation de suivi).
    expect(sim.lire('dossiers/cib1/consentements/k1')).toMatchObject({ fusionDepuis: 'pre1' });
    expect(sim.lire('dossiers/cib1/evaluations/e1')).toMatchObject({ autoEvaluation: true });
    expect(sim.lire('dossiers/cib1/evaluations/e2')).toBeNull();

    // Q-07 : foyer recopié, messages déplacés.
    expect(sim.lire('dossiers/cib1/foyer/f1')).toMatchObject({ fusionDepuis: 'pre1' });
    expect(sim.lire('dossiers/cib1/messages/m1')).toMatchObject({ texte: 'Bonjour', fusionDepuis: 'pre1' });
    expect(sim.collection('dossiers/pre1/messages')).toHaveLength(0);
    // Q-06 : le résumé de consentement le plus restrictif l'emporte.
    expect(sim.lire('dossiers/cib1')?.consentement).toEqual({
      statut: 'valide',
      partageEquipe: true,
      partagePartenaires: false,
      expireLe: '2027-06-01',
      // N-09 : la pièce recopiée fonde le résumé.
      pieceId: 'k1',
    });

    // S-01 b : adresse vérifiée identique à celle de la cible → compte rattaché.
    expect(sim.lire('dossiers/cib1')?.beneficiaireUid).toBe('ben1');
    expect(sim.lire('utilisateurs/ben1')?.dossierId).toBe('cib1');
    expect(sim.lire('rendezVous/r1')).toMatchObject({ dossierId: 'cib1', dossierNumero: 'D-2024-CIBLE' });
    const pre = sim.lire('dossiers/pre1')!;
    expect(pre).toMatchObject({ statut: 'refuse', fusionneVers: 'cib1' });
    expect(pre.beneficiaireUid).toBeUndefined();
    expect(sim.collection('audit').length).toBeGreaterThanOrEqual(2);

    // N-01 : compte repris en main dans la même opération.
    expect(sim.comptes.get('ben1')).toMatchObject({ motsDePasseModifies: 1 });
    expect(sim.comptes.get('ben1')?.validSince).toBeDefined();
    expect(sim.lire('utilisateurs/ben1')?.jetonsValidesApres).toBeInstanceOf(HorodatageFs);
    expect(sim.liensEnvoyes).toEqual(['ben1@exemple.test']);

    expect((await fusionner('sup1')).json).toEqual({
      ok: true,
      documentsDeplaces: 0,
      termine: true,
      rendezVousAnnules: 0,
      rendezVousRepris: 0,
    });
  });

  it('S-01 c : l’accueil ne peut pas fusionner (pilotage de la cible requis)', async () => {
    const r = await fusionner('acc1');
    expect(r.status).toBe(403);
    expect(sim.collection('dossiers/cib1/documents')).toHaveLength(0);
  });

  it('S-01 b : adresse différente ou non vérifiée → compte détaché, rendez-vous masqués au portail', async () => {
    sim.comptes.get('ben1')!.emailVerified = false;
    await fusionner('sup1');
    const r = await fusionner('sup1');
    expect(r.json).toMatchObject({ termine: true, compteRattache: false });
    expect(sim.lire('dossiers/cib1')?.beneficiaireUid).toBeUndefined();
    expect(sim.lire('utilisateurs/ben1')?.dossierId).toBeUndefined();
    expect(sim.lire('rendezVous/r1')).toMatchObject({
      dossierId: 'cib1',
      beneficiaireUid: null,
      visiblePortail: false,
    });
    expect(sim.collection('audit').some((x) => String(sim.lire(x)?.details).includes('détaché'))).toBe(true);
  });

  it('N-02 : adresse vérifiée mais différente de la fiche → détaché, même avec une attestation du personnel', async () => {
    sim.comptes.get('ben1')!.email = 'autre@exemple.test';
    const corps = { preDossierId: 'pre1', dossierCibleId: 'cib1', identiteVerifieeEnPersonne: true };
    await fusionner('sup1', corps);
    expect((await fusionner('sup1', corps)).json).toMatchObject({ termine: true, compteRattache: false });
    expect(sim.lire('dossiers/cib1')?.beneficiaireUid).toBeUndefined();
    expect(sim.lire('rendezVous/r1')?.beneficiaireUid).toBeNull();
    // Aucune reprise d'un compte qui n'est pas lié.
    expect(sim.comptes.get('ben1')?.motsDePasseModifies).toBeUndefined();
    expect(sim.liensEnvoyes).toEqual([]);
    expect(sim.lire('utilisateurs/ben1')?.jetonsValidesApres).toBeUndefined();
  });

  it('N-02 : comparaison sans casse ni espaces avec le courriel de la fiche', async () => {
    sim.poser('dossiers/cib1', {
      ...sim.lire('dossiers/cib1')!,
      coordonnees: { courriel: '  BEN1@Exemple.TEST ' },
    });
    await fusionner('sup1');
    expect((await fusionner('sup1')).json).toMatchObject({ compteRattache: true });
    expect(sim.lire('dossiers/cib1')?.beneficiaireUid).toBe('ben1');
  });

  it('N-02 : fiche cible sans courriel → détaché', async () => {
    const { coordonnees: _c, ...sansCourriel } = sim.lire('dossiers/cib1')!;
    sim.poser('dossiers/cib1', sansCourriel);
    await fusionner('sup1');
    expect((await fusionner('sup1')).json).toMatchObject({ compteRattache: false });
  });

  for (const [panne, libelle] of [
    ['motDePasseEnEchec', 'remplacement du mot de passe'],
    ['lienEnEchec', 'envoi du lien'],
  ] as const) {
    it(`N-01 : échec de l’étape « ${libelle} » → rien n’est lié`, async () => {
      await fusionner('sup1');
      sim[panne] = true;
      const r = await fusionner('sup1');
      expect(r.status).toBe(503);
      expect(sim.lire('dossiers/cib1')?.beneficiaireUid).toBeUndefined();
      expect(sim.lire('utilisateurs/ben1')).toMatchObject({ dossierId: 'pre1' });
      expect(sim.lire('utilisateurs/ben1')?.jetonsValidesApres).toBeUndefined();
      expect(sim.lire('dossiers/pre1')?.statut).toBe('pre_dossier');
      expect(sim.lire('rendezVous/r1')?.dossierId).toBe('pre1');
      // Rappel une fois le service rétabli : la fusion se termine normalement.
      sim[panne] = false;
      expect((await fusionner('sup1')).json).toMatchObject({ termine: true, compteRattache: true });
    });
  }

  it('N-04, N-05 : compte détaché → messages et consentement laissés, pièces masquées au portail', async () => {
    sim.comptes.get('ben1')!.emailVerified = false;
    await fusionner('sup1');
    await fusionner('sup1');
    expect(sim.lire('dossiers/pre1/messages/m1')).toMatchObject({ texte: 'Bonjour' });
    expect(sim.collection('dossiers/cib1/messages')).toHaveLength(0);
    const pieces = sim.collection('dossiers/cib1/documents').map((c) => sim.lire(c)!);
    expect(pieces).toHaveLength(NB_PIECES);
    expect(pieces.every((p) => p.visiblePortail === false && p.fusionDepuis === 'pre1')).toBe(true);
    expect(sim.lire('dossiers/cib1/consentements/k1')).toBeNull();
    expect(sim.lire('dossiers/pre1/consentements/k1')).not.toBeNull();
    expect(sim.lire('dossiers/cib1')?.consentement).toEqual({
      statut: 'valide',
      partageEquipe: true,
      partagePartenaires: true,
      expireLe: '2027-06-01',
    });
    // Foyer et besoins exprimés restent recopiés (saisis par l'équipe ou sans effet d'accès).
    expect(sim.lire('dossiers/cib1/foyer/f1')).toMatchObject({ fusionDepuis: 'pre1' });
  });

  it('N-04 : compte devenu non rattachable entre deux appels → pièces déjà déplacées masquées', async () => {
    await fusionner('sup1');
    const deplacees = sim.collection('dossiers/cib1/documents').map((c) => sim.lire(c)!);
    expect(deplacees.every((p) => p.visiblePortail === true)).toBe(true);
    sim.comptes.get('ben1')!.email = 'autre@exemple.test';
    expect((await fusionner('sup1')).json).toMatchObject({ compteRattache: false });
    const pieces = sim.collection('dossiers/cib1/documents').map((c) => sim.lire(c)!);
    expect(pieces).toHaveLength(NB_PIECES);
    expect(pieces.every((p) => p.visiblePortail === false)).toBe(true);
  });

  it('N-04 : un message déjà présent dans la cible n’est jamais écrasé', async () => {
    sim.poser('dossiers/cib1/messages/m1', { texte: 'Message de l’équipe', auteurId: 'int1' });
    await fusionner('sup1');
    expect((await fusionner('sup1')).status).toBe(409);
    expect(sim.lire('dossiers/cib1/messages/m1')).toMatchObject({ texte: 'Message de l’équipe' });
    expect(sim.lire('dossiers/pre1/messages/m1')).toMatchObject({ texte: 'Bonjour' });
    expect(sim.lire('dossiers/pre1')?.statut).toBe('pre_dossier');
  });

  describe('N-03 : rendez-vous réservés en ligne', () => {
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

    it('compte détaché → réservation annulée, créneau libéré, intervenant prévenu', async () => {
      sim.comptes.get('ben1')!.emailVerified = false;
      await fusionner('sup1');
      expect((await fusionner('sup1')).json).toMatchObject({
        compteRattache: false,
        rendezVousAnnules: 1,
        rendezVousRepris: 0,
      });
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
      // Le rendez-vous posé par l'équipe suit la cible, masqué.
      expect(sim.lire('rendezVous/r1')).toMatchObject({ dossierId: 'cib1', visiblePortail: false });
    });

    it('compte rattaché → réservation reprise sur la cible', async () => {
      await fusionner('sup1');
      expect((await fusionner('sup1')).json).toMatchObject({
        compteRattache: true,
        rendezVousAnnules: 0,
        rendezVousRepris: 1,
      });
      expect(sim.lire('rendezVous/r2')).toMatchObject({
        statut: 'planifie',
        dossierId: 'cib1',
        beneficiaireUid: 'ben1',
      });
      expect(sim.lire('creneaux/c1')).toMatchObject({ statut: 'reserve', rendezVousId: 'r2' });
    });

    it('créneau réattribué à un autre rendez-vous → non libéré', async () => {
      sim.poser('creneaux/c1', { statut: 'reserve', rendezVousId: 'r-autre', intervenantId: 'int1' });
      sim.comptes.get('ben1')!.emailVerified = false;
      await fusionner('sup1');
      await fusionner('sup1');
      expect(sim.lire('rendezVous/r2')?.statut).toBe('annule');
      expect(sim.lire('creneaux/c1')).toMatchObject({ statut: 'reserve', rendezVousId: 'r-autre' });
    });
  });

  it('N-09 : la pièce de consentement de la cible prime ; à défaut celle du pré-dossier', () => {
    expect(
      fusionnerResumesConsentement(
        { statut: 'valide', partageEquipe: true, pieceId: 'kc' },
        { statut: 'valide', partageEquipe: true, pieceId: 'kp' },
      ),
    ).toMatchObject({ pieceId: 'kc' });
    expect(
      fusionnerResumesConsentement({ statut: 'expire' }, { statut: 'valide', pieceId: 'kp' }, 'repli'),
    ).toMatchObject({ pieceId: 'kp' });
    expect(fusionnerResumesConsentement(undefined, { statut: 'valide' }, 'repli')).toMatchObject({
      pieceId: 'repli',
    });
    // Identifiant non sûr ignoré.
    expect(fusionnerResumesConsentement(undefined, { statut: 'valide', pieceId: '../x' })).not.toHaveProperty(
      'pieceId',
    );
  });

  it('Q-05 : cible close ou archivée → 409', async () => {
    for (const statut of ['clos', 'archive']) {
      sim.poser('dossiers/cib1', { ...sim.lire('dossiers/cib1')!, statut });
      expect((await fusionner('sup1')).status).toBe(409);
    }
    expect(sim.collection('dossiers/cib1/documents')).toHaveLength(0);
  });

  it('Q-06 : un retrait de consentement de la cible est conservé', () => {
    expect(fusionnerResumesConsentement({ statut: 'retire' }, { statut: 'valide' })).toBeNull();
    expect(
      fusionnerResumesConsentement(
        { statut: 'valide', partageEquipe: true, partagePartenaires: true, expireLe: '2027-01-01' },
        { statut: 'valide', partageEquipe: false, partagePartenaires: true, expireLe: '2026-12-31' },
      ),
    ).toEqual({ statut: 'valide', partageEquipe: false, partagePartenaires: true, expireLe: '2026-12-31' });
  });

  it('refusée sans habilitation (intervenant hors équipe, bénéficiaire)', async () => {
    expect([403, 404]).toContain((await fusionner('int2')).status);
    expect((await fusionner('ben1')).status).toBe(403);
    expect(sim.lire('dossiers/pre1')?.statut).toBe('pre_dossier');
    expect(sim.collection('dossiers/cib1/documents')).toHaveLength(0);
  });

  it('cible déjà liée à un autre compte → données fusionnées, compte détaché ; source non pré-dossier → 409', async () => {
    sim.poser('dossiers/cib1', { ...sim.lire('dossiers/cib1')!, beneficiaireUid: 'autre' });
    await fusionner('sup1');
    expect((await fusionner('sup1')).json).toMatchObject({ termine: true, compteRattache: false });
    expect(sim.lire('dossiers/cib1')?.beneficiaireUid).toBe('autre');
    sim.poser('dossiers/pre2', { numero: 'D-2026-P2', statut: 'actif', equipeIds: [] });
    expect((await fusionner('sup1', { preDossierId: 'pre2', dossierCibleId: 'cib1' })).status).toBe(409);
  });
});
