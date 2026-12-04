/**
 * Dernière passe avant l'activation de l'auto-inscription : T-07a (numéro du dossier en cause dans les refus
 * d'« Accès au portail »), T-07b (adresse « squattée » d'un futur membre du personnel), N-07 (journal d'un
 * compte auto-inscrit écrit par l'API). Toutes les données sont fictives (adresses en `@exemple.test`).
 */
import { DEFAUT_CONFIG_SECURITE } from '@diane/shared';
import { beforeEach, describe, expect, it } from 'vitest';

import type { Env } from '../src/env';
import { app } from '../src/app';
import { HorodatageFs } from '../src/lib/firestore';
import { LIMITES } from '../src/lib/limites';
import { jetonId, requeteJson, Simulateur } from './simulateur';

let sim: Simulateur;
let env: Env;

beforeEach(async () => {
  sim = new Simulateur().installer();
  env = await sim.env();
  sim.poser('config/securite', DEFAUT_CONFIG_SECURITE);
});

const erreur = async (r: Response): Promise<{ code: string; message: string }> =>
  ((await r.json()) as { erreur: { code: string; message: string } }).erreur;

const audits = () => sim.collection('audit').map((c) => sim.lire(c)!);

// ---------------------------------------------------------------------------
// T-07b : création d'un compte du personnel à une adresse déjà prise
// ---------------------------------------------------------------------------

describe('T-07b : compte du personnel à une adresse déjà utilisée par un compte du portail', () => {
  const ADRESSE = 'futur.membre@exemple.test';

  beforeEach(() => {
    sim.utilisateur('sa1', { role: 'superadmin' });
  });

  const creer = async () =>
    app.request(
      '/api/admin/utilisateurs',
      requeteJson('POST', await jetonId({ uid: 'sa1', role: 'superadmin', totp: true }), {
        courriel: ADRESSE,
        nom: 'Fictif',
        prenom: 'Alex',
        role: 'intervenant',
      }),
      env,
    );

  it('compte auto-inscrit non vérifié, sans dossier ouvert → supprimé, compte du personnel créé', async () => {
    sim.utilisateur(
      'squat',
      { role: 'beneficiaire', courriel: ADRESSE, origine: 'auto_inscription', dossierId: 'vieux' },
      { emailVerified: false },
    );
    sim.poser('dossiers/vieux', { numero: 'D-2025-0009', statut: 'refuse', beneficiaireUid: 'squat' });

    const r = await creer();
    expect(r.status).toBe(201);
    const { uid } = (await r.json()) as { uid: string };
    expect(uid).not.toBe('squat');
    expect(sim.comptes.has('squat')).toBe(false);
    expect(sim.lire('utilisateurs/squat')).toBeNull();
    expect(sim.lire('dossiers/vieux')?.beneficiaireUid).toBeNull();
    expect(sim.lire(`utilisateurs/${uid}`)).toMatchObject({ role: 'intervenant', courriel: ADRESSE });
    expect(sim.lire(`utilisateurs/${uid}`)?.origine).toBeUndefined();
    expect(JSON.parse(sim.comptes.get(uid)!.customAttributes!)).toEqual({ role: 'intervenant' });

    const suppression = audits().find(
      (e) => e.action === 'suppression' && (e.cible as { id: string }).id === 'squat',
    );
    expect(suppression).toMatchObject({ acteurId: 'sa1', source: 'serveur', cible: { type: 'utilisateur' } });
    expect(String(suppression!.details)).toContain('adresse non vérifiée');
    expect(String(suppression!.details)).toContain('1 dossier(s) fermé(s) détaché(s)');
    expect(audits().some((e) => String(e.details).includes('en remplacement du compte du portail'))).toBe(
      true,
    );
    expect(JSON.stringify(audits())).not.toContain(ADRESSE);
  });

  it('compte d’authentification orphelin (sans profil ni rôle du personnel) → remplacé', async () => {
    sim.utilisateur('orphelin', { role: 'beneficiaire', courriel: ADRESSE });
    sim.docs.delete('utilisateurs/orphelin');
    const r = await creer();
    expect(r.status).toBe(201);
    expect(sim.comptes.has('orphelin')).toBe(false);
  });

  it('compte du personnel existant → 409, rien de modifié', async () => {
    sim.utilisateur('int9', { role: 'intervenant', courriel: ADRESSE });
    const avant = sim.comptes.size;
    const r = await creer();
    expect(r.status).toBe(409);
    expect((await erreur(r)).message).toContain('Un compte du personnel existe déjà');
    expect(sim.comptes.size).toBe(avant);
    expect(sim.lire('utilisateurs/int9')).not.toBeNull();
    expect(audits()).toHaveLength(0);
  });

  it('compte sans profil portant un rôle du personnel → 409, compte intact', async () => {
    sim.utilisateur('int9', { role: 'accueil', courriel: ADRESSE });
    sim.docs.delete('utilisateurs/int9');
    expect((await creer()).status).toBe(409);
    expect(sim.comptes.has('int9')).toBe(true);
  });

  it('compte lié à un dossier actif ou en attente → 409 « retirez d’abord l’accès au portail du dossier … »', async () => {
    for (const statut of ['actif', 'en_attente']) {
      sim.utilisateur('ben1', { role: 'beneficiaire', courriel: ADRESSE, dossierId: 'd1' });
      sim.poser('dossiers/d1', { numero: 'D-2026-0042', statut, beneficiaireUid: 'ben1' });
      const r = await creer();
      expect(r.status, statut).toBe(409);
      expect((await erreur(r)).message).toContain(
        'retirez d’abord l’accès au portail du dossier D-2026-0042',
      );
      expect(sim.comptes.has('ben1')).toBe(true);
      expect(sim.lire('utilisateurs/ben1')).not.toBeNull();
      expect(sim.lire('dossiers/d1')?.beneficiaireUid).toBe('ben1');
    }
    expect(audits()).toHaveLength(0);
  });

  it('compte lié à un pré-dossier en attente → 409 « traitez d’abord le pré-dossier … »', async () => {
    sim.utilisateur('ben1', {
      role: 'beneficiaire',
      courriel: ADRESSE,
      dossierId: 'pre1',
      origine: 'auto_inscription',
    });
    sim.poser('dossiers/pre1', { numero: 'D-2026-PRE1', statut: 'pre_dossier', beneficiaireUid: 'ben1' });
    const r = await creer();
    expect(r.status).toBe(409);
    expect((await erreur(r)).message).toContain('traitez d’abord le pré-dossier D-2026-PRE1');
    expect(sim.comptes.has('ben1')).toBe(true);
    expect(sim.lire('dossiers/pre1')?.beneficiaireUid).toBe('ben1');
  });
});

