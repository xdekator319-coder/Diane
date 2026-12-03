import { cleR2Fichier } from '@diane/shared';
import { beforeEach, describe, expect, it } from 'vitest';

import type { Env } from '../src/env';
import { app } from '../src/app';
import { MAX_PIECES_PAR_APPEL } from '../src/routes/fusion';
import { jetonId, requeteJson, Simulateur } from './simulateur';

let sim: Simulateur;
let env: Env;
const NB_PIECES = MAX_PIECES_PAR_APPEL + 2;

async function fusionner(uid: string, corps = { preDossierId: 'pre1', dossierCibleId: 'cib1' }) {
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
  sim.utilisateur('int2', { role: 'intervenant' });
  sim.utilisateur('ben1', { role: 'beneficiaire', dossierId: 'pre1' });
  sim.poser('dossiers/pre1', {
    numero: 'D-2026-PRE',
    statut: 'pre_dossier',
    canal: 'portail',
    beneficiaireUid: 'ben1',
    equipeIds: [],
  });
  sim.poser('dossiers/cib1', { numero: 'D-2024-CIBLE', statut: 'actif', equipeIds: ['int1'] });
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
  sim.poser('rendezVous/r1', { dossierId: 'pre1', dossierNumero: 'D-2026-PRE', statut: 'planifie' });
});

describe('POST /api/portail/fusion', () => {
  it('fusionne en plusieurs appels si nécessaire, puis devient idempotente', async () => {
    const r1 = await fusionner('acc1');
    expect(r1).toEqual({
      status: 200,
      json: { ok: true, documentsDeplaces: MAX_PIECES_PAR_APPEL, termine: false },
    });
    expect(sim.lire('dossiers/pre1')?.statut).toBe('pre_dossier');

    const r2 = await fusionner('acc1');
    expect(r2.json).toEqual({ ok: true, documentsDeplaces: 2, termine: true });

    // Pièces et fichiers déplacés.
    expect(sim.collection('dossiers/pre1/documents')).toHaveLength(0);
    expect(sim.collection('dossiers/cib1/documents')).toHaveLength(NB_PIECES);
    const cles = [...sim.r2.objets.keys()];
    expect(cles.every((k) => k.startsWith(cleR2Fichier('cib1', '').replace(/\/$/, '')))).toBe(true);
    expect(cles).toHaveLength(Math.ceil(NB_PIECES / 3));

    // Consentement et besoins exprimés recopiés (pas l'évaluation de suivi).
    expect(sim.lire('dossiers/cib1/consentements/k1')).toMatchObject({ fusionDepuis: 'pre1' });
    expect(sim.lire('dossiers/cib1/evaluations/e1')).toMatchObject({ autoEvaluation: true });
    expect(sim.lire('dossiers/cib1/evaluations/e2')).toBeNull();

    // Lien du compte, rendez-vous, pré-dossier clos.
    expect(sim.lire('dossiers/cib1')?.beneficiaireUid).toBe('ben1');
    expect(sim.lire('utilisateurs/ben1')?.dossierId).toBe('cib1');
    expect(sim.lire('rendezVous/r1')).toMatchObject({ dossierId: 'cib1', dossierNumero: 'D-2024-CIBLE' });
    const pre = sim.lire('dossiers/pre1')!;
    expect(pre).toMatchObject({ statut: 'refuse', fusionneVers: 'cib1' });
    expect(pre.beneficiaireUid).toBeUndefined();
    expect(sim.collection('audit').length).toBeGreaterThanOrEqual(2);

    expect((await fusionner('acc1')).json).toEqual({ ok: true, documentsDeplaces: 0, termine: true });
  });

  it('refusée sans habilitation (intervenant hors équipe, bénéficiaire)', async () => {
    expect([403, 404]).toContain((await fusionner('int2')).status);
    expect((await fusionner('ben1')).status).toBe(403);
    expect(sim.lire('dossiers/pre1')?.statut).toBe('pre_dossier');
    expect(sim.collection('dossiers/cib1/documents')).toHaveLength(0);
  });

  it('cible déjà liée à un autre compte → 409 ; source non pré-dossier → 409', async () => {
    sim.poser('dossiers/cib1', { ...sim.lire('dossiers/cib1')!, beneficiaireUid: 'autre' });
    expect((await fusionner('acc1')).status).toBe(409);
    sim.poser('dossiers/cib1', { numero: 'D-2024-CIBLE', statut: 'actif', equipeIds: [] });
    sim.poser('dossiers/pre1', { ...sim.lire('dossiers/pre1')!, statut: 'actif' });
    expect((await fusionner('acc1')).status).toBe(409);
    expect(sim.collection('dossiers/cib1/documents')).toHaveLength(0);
  });
});
