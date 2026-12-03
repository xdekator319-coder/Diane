/**
 * Contre-audit de sécurité : N-01 / N-15 (accès au portail d'un compte existant), N-07 (configuration
 * publique en cache, plafond de connexion, IPv6 regroupée par /64).
 */
import { DEFAUT_CONFIG_PORTAIL } from '@diane/shared';
import { beforeEach, describe, expect, it } from 'vitest';

import type { Env } from '../src/env';
import { app } from '../src/app';
import { viderCacheConfigPublique } from '../src/lib/config';
import { HorodatageFs } from '../src/lib/firestore';
import { prefixeIp } from '../src/lib/limites';
import { jetonId, requeteJson, Simulateur } from './simulateur';

let sim: Simulateur;
let env: Env;

beforeEach(async () => {
  sim = new Simulateur().installer();
  env = await sim.env();
});

const erreur = async (r: Response): Promise<{ code: string; message: string }> =>
  ((await r.json()) as { erreur: { code: string; message: string } }).erreur;

// ---------------------------------------------------------------------------
// N-15 / N-01 : POST /api/portail/acces
// ---------------------------------------------------------------------------

describe('N-15 / N-01 : accès au portail', () => {
  const COURRIEL = 'personne.fictive@exemple.test';

  beforeEach(() => {
    sim.utilisateur('int1', { role: 'intervenant' });
    sim.utilisateur('int2', { role: 'intervenant' });
    sim.poser('dossiers/d1', {
      numero: 'D-2026-0001',
      statut: 'actif',
      equipeIds: ['int1', 'int2'],
      referentId: 'int2',
      identite: { nom: 'Fictif', prenom: 'Camille' },
      coordonnees: { courriel: COURRIEL },
    });
  });

  const ouvrir = async (corps: Record<string, unknown>, uid = 'int1') =>
    app.request(
      '/api/portail/acces',
      requeteJson('POST', await jetonId({ uid, role: 'intervenant', totp: true }), {
        dossierId: 'd1',
        courriel: COURRIEL,
        ...corps,
      }),
      env,
    );

  it('adresse différente de celle de la fiche → 422 donnees_incoherentes, rien de créé', async () => {
    const r = await ouvrir({ courriel: 'autre.adresse@exemple.test' });
    expect(r.status).toBe(422);
    const e = await erreur(r);
    expect(e.code).toBe('donnees_incoherentes');
    expect(e.message).toContain('Mettez d’abord à jour le courriel de la fiche');
    expect(sim.comptes.has('uid-auto-1')).toBe(false);
    expect(sim.lire('dossiers/d1')?.beneficiaireUid).toBeUndefined();
  });

  it('fiche sans courriel → 422', async () => {
    const { coordonnees: _c, ...sansCourriel } = sim.lire('dossiers/d1')!;
    sim.poser('dossiers/d1', sansCourriel);
    expect((await ouvrir({})).status).toBe(422);
  });

  it('comparaison sans casse ni espaces', async () => {
    const r = await ouvrir({ courriel: '  Personne.Fictive@EXEMPLE.test ' });
    expect(r.status).toBe(201);
  });

  it('dossier ni actif ni en attente → 409', async () => {
    for (const statut of ['pre_dossier', 'clos', 'refuse', 'archive']) {
      sim.poser('dossiers/d1', { ...sim.lire('dossiers/d1')!, statut });
      const r = await ouvrir({});
      expect(r.status).toBe(409);
    }
    expect(sim.lire('dossiers/d1')?.beneficiaireUid).toBeUndefined();
    sim.poser('dossiers/d1', { ...sim.lire('dossiers/d1')!, statut: 'en_attente' });
    expect((await ouvrir({})).status).toBe(201);
  });

  it('nouveau compte : référent prévenu, audit écrit', async () => {
    const r = await ouvrir({});
    expect(r.status).toBe(201);
    const { uid } = (await r.json()) as { uid: string };
    expect(sim.lire('dossiers/d1')?.beneficiaireUid).toBe(uid);
    const notes = sim.collection('notifications').map((c) => sim.lire(c)!);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({ destinataireId: 'int2', type: 'systeme', dossierId: 'd1' });
    const audit = sim.collection('audit').map((c) => sim.lire(c)!);
    expect(audit.some((e) => String(e.details).includes('Compte du portail créé'))).toBe(true);
  });

  it('pas de notification à soi-même : le référent qui ouvre l’accès n’est pas prévenu', async () => {
    expect((await ouvrir({}, 'int2')).status).toBe(201);
    expect(sim.collection('notifications')).toHaveLength(0);
  });

  it('compte existant : mot de passe remplacé, sessions révoquées, lien envoyé, puis liaison', async () => {
    sim.utilisateur('ben1', { role: 'beneficiaire', courriel: COURRIEL });
    const r = await ouvrir({ envoyerInvitation: false });
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ uid: 'ben1', existant: true, courrielEnvoye: true });
    const compte = sim.comptes.get('ben1')!;
    expect(compte.motsDePasseModifies).toBe(1);
    expect(compte.validSince).toBeDefined();
    // Le lien est envoyé même si l'intervenant n'a pas demandé d'invitation : seule la boîte fait foi.
    expect(sim.liensEnvoyes).toEqual([COURRIEL]);
    expect(sim.lire('utilisateurs/ben1')).toMatchObject({ dossierId: 'd1' });
    expect(sim.lire('utilisateurs/ben1')?.jetonsValidesApres).toBeInstanceOf(HorodatageFs);
    expect(sim.lire('dossiers/d1')?.beneficiaireUid).toBe('ben1');
    const audit = sim.collection('audit').map((c) => String(sim.lire(c)!.details));
    expect(audit.some((d) => d.includes('mot de passe remplacé, sessions révoquées'))).toBe(true);
    expect(sim.collection('notifications')).toHaveLength(1);
  });

  it('compte existant sans profil : profil créé avec jetonsValidesApres', async () => {
    sim.utilisateur('ben1', { role: 'beneficiaire', courriel: COURRIEL });
    sim.docs.delete('utilisateurs/ben1');
    expect((await ouvrir({})).status).toBe(200);
    expect(sim.lire('utilisateurs/ben1')).toMatchObject({ role: 'beneficiaire', dossierId: 'd1' });
    expect(sim.lire('utilisateurs/ben1')?.jetonsValidesApres).toBeInstanceOf(HorodatageFs);
  });

  for (const panne of ['motDePasseEnEchec', 'lienEnEchec'] as const) {
    it(`compte existant, échec (${panne}) → 503, rien n’est lié`, async () => {
      sim.utilisateur('ben1', { role: 'beneficiaire', courriel: COURRIEL });
      sim[panne] = true;
      const r = await ouvrir({});
      expect(r.status).toBe(503);
      expect(sim.lire('dossiers/d1')?.beneficiaireUid).toBeUndefined();
      expect(sim.lire('utilisateurs/ben1')?.dossierId).toBeUndefined();
      expect(sim.lire('utilisateurs/ben1')?.jetonsValidesApres).toBeUndefined();
      expect(sim.collection('notifications')).toHaveLength(0);
    });
  }

  it('adresse d’un compte du personnel → 409, aucune réinitialisation', async () => {
    sim.utilisateur('adm9', { role: 'admin', courriel: COURRIEL });
    expect((await ouvrir({})).status).toBe(409);
    expect(sim.comptes.get('adm9')?.motsDePasseModifies).toBeUndefined();
    expect(sim.liensEnvoyes).toEqual([]);
  });

  it('compte déjà lié à un autre dossier → 409, aucune réinitialisation', async () => {
    sim.utilisateur('ben1', { role: 'beneficiaire', courriel: COURRIEL, dossierId: 'autre' });
    expect((await ouvrir({})).status).toBe(409);
    expect(sim.comptes.get('ben1')?.motsDePasseModifies).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// N-07 : configuration publique, plafond de connexion, IPv6
// ---------------------------------------------------------------------------

describe('N-07 : GET /api/public/config', () => {
  beforeEach(() => {
    sim.poser('config/portail', {
      modules: {
        ...DEFAUT_CONFIG_PORTAIL.modules,
        autoInscription: { actif: true, domaines: ['logement'], quotaMensuel: 7 },
      },
      modifiePar: 'sa-secret',
    });
    sim.poser('config/organisme', {
      nom: 'Organisme fictif',
      courriel: 'contact@exemple.test',
      mentionsConsentement: 'Mentions fictives.',
      versionConsentement: '2.0',
      modifiePar: 'sa-secret',
    });
  });

  const lireConfig = () => app.request('/api/public/config', {}, env);

  it('sans authentification ; seuls les champs d’une page publique ; cachable 60 s', async () => {
    const r = await lireConfig();
    expect(r.status).toBe(200);
    expect(r.headers.get('cache-control')).toBe('public, max-age=60');
    const texte = await r.text();
    expect(texte).not.toContain('sa-secret');
    expect(texte).not.toContain('quotaMensuel');
    expect(texte).not.toContain('logement');
    const corps = JSON.parse(texte) as {
      portail: { modules: Record<string, { actif: boolean }> };
      organisme: Record<string, unknown>;
    };
    expect(corps.portail.modules.autoInscription).toEqual({ actif: true });
    expect(Object.keys(corps.portail.modules).sort()).toEqual(
      Object.keys(DEFAUT_CONFIG_PORTAIL.modules).sort(),
    );
    expect(corps.organisme).toMatchObject({
      nom: 'Organisme fictif',
      courriel: 'contact@exemple.test',
      versionConsentement: '2.0',
    });
  });

  it('servie depuis le cache : une seule lecture Firestore pour plusieurs appels', async () => {
    const lectures = () =>
      sim.appels.filter((a) => a.url.includes('/documents') && JSON.stringify(a).includes('config/portail'))
        .length;
    await lireConfig();
    const apres1 = lectures();
    expect(apres1).toBeGreaterThan(0);
    await lireConfig();
    await lireConfig();
    expect(lectures()).toBe(apres1);
  });

  it('les autres routes restent no-store', async () => {
    const r = await app.request('/api/sante', {}, env);
    expect(r.headers.get('cache-control')).toBe('no-store');
  });

  it('l’inscription lit la configuration depuis le même cache', async () => {
    const corps = {
      courriel: 'nouvelle@exemple.test',
      motDePasse: 'UnMotDePasse2026',
      prenom: 'Camille',
      nom: 'Fictif',
      accepteConditions: true,
    };
    const inscrire = (courriel: string) =>
      app.request(
        '/api/portail/inscription',
        requeteJson('POST', null, { ...corps, courriel }, { 'cf-connecting-ip': '203.0.113.50' }),
        env,
      );
    expect((await inscrire('a1@exemple.test')).status).toBe(200);
    // Désactivation : l'isolat sert encore la valeur en cache (≤ 60 s)...
    sim.poser('config/portail', { modules: DEFAUT_CONFIG_PORTAIL.modules });
    expect((await inscrire('a2@exemple.test')).status).toBe(200);
    // ... jusqu'à expiration (ou modification par cet isolat).
    viderCacheConfigPublique();
    expect((await inscrire('a3@exemple.test')).status).toBe(403);
  });

  it('une modification de config/portail par l’API vide le cache de l’isolat', async () => {
    sim.utilisateur('sa1', { role: 'superadmin' });
    await lireConfig();
    const r = await app.request(
      '/api/admin/config/portail',
      requeteJson('PUT', await jetonId({ uid: 'sa1', role: 'superadmin', totp: true }), {
        modules: DEFAUT_CONFIG_PORTAIL.modules,
      }),
      env,
    );
    expect(r.status).toBe(200);
    const corps = (await (await lireConfig()).json()) as {
      portail: { modules: { autoInscription: { actif: boolean } } };
    };
    expect(corps.portail.modules.autoInscription.actif).toBe(false);
  });
});

describe('N-07 : plafond de POST /api/session/connexion par compte', () => {
  it('au-delà de 10 appels en 10 min → 429, sans nouvelle écriture', async () => {
    sim.utilisateur('ben1', { role: 'beneficiaire', dossierId: 'd1' });
    const jeton = await jetonId({ uid: 'ben1', role: 'beneficiaire' });
    const connecter = () => app.request('/api/session/connexion', requeteJson('POST', jeton, {}), env);
    for (let i = 0; i < 10; i++) expect((await connecter()).status).toBe(200);
    const audits = sim.collection('audit').length;
    const r = await connecter();
    expect(r.status).toBe(429);
    expect(sim.collection('audit')).toHaveLength(audits);
    // Un autre compte n'est pas touché.
    sim.utilisateur('ben2', { role: 'beneficiaire', dossierId: 'd2' });
    const autre = await jetonId({ uid: 'ben2', role: 'beneficiaire' });
    expect((await app.request('/api/session/connexion', requeteJson('POST', autre, {}), env)).status).toBe(
      200,
    );
  });
});

describe('N-07 : IPv6 regroupée par /64', () => {
  it('prefixeIp', () => {
    expect(prefixeIp('203.0.113.7')).toBe('203.0.113.7');
    expect(prefixeIp('::ffff:198.51.100.4')).toBe('198.51.100.4');
    expect(prefixeIp('2001:db8:1:2:3:4:5:6')).toBe('2001:db8:1:2::/64');
    expect(prefixeIp('2001:DB8:1:2::9')).toBe('2001:db8:1:2::/64');
    expect(prefixeIp('2001:0db8:0000:0002:aaaa::1')).toBe('2001:db8:0:2::/64');
    expect(prefixeIp('2001:db8::1')).toBe('2001:db8:0:0::/64');
    expect(prefixeIp('::1')).toBe('0:0:0:0::/64');
    expect(prefixeIp('fe80::1%eth0')).toBe('fe80:0:0:0::/64');
    // Non reconnu : renvoyé tel quel (jamais regroupé à tort).
    expect(prefixeIp('1:2:3:4::5:6:7:8')).toBe('1:2:3:4::5:6:7:8');
    expect(prefixeIp('1::2::3')).toBe('1::2::3');
    expect(prefixeIp('zzzz::1')).toBe('zzzz::1');
  });

  it('inscription : faire tourner les adresses d’un même /64 ne contourne pas la limite', async () => {
    sim.poser('config/portail', {
      modules: {
        ...DEFAUT_CONFIG_PORTAIL.modules,
        autoInscription: { actif: true, domaines: [], quotaMensuel: null },
      },
    });
    const inscrire = (i: number, ip: string) =>
      app.request(
        '/api/portail/inscription',
        requeteJson(
          'POST',
          null,
          {
            courriel: `v6-${i}@exemple.test`,
            motDePasse: 'UnMotDePasse2026',
            prenom: 'Camille',
            nom: 'Fictif',
            accepteConditions: true,
          },
          { 'cf-connecting-ip': ip },
        ),
        env,
      );
    const statuts: number[] = [];
    for (let i = 0; i < 6; i++) statuts.push((await inscrire(i, `2001:db8:1:2::${i + 1}`)).status);
    expect(statuts).toEqual([200, 200, 200, 200, 200, 429]);
    // Un autre /64 n'est pas concerné.
    expect((await inscrire(9, '2001:db8:1:3::1')).status).toBe(200);
  });
});
