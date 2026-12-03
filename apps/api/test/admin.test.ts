import {
  DEFAUT_CONFIG_ARI,
  DEFAUT_CONFIG_ORGANISME,
  DEFAUT_CONFIG_PORTAIL,
  DEFAUT_CONFIG_SECURITE,
  PERMISSIONS_AUCUNES,
  PERMISSIONS_MAXIMALES,
} from '@diane/shared';
import { beforeEach, describe, expect, it } from 'vitest';

import type { Env } from '../src/env';
import { app } from '../src/app';
import { jetonId, requeteJson, Simulateur } from './simulateur';

let sim: Simulateur;
let env: Env;

async function jeton(uid: string): Promise<string> {
  const role = sim.lire(`utilisateurs/${uid}`)?.role as string;
  return jetonId({ uid, role, totp: true });
}

async function appeler(
  methode: string,
  chemin: string,
  uid: string | null,
  corps?: unknown,
): Promise<{ status: number; json: Record<string, unknown> }> {
  const res = await app.request(chemin, requeteJson(methode, uid ? await jeton(uid) : null, corps), env);
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
}

const code = (r: { json: Record<string, unknown> }): string | undefined =>
  (r.json.erreur as { code?: string } | undefined)?.code;

beforeEach(async () => {
  sim = new Simulateur().installer();
  env = await sim.env();
  sim.utilisateur('sa1', { role: 'superadmin' });
  sim.utilisateur('sa2', { role: 'superadmin' });
  sim.utilisateur('adm-max', { role: 'admin', permissions: PERMISSIONS_MAXIMALES });
  sim.utilisateur('adm-bascule', {
    role: 'admin',
    permissions: { ...PERMISSIONS_AUCUNES, basculePortail: true },
  });
  sim.utilisateur('adm-sans', { role: 'admin', permissions: PERMISSIONS_AUCUNES });
  sim.utilisateur('int1', { role: 'intervenant' });
  sim.poser('dossiers/d1', {
    numero: 'D-2026-FICTIF',
    statut: 'actif',
    equipeIds: ['int1'],
    domaines: ['social'],
  });
  sim.poser('config/securite', DEFAUT_CONFIG_SECURITE);
});

describe('routes d’administration réservées au superadmin', () => {
  const routes: [string, string, unknown?][] = [
    [
      'POST',
      '/api/admin/utilisateurs',
      {
        courriel: 'nouvelle.personne@exemple.test',
        nom: 'Fictif',
        prenom: 'Alex',
        role: 'intervenant',
      },
    ],
    ['PATCH', '/api/admin/utilisateurs/int1', { role: 'admin' }],
    ['POST', '/api/admin/utilisateurs/int1/reinitialiser-mfa', {}],
    ['POST', '/api/admin/utilisateurs/int1/lien-mot-de-passe', { envoyerCourriel: false }],
    ['PUT', '/api/admin/config/securite', { ...DEFAUT_CONFIG_SECURITE, mfaObligatoire: false }],
    ['PUT', '/api/admin/config/organisme', DEFAUT_CONFIG_ORGANISME],
    ['PUT', '/api/admin/config/ari', { ...DEFAUT_CONFIG_ARI, actif: true }],
    ['DELETE', '/api/admin/dossiers/d1', { confirmationNumero: 'D-2026-FICTIF', motif: 'Essai' }],
  ];

  for (const uid of ['adm-max', 'int1']) {
    for (const [methode, chemin, corps] of routes) {
      it(`${methode} ${chemin} refusé à ${uid}`, async () => {
        const avant = sim.docs.size;
        const r = await appeler(methode, chemin, uid, corps);
        expect(r.status).toBe(403);
        expect(code(r)).toBe('acces_refuse');
        // Rien n'a été écrit, aucun compte créé ni modifié.
        expect(sim.docs.size).toBe(avant);
        expect(sim.lire('config/securite')?.mfaObligatoire).toBe(true);
        expect(sim.lire('dossiers/d1')).not.toBeNull();
        expect(sim.lire('utilisateurs/int1')?.role).toBe('intervenant');
        expect(sim.appelsVers('identitytoolkit')).toHaveLength(0);
      });
    }
  }

  it('export d’un dossier : admin hors équipe → 404 (existence non révélée)', async () => {
    const r = await appeler('GET', '/api/admin/dossiers/d1/export', 'adm-max');
    expect(r.status).toBe(404);
  });

  it('PUT config/portail : admin sans délégation et intervenant → 403', async () => {
    for (const uid of ['adm-sans', 'int1']) {
      const r = await appeler('PUT', '/api/admin/config/portail', uid, DEFAUT_CONFIG_PORTAIL);
      expect(r.status).toBe(403);
    }
    expect(sim.lire('config/portail')).toBeNull();
  });
});

