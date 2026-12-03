import { Hono } from 'hono';
import { beforeEach, describe, expect, it } from 'vitest';

import type { AppEnv, Env } from '../src/env';
import { authentifier } from '../src/lib/auth';
import { gererErreur } from '../src/lib/erreurs';
import { ErreurJeton, verifierJetonFirebase } from '../src/lib/jetons';
import { hoteEmulateurAuth, hoteEmulateurFirestore } from '../src/lib/services';
import { jetonId, PROJET, Simulateur } from './simulateur';

const b64 = (o: unknown): string => Buffer.from(JSON.stringify(o)).toString('base64url');
/** Jeton non signé au format de l'émulateur Auth. */
function jetonEmulateur(uid: string): string {
  const maintenant = Math.floor(Date.now() / 1000);
  return `${b64({ alg: 'none', typ: 'JWT' })}.${b64({
    iss: `https://securetoken.google.com/${PROJET}`,
    aud: PROJET,
    sub: uid,
    iat: maintenant,
    exp: maintenant + 3600,
    auth_time: maintenant,
    role: 'superadmin',
    firebase: { sign_in_provider: 'password', sign_in_second_factor: 'totp' },
  })}.`;
}

describe('vérification des jetons Firebase', () => {
  beforeEach(() => {
    new Simulateur().installer();
  });

  const opts = { projectId: PROJET, environnement: 'production' };

  it('accepte un jeton valide et extrait rôle et second facteur', async () => {
    const j = await verifierJetonFirebase(
      await jetonId({ uid: 'u1', role: 'intervenant', totp: true }),
      opts,
    );
    expect(j.uid).toBe('u1');
    expect(j.role).toBe('intervenant');
    expect(j.secondFacteur).toBe('totp');
  });

  it('refuse une signature invalide', async () => {
    const jeton = await jetonId({ uid: 'u1', cleEtrangere: true });
    await expect(verifierJetonFirebase(jeton, opts)).rejects.toBeInstanceOf(ErreurJeton);
  });

  it('refuse une mauvaise audience', async () => {
    const jeton = await jetonId({ uid: 'u1', audience: 'autre-projet' });
    await expect(verifierJetonFirebase(jeton, opts)).rejects.toBeInstanceOf(ErreurJeton);
  });

  it('refuse un mauvais émetteur', async () => {
    const jeton = await jetonId({ uid: 'u1', emetteur: 'https://securetoken.google.com/autre-projet' });
    await expect(verifierJetonFirebase(jeton, opts)).rejects.toBeInstanceOf(ErreurJeton);
  });

  it('refuse un jeton expiré', async () => {
    const jeton = await jetonId({ uid: 'u1', expireDans: -3600 });
    await expect(verifierJetonFirebase(jeton, opts)).rejects.toBeInstanceOf(ErreurJeton);
  });

  it('refuse un jeton altéré (revendications modifiées)', async () => {
    const jeton = await jetonId({ uid: 'u1', role: 'benevole' });
    const [h, , s] = jeton.split('.');
    const altere = `${h}.${b64({ ...JSON.parse(Buffer.from(jeton.split('.')[1]!, 'base64url').toString()), role: 'superadmin' })}.${s}`;
    await expect(verifierJetonFirebase(altere, opts)).rejects.toBeInstanceOf(ErreurJeton);
  });

  it('refuse les jetons de l’émulateur en production, même si un émulateur est déclaré', async () => {
    await expect(
      verifierJetonFirebase(jetonEmulateur('u1'), { ...opts, emulateur: true }),
    ).rejects.toBeInstanceOf(ErreurJeton);
  });

  it('accepte les jetons de l’émulateur uniquement en dev avec émulateur configuré', async () => {
    const j = await verifierJetonFirebase(jetonEmulateur('u1'), {
      projectId: PROJET,
      environnement: 'dev',
      emulateur: true,
    });
    expect(j.uid).toBe('u1');
    await expect(
      verifierJetonFirebase(jetonEmulateur('u1'), { projectId: PROJET, environnement: 'dev' }),
    ).rejects.toBeInstanceOf(ErreurJeton);
  });

  it('ignore les variables d’émulateur hors dev', () => {
    const env = {
      ENVIRONMENT: 'production',
      FIRESTORE_EMULATOR_HOST: '127.0.0.1:8080',
      FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099',
    } as Env;
    expect(hoteEmulateurFirestore(env)).toBeNull();
    expect(hoteEmulateurAuth(env)).toBeNull();
    expect(hoteEmulateurFirestore({ ...env, ENVIRONMENT: 'dev' })).toBe('127.0.0.1:8080');
  });
});

describe('intergiciel authentifier()', () => {
  let sim: Simulateur;
  let env: Env;
  const app = new Hono<AppEnv>();
  app.use('*', authentifier());
  app.get('/x', (c) => c.json({ uid: c.var.acteur.uid, role: c.var.acteur.role }));
  app.onError(gererErreur);

  const appeler = async (jeton?: string): Promise<{ status: number; code?: string }> => {
    const res = await app.request('/x', { headers: jeton ? { authorization: `Bearer ${jeton}` } : {} }, env);
    const corps = (await res.json()) as { erreur?: { code: string } };
    return { status: res.status, code: corps.erreur?.code };
  };

  beforeEach(async () => {
    sim = new Simulateur().installer();
    env = await sim.env();
    sim.utilisateur('int1', { role: 'intervenant' });
    sim.utilisateur('inactif', { role: 'intervenant', actif: false });
    sim.utilisateur('ben1', { role: 'beneficiaire', dossierId: 'd1' });
  });

  it('sans jeton → 401 non_authentifie', async () => {
    expect(await appeler()).toEqual({ status: 401, code: 'non_authentifie' });
  });

  it('jeton invalide → 401 jeton_invalide', async () => {
    expect(await appeler(await jetonId({ uid: 'int1', cleEtrangere: true }))).toEqual({
      status: 401,
      code: 'jeton_invalide',
    });
  });

  it('profil absent → 403', async () => {
    expect((await appeler(await jetonId({ uid: 'inconnu', role: 'intervenant', totp: true }))).status).toBe(
      403,
    );
  });

  it('compte inactif → 403 compte_inactif', async () => {
    expect(await appeler(await jetonId({ uid: 'inactif', role: 'intervenant', totp: true }))).toEqual({
      status: 403,
      code: 'compte_inactif',
    });
  });

  it('rôle du document différent du claim → 403 claims_obsoletes', async () => {
    expect(await appeler(await jetonId({ uid: 'int1', role: 'admin', totp: true }))).toEqual({
      status: 403,
      code: 'claims_obsoletes',
    });
    expect((await appeler(await jetonId({ uid: 'int1', role: null, totp: true }))).code).toBe(
      'claims_obsoletes',
    );
  });

  it('personnel sans second facteur → 403 mfa_requise', async () => {
    expect(await appeler(await jetonId({ uid: 'int1', role: 'intervenant' }))).toEqual({
      status: 403,
      code: 'mfa_requise',
    });
  });

  it('second facteur non exigé si mfaObligatoire === false', async () => {
    sim.poser('config/securite', { mfaObligatoire: false });
    expect((await appeler(await jetonId({ uid: 'int1', role: 'intervenant' }))).status).toBe(200);
  });

  it('bénéficiaire sans second facteur et personnel avec TOTP → 200', async () => {
    expect((await appeler(await jetonId({ uid: 'ben1', role: 'beneficiaire' }))).status).toBe(200);
    expect((await appeler(await jetonId({ uid: 'int1', role: 'intervenant', totp: true }))).status).toBe(200);
  });

  it('N-10 : jetonsValidesApres présent mais qui n’est pas un horodatage → 401 jeton_invalide', async () => {
    const jeton = await jetonId({ uid: 'ben1', role: 'beneficiaire' });
    for (const valeur of ['2020-01-01T00:00:00Z', 0, null, { seconds: 0 }]) {
      sim.utilisateur('ben1', { role: 'beneficiaire', dossierId: 'd1', jetonsValidesApres: valeur });
      expect(await appeler(jeton)).toEqual({ status: 401, code: 'jeton_invalide' });
    }
  });

  it('S-10 : jeton émis avant jetonsValidesApres → 401 ; après → 200', async () => {
    const jeton = await jetonId({ uid: 'ben1', role: 'beneficiaire' });
    sim.utilisateur('ben1', {
      role: 'beneficiaire',
      dossierId: 'd1',
      jetonsValidesApres: new Date(Date.now() + 60_000),
    });
    expect((await appeler(jeton)).code).toBe('jeton_invalide');
    sim.utilisateur('ben1', {
      role: 'beneficiaire',
      dossierId: 'd1',
      jetonsValidesApres: new Date(Date.now() - 3_600_000),
    });
    expect((await appeler(jeton)).status).toBe(200);
  });

  it('rôle inconnu dans le profil → traité comme inactif', async () => {
    sim.utilisateur('bizarre', { role: 'pirate' });
    expect((await appeler(await jetonId({ uid: 'bizarre', role: 'pirate', totp: true }))).code).toBe(
      'compte_inactif',
    );
  });
});