// ---------------------------------------------------------------------------
// T-07a : « Accès au portail » — numéro du dossier en cause dans le refus
// ---------------------------------------------------------------------------

describe('T-07a : refus d’« Accès au portail » nommant le dossier en cause', () => {
  const ADRESSE = 'personne.fictive@exemple.test';

  beforeEach(() => {
    sim.utilisateur('int1', { role: 'intervenant' });
    sim.poser('dossiers/d1', {
      numero: 'D-2026-0001',
      statut: 'actif',
      equipeIds: ['int1'],
      identite: { nom: 'Fictif', prenom: 'Camille' },
      coordonnees: { courriel: ADRESSE },
    });
  });

  const ouvrir = async () =>
    app.request(
      '/api/portail/acces',
      requeteJson('POST', await jetonId({ uid: 'int1', role: 'intervenant', totp: true }), {
        dossierId: 'd1',
        courriel: ADRESSE,
      }),
      env,
    );

  it('pré-dossier en attente : son numéro figure dans le message', async () => {
    sim.utilisateur('ben1', { role: 'beneficiaire', courriel: ADRESSE, dossierId: 'pre1' });
    sim.poser('dossiers/pre1', { numero: 'D-2026-PRE9', statut: 'pre_dossier', beneficiaireUid: 'ben1' });
    const r = await ouvrir();
    expect(r.status).toBe(409);
    const m = (await erreur(r)).message;
    expect(m).toContain('pré-dossier en attente');
    expect(m).toContain('D-2026-PRE9');
  });

  it('autre dossier ouvert : son numéro figure dans le message', async () => {
    sim.utilisateur('ben1', { role: 'beneficiaire', courriel: ADRESSE, dossierId: 'autre' });
    sim.poser('dossiers/autre', { numero: 'D-2026-0777', statut: 'actif', beneficiaireUid: 'ben1' });
    const r = await ouvrir();
    expect(r.status).toBe(409);
    const m = (await erreur(r)).message;
    expect(m).toContain('lié à un autre dossier');
    expect(m).toContain('D-2026-0777');
    expect(sim.comptes.has('ben1')).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// N-07 : POST /api/portail/journal
// ---------------------------------------------------------------------------

describe('N-07 : journal d’un compte auto-inscrit écrit par l’API', () => {
  beforeEach(() => {
    sim.utilisateur('auto1', {
      role: 'beneficiaire',
      origine: 'auto_inscription',
      dossierId: 'pre1',
      nom: 'Fictif',
      prenom: 'Camille',
    });
    sim.poser('dossiers/pre1', { numero: 'D-2026-PRE', statut: 'pre_dossier', beneficiaireUid: 'auto1' });
    sim.utilisateur('auto2', { role: 'beneficiaire', origine: 'auto_inscription' });
    sim.utilisateur('ben1', { role: 'beneficiaire', dossierId: 'd1' });
    sim.utilisateur('int1', { role: 'intervenant' });
  });

  const journal = async (uid: string, corps: unknown, o: { role?: string; totp?: boolean } = {}) =>
    app.request(
      '/api/portail/journal',
      requeteJson('POST', await jetonId({ uid, role: o.role ?? 'beneficiaire', totp: o.totp }), corps),
      env,
    );

  it('hors compte auto-inscrit → 403, rien d’écrit', async () => {
    const corps = { action: 'modification', cibleType: 'utilisateur' };
    const r = await journal('ben1', corps);
    expect(r.status).toBe(403);
    expect((await erreur(r)).code).toBe('acces_refuse');
    expect((await journal('int1', corps, { role: 'intervenant', totp: true })).status).toBe(403);
    expect(audits()).toHaveLength(0);
  });

  it('couples action/cible non admis → 400', async () => {
    for (const corps of [
      { action: 'creation', cibleType: 'utilisateur' },
      { action: 'modification', cibleType: 'document' },
      { action: 'export', cibleType: 'consentement' },
      { action: 'suppression', cibleType: 'document' },
      { action: 'creation', cibleType: 'dossier' },
    ]) {
      expect((await journal('auto1', corps)).status, JSON.stringify(corps)).toBe(400);
    }
    expect(audits()).toHaveLength(0);
  });

  it('cible du dossier sans dossier lié → 409', async () => {
    const r = await journal('auto2', { action: 'creation', cibleType: 'document', cibleId: 'p1' });
    expect(r.status).toBe(409);
    expect(audits()).toHaveLength(0);
    // La cible `utilisateur` reste possible sans dossier.
    expect((await journal('auto2', { action: 'modification', cibleType: 'utilisateur' })).status).toBe(200);
  });

  it('forme de l’entrée : acteur, dossier et date fixés par l’API ; champs du client ignorés', async () => {
    const r = await journal('auto1', {
      action: 'creation',
      cibleType: 'document',
      cibleId: 'piece1',
      details: 'Pièce ajoutée',
      acteurId: 'int1',
      dossierId: 'd1',
      date: '2020-01-01T00:00:00Z',
      source: 'client',
    });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true });
    const [e] = audits();
    expect(audits()).toHaveLength(1);
    expect(e).toMatchObject({
      acteurId: 'auto1',
      acteurRole: 'beneficiaire',
      acteurNom: 'Camille Fictif',
      action: 'creation',
      cible: { type: 'document', id: 'piece1', dossierId: 'pre1' },
      details: 'Pièce ajoutée',
      source: 'serveur',
    });
    // Heure du serveur (transformation REQUEST_TIME), jamais la date envoyée par le client.
    expect(e!.date).toBeInstanceOf(HorodatageFs);
    expect(Math.abs((e!.date as HorodatageFs).toMillis() - Date.now())).toBeLessThan(60_000);

    // `utilisateur` : toujours le compte de l'appelant, sans dossier ; `cibleId` ignoré.
    await journal('auto1', { action: 'modification', cibleType: 'utilisateur', cibleId: 'int1' });
    const u = audits().find((x) => (x.cible as { type: string }).type === 'utilisateur')!;
    expect(u.cible).toEqual({ type: 'utilisateur', id: 'auto1' });
  });

  it(`plafond : ${LIMITES.journalPortailUid.limite} entrées par jour et par compte, puis 429`, async () => {
    const corps = { action: 'export', cibleType: 'droits' };
    for (let i = 0; i < LIMITES.journalPortailUid.limite; i++) {
      expect((await journal('auto1', corps)).status).toBe(200);
    }
    const r = await journal('auto1', corps);
    expect(r.status).toBe(429);
    expect(audits()).toHaveLength(LIMITES.journalPortailUid.limite);
    expect(audits()[0]).toMatchObject({ cible: { type: 'droits', dossierId: 'pre1' } });
  });
});