describe('gestion des comptes par le superadmin', () => {
  it('crée un compte du personnel (Auth + claim + profil + équipe + audit)', async () => {
    const r = await appeler('POST', '/api/admin/utilisateurs', 'sa1', {
      courriel: 'Nouvelle.Personne@exemple.test',
      nom: 'Fictif',
      prenom: 'Alex',
      role: 'admin',
      poles: ['logement'],
    });
    expect(r.status).toBe(201);
    const uid = r.json.uid as string;
    expect(r.json.courrielEnvoye).toBe(true);
    expect(r.json.lienMotDePasse).toBeUndefined();
    const compte = sim.comptes.get(uid)!;
    expect(compte.email).toBe('nouvelle.personne@exemple.test');
    expect(compte.emailVerified).toBe(true);
    expect(JSON.parse(compte.customAttributes!)).toEqual({ role: 'admin' });
    // Le mot de passe aléatoire n'est jamais renvoyé.
    expect(JSON.stringify(r.json)).not.toMatch(/password|motDePasse"/i);
    expect(sim.lire(`utilisateurs/${uid}`)).toMatchObject({
      role: 'admin',
      actif: true,
      permissions: PERMISSIONS_AUCUNES,
      creePar: 'sa1',
    });
    expect(sim.lire(`equipe/${uid}`)).toMatchObject({ role: 'admin', actif: true, poles: ['logement'] });
    const audits = sim.collection('audit').map((c) => sim.lire(c)!);
    expect(audits.some((a) => a.action === 'creation' && a.source === 'serveur')).toBe(true);
  });

  it('refuse une adresse déjà utilisée (409) sans rien créer', async () => {
    const avant = sim.comptes.size;
    const r = await appeler('POST', '/api/admin/utilisateurs', 'sa1', {
      courriel: 'int1@exemple.test',
      nom: 'Fictif',
      prenom: 'Alex',
      role: 'intervenant',
    });
    expect(r.status).toBe(409);
    expect(sim.comptes.size).toBe(avant);
  });

  it('PATCH synchronise le claim, et la désactivation désactive le compte et révoque les sessions', async () => {
    let r = await appeler('PATCH', '/api/admin/utilisateurs/int1', 'sa1', { role: 'accueil' });
    expect(r.status).toBe(200);
    expect(JSON.parse(sim.comptes.get('int1')!.customAttributes!)).toEqual({ role: 'accueil' });
    expect(sim.lire('equipe/int1')).toMatchObject({ role: 'accueil' });

    r = await appeler('PATCH', '/api/admin/utilisateurs/int1', 'sa1', { actif: false });
    expect(r.status).toBe(200);
    expect(sim.comptes.get('int1')!.disabled).toBe(true);
    expect(sim.comptes.get('int1')!.validSince).toBeDefined();
    expect(sim.lire('utilisateurs/int1')?.actif).toBe(false);
  });

  it('interdit de passer un compte du personnel en bénéficiaire', async () => {
    const r = await appeler('PATCH', '/api/admin/utilisateurs/int1', 'sa1', { role: 'beneficiaire' });
    expect(r.status).toBe(400);
  });

  it('interdit l’auto-rétrogradation et l’auto-désactivation', async () => {
    expect((await appeler('PATCH', '/api/admin/utilisateurs/sa1', 'sa1', { role: 'admin' })).status).toBe(
      403,
    );
    expect((await appeler('PATCH', '/api/admin/utilisateurs/sa1', 'sa1', { actif: false })).status).toBe(403);
    expect(sim.lire('utilisateurs/sa1')).toMatchObject({ role: 'superadmin', actif: true });
  });

  it('garde du dernier superadmin actif : rétrogradations croisées simultanées', async () => {
    const [a, b] = await Promise.all([
      appeler('PATCH', '/api/admin/utilisateurs/sa2', 'sa1', { role: 'admin' }),
      appeler('PATCH', '/api/admin/utilisateurs/sa1', 'sa2', { role: 'admin' }),
    ]);
    const statuts = [a.status, b.status].sort();
    expect(statuts[0]).toBe(200);
    expect([403, 409]).toContain(statuts[1]);
    const actifs = ['sa1', 'sa2'].filter((u) => {
      const p = sim.lire(`utilisateurs/${u}`)!;
      return p.role === 'superadmin' && p.actif === true;
    });
    expect(actifs).toHaveLength(1);
  });

  it('garde du dernier superadmin actif : refus si aucun autre superadmin actif', async () => {
    // sa2 est l'appelant ; le profil de sa1 (cible) est le dernier superadmin actif une fois sa2 désactivé
    // entre l'authentification et la transaction (simulé en retirant sa2 des superadmins actifs).
    sim.poser('utilisateurs/sa2', { ...sim.lire('utilisateurs/sa2')!, actif: true });
    const jetonSa2 = await jeton('sa2');
    const original = sim.traiter.bind(sim);
    let fait = false;
    sim.traiter = async (req: Request) => {
      if (!fait && req.url.includes(':beginTransaction')) {
        fait = true;
        sim.poser('utilisateurs/sa2', { ...sim.lire('utilisateurs/sa2')!, actif: false });
      }
      return original(req);
    };
    const res = await app.request(
      '/api/admin/utilisateurs/sa1',
      requeteJson('PATCH', jetonSa2, { actif: false }),
      env,
    );
    expect(res.status).toBe(409);
    expect(sim.lire('utilisateurs/sa1')).toMatchObject({ role: 'superadmin', actif: true });
  });

  it('réinitialisation MFA : retire les facteurs et révoque les sessions', async () => {
    sim.comptes.get('int1')!.mfaInfo = [{ mfaEnrollmentId: 'x', totpInfo: {} }];
    const r = await appeler('POST', '/api/admin/utilisateurs/int1/reinitialiser-mfa', 'sa1');
    expect(r.status).toBe(200);
    expect(sim.comptes.get('int1')!.mfaInfo).toEqual([]);
    expect(sim.comptes.get('int1')!.validSince).toBeDefined();
  });

  it('S-09 : lien de mot de passe jamais renvoyé en production, courriel envoyé par Firebase', async () => {
    const r = await appeler('POST', '/api/admin/utilisateurs/int1/lien-mot-de-passe', 'sa1', {
      envoyerCourriel: false,
    });
    expect(r.status).toBe(200);
    expect(r.json.lien).toBeUndefined();
    expect(r.json).toMatchObject({ courrielEnvoye: true, courriel: 'int1@exemple.test' });
    const oob = sim.appelsVers(':sendOobCode').map((x) => x.corps as Record<string, unknown>);
    expect(oob.length).toBeGreaterThan(0);
    expect(oob.every((c) => c.returnOobLink === undefined && c.requestType === 'PASSWORD_RESET')).toBe(true);
    expect(sim.collection('audit').some((x) => String(sim.lire(x)?.details).includes('envoyé'))).toBe(true);
  });

  it('S-09 : le lien n’est renvoyable qu’en développement avec l’émulateur Auth', async () => {
    const { lienRenvoyable } = await import('../src/routes/admin-utilisateurs');
    expect(lienRenvoyable(env)).toBe(false);
    expect(lienRenvoyable({ ...env, ENVIRONMENT: 'dev' })).toBe(false);
    expect(
      lienRenvoyable({ ...env, ENVIRONMENT: 'dev', FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099' }),
    ).toBe(true);
    expect(
      lienRenvoyable({ ...env, ENVIRONMENT: 'production', FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099' }),
    ).toBe(false);
  });

  it('S-10 : désactivation et réinitialisation MFA invalident les jetons déjà émis', async () => {
    const ancien = await jeton('int1');
    expect((await app.request('/api/moi', requeteJson('GET', ancien), env)).status).toBe(200);
    expect((await appeler('POST', '/api/admin/utilisateurs/int1/reinitialiser-mfa', 'sa1')).status).toBe(200);
    expect(sim.lire('utilisateurs/int1')?.jetonsValidesApres).toBeDefined();
    const refus = await app.request('/api/moi', requeteJson('GET', ancien), env);
    expect(refus.status).toBe(401);
    // Une nouvelle connexion (auth_time postérieur) est acceptée.
    const neuf = await jetonId({ uid: 'int1', role: 'intervenant', totp: true, authTimeDecalage: 5 });
    expect((await app.request('/api/moi', requeteJson('GET', neuf), env)).status).toBe(200);

    expect((await appeler('PATCH', '/api/admin/utilisateurs/sa2', 'sa1', { actif: false })).status).toBe(200);
    expect(sim.lire('utilisateurs/sa2')?.jetonsValidesApres).toBeDefined();
  });
});

describe('configuration du portail', () => {
  beforeEach(() => {
    sim.poser('config/portail', {
      modules: {
        ...DEFAUT_CONFIG_PORTAIL.modules,
        autoInscription: { actif: false, domaines: ['social'], quotaMensuel: 10 },
      },
    });
  });

  it('admin délégué (basculePortail) : seuls les drapeaux actif sont appliqués', async () => {
    const r = await appeler('PUT', '/api/admin/config/portail', 'adm-bascule', {
      modules: {
        // Valeur inchangée (inactif) : les réglages fournis sont ignorés, sans refus.
        autoInscription: { actif: false, domaines: ['logement', 'insertion'], quotaMensuel: 9999 },
        priseRdv: { actif: false },
      },
      autreChamp: 'ignoré',
    });
    expect(r.status).toBe(200);
    const cfg = sim.lire('config/portail')!;
    const modules = cfg.modules as typeof DEFAUT_CONFIG_PORTAIL.modules;
    expect(modules.autoInscription).toEqual({ actif: false, domaines: ['social'], quotaMensuel: 10 });
    expect(modules.priseRdv.actif).toBe(false);
    expect(modules.depotPieces.actif).toBe(true);
    expect(cfg.autreChamp).toBeUndefined();
    expect(cfg.modifiePar).toBe('adm-bascule');
  });

  it('N-13 : la bascule de l’auto-inscription est réservée au super administrateur', async () => {
    const avant = JSON.stringify(sim.lire('config/portail'));
    const refus = await appeler('PUT', '/api/admin/config/portail', 'adm-bascule', {
      modules: { autoInscription: { actif: true }, priseRdv: { actif: false } },
    });
    expect(refus.status).toBe(403);
    expect(code(refus)).toBe('acces_refuse');
    // Rien n'est écrit, pas même les autres modules du même envoi.
    expect(JSON.stringify(sim.lire('config/portail'))).toBe(avant);
    // Et la désactivation aussi.
    sim.poser('config/portail', {
      modules: {
        ...DEFAUT_CONFIG_PORTAIL.modules,
        autoInscription: { actif: true, domaines: [], quotaMensuel: null },
      },
    });
    const r = await appeler('PUT', '/api/admin/config/portail', 'adm-bascule', {
      modules: { autoInscription: { actif: false } },
    });
    expect(r.status).toBe(403);
  });

  it('superadmin : configuration complète', async () => {
    const r = await appeler('PUT', '/api/admin/config/portail', 'sa1', {
      modules: {
        ...DEFAUT_CONFIG_PORTAIL.modules,
        autoInscription: { actif: true, domaines: ['logement'], quotaMensuel: null },
      },
    });
    expect(r.status).toBe(200);
    const modules = sim.lire('config/portail')!.modules as typeof DEFAUT_CONFIG_PORTAIL.modules;
    expect(modules.autoInscription).toEqual({ actif: true, domaines: ['logement'], quotaMensuel: null });
  });
});

describe('N-14 : acceptation du fournisseur externe d’Ari', () => {
  const ari = (o: Record<string, unknown>) => ({ ...DEFAUT_CONFIG_ARI, actif: true, ...o });
  const acceptation = () =>
    sim.lire('config/ari')?.acceptationExterne as
      { fournisseur: string; par: string; le: unknown } | undefined;
  const dernierAudit = () =>
    sim
      .collection('audit')
      .map((c) => sim.lire(c)!)
      .filter((e) => (e.cible as { id?: string }).id === 'ari')
      .map((e) => String(e.details))
      .at(-1) ?? '';

  it('enregistrée avec le fournisseur, l’heure et l’auteur ; conservée pour le même fournisseur', async () => {
    expect(
      (await appeler('PUT', '/api/admin/config/ari', 'sa1', ari({ fournisseur: 'anthropic' }))).status,
    ).toBe(200);
    expect(acceptation()).toBeUndefined();
    expect(dernierAudit()).toContain('acceptation externe : absente');

    await appeler(
      'PUT',
      '/api/admin/config/ari',
      'sa1',
      ari({ fournisseur: 'anthropic', accepterFournisseurExterne: true }),
    );
    expect(acceptation()).toMatchObject({ fournisseur: 'anthropic', par: 'sa1' });
    expect(acceptation()?.le).toBeDefined();
    expect(dernierAudit()).toMatch(/fournisseur : .* → .*Anthropic/);
    expect(dernierAudit()).toContain('accordée (anthropic, par sa1)');

    // Autre modification, même fournisseur, par un autre super administrateur : acceptation conservée.
    await appeler('PUT', '/api/admin/config/ari', 'sa2', ari({ fournisseur: 'anthropic', modele: 'x' }));
    expect(acceptation()).toMatchObject({ fournisseur: 'anthropic', par: 'sa1' });
    expect(dernierAudit()).toContain('conservée');
  });

  it('caduque quand le fournisseur change ; jamais fournie par le client ; audit sans secret', async () => {
    sim.poser(
      'config/ari',
      ari({
        fournisseur: 'anthropic',
        acceptationExterne: { fournisseur: 'anthropic', le: new Date(), par: 'sa1' },
      }),
    );
    const r = await appeler('PUT', '/api/admin/config/ari', 'sa2', {
      ...ari({ fournisseur: 'gemini' }),
      acceptationExterne: { fournisseur: 'gemini', le: new Date().toISOString(), par: 'sa2' },
    });
    expect(r.status).toBe(200);
    expect(acceptation()).toBeUndefined();
    expect(dernierAudit()).toContain('caduque (changement de fournisseur : anthropic → gemini)');
    expect(dernierAudit()).not.toMatch(/cle|key|secret/i);

    await appeler(
      'PUT',
      '/api/admin/config/ari',
      'sa2',
      ari({ fournisseur: 'workers-ai', accepterFournisseurExterne: true }),
    );
    expect(acceptation()).toBeUndefined();
  });

  it('réservée au super administrateur', async () => {
    const r = await appeler(
      'PUT',
      '/api/admin/config/ari',
      'adm-max',
      ari({ fournisseur: 'anthropic', accepterFournisseurExterne: true }),
    );
    expect(r.status).toBe(403);
    expect(sim.lire('config/ari')).toBeNull();
  });
});
