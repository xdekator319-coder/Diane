/**
 * S-04 / S-27 (filtres gratuits, plafonds globaux, quota non épuisable), Q-29 (nouvelle demande après refus),
 * S-01 a (liaison d'un compte existant), Q-01 (recalcul manuel limité), S-05 (audit).
 */
import { DEFAUT_CONFIG_PORTAIL, PERMISSIONS_MAXIMALES } from '@diane/shared';
import { beforeEach, describe, expect, it } from 'vitest';

import type { Env } from '../src/env';
import { app } from '../src/app';
import { jetonId, requeteJson, Simulateur } from './simulateur';

let sim: Simulateur;
let env: Env;

function activerAutoInscription(quotaMensuel: number | null = null, actif = true): void {
  sim.poser('config/portail', {
    modules: { ...DEFAUT_CONFIG_PORTAIL.modules, autoInscription: { actif, domaines: [], quotaMensuel } },
  });
}

const ecrituresLimites = (): number =>
  sim.appelsVers(':commit').filter((a) => JSON.stringify(a.corps).includes('/limites/')).length;

beforeEach(async () => {
  sim = new Simulateur().installer();
  env = await sim.env();
});

describe('S-04 : inscription anonyme', () => {
  const corps = {
    courriel: 'nouvelle@exemple.test',
    motDePasse: 'UnMotDePasse2026',
    prenom: 'Camille',
    nom: 'Fictif',
    accepteConditions: true,
  };
  const inscrire = (c: unknown, ip = '203.0.113.9') =>
    app.request('/api/portail/inscription', requeteJson('POST', null, c, { 'cf-connecting-ip': ip }), env);

  it('corps invalide, piège ou module inactif : aucune écriture Firestore', async () => {
    activerAutoInscription(null, false);
    expect((await inscrire({ courriel: 'x' })).status).toBe(400);
    expect((await inscrire({ ...corps, piege: 'robot' })).status).toBe(200);
    expect((await inscrire(corps)).status).toBe(403);
    expect(ecrituresLimites()).toBe(0);
    expect(sim.appelsVers(':commit')).toHaveLength(0);
  });

  it('filtre en mémoire : au-delà de la limite, refus sans nouvelle écriture', async () => {
    activerAutoInscription();
    for (let i = 0; i < 5; i++) await inscrire({ ...corps, courriel: `p${i}@exemple.test` });
    const avant = ecrituresLimites();
    const r = await inscrire({ ...corps, courriel: 'p9@exemple.test' });
    expect(r.status).toBe(429);
    expect(ecrituresLimites()).toBe(avant);
  });

  it('compteur IP et plafond global écrits dans un seul commit ; profil marqué auto-inscription', async () => {
    activerAutoInscription();
    expect((await inscrire(corps)).status).toBe(200);
    const commits = sim.appelsVers(':commit').filter((a) => JSON.stringify(a.corps).includes('/limites/'));
    expect(commits).toHaveLength(1);
    expect(JSON.stringify(commits[0]!.corps)).toContain('inscription-globale');
    const uid = [...sim.comptes.keys()][0]!;
    expect(sim.lire(`utilisateurs/${uid}`)?.origine).toBe('auto_inscription');
  });
});

describe('S-27 / Q-29 : pré-demande', () => {
  const demande = {
    identite: {
      nom: 'Fictif',
      prenom: 'Camille',
      dateNaissance: '1990-04-12',
      langues: ['français'],
      interpretariat: false,
    },
    coordonnees: {
      telephones: [{ numero: '555-010-0199', type: 'mobile', principal: true }],
      sansDomicileFixe: false,
    },
    foyer: { membres: [] },
    besoins: { domaines: ['logement'], parDomaine: {} },
    consentement: {
      accepte: true,
      versionTexte: '1.0',
      partageEquipe: true,
      partagePartenaires: false,
      signataire: 'Camille Fictif',
    },
  };
  const deposer = async (uid: string, courrielVerifie: boolean, ip = '198.51.100.1') =>
    app.request(
      '/api/portail/pre-demande',
      requeteJson('POST', await jetonId({ uid, role: 'beneficiaire', courrielVerifie }), demande, {
        'cf-connecting-ip': ip,
      }),
      env,
    );

  it('S-27 : adresse non vérifiée → 403 sans consommer le quota ; quota mensuel des adresses vérifiées', async () => {
    activerAutoInscription(2);
    for (let i = 1; i <= 4; i++) sim.utilisateur(`b${i}`, { role: 'beneficiaire' });
    expect((await deposer('b1', true, '198.51.100.1')).status).toBe(201);
    const nonVerifiee = await deposer('b2', false, '198.51.100.2');
    expect(nonVerifiee.status).toBe(403);
    expect(((await nonVerifiee.json()) as { erreur: { message: string } }).erreur.message).toMatch(
      /Confirmez/,
    );
    expect(sim.lire('utilisateurs/b2')?.dossierId).toBeUndefined();
    expect((await deposer('b3', true, '198.51.100.3')).status).toBe(201);
    expect((await deposer('b4', true, '198.51.100.4')).status).toBe(429);
  });

  it('Q-29 : nouvelle demande possible après un refus (hors fusion), pas après une fusion', async () => {
    activerAutoInscription();
    sim.utilisateur('b1', { role: 'beneficiaire', dossierId: 'ancien' });
    sim.poser('dossiers/ancien', { numero: 'D-OLD', statut: 'refuse', fusionneVers: 'autre' });
    expect((await deposer('b1', true)).status).toBe(409);
    sim.poser('dossiers/ancien', { numero: 'D-OLD', statut: 'refuse' });
    expect((await deposer('b1', true)).status).toBe(201);
  });
});

describe('S-01 a, R-07 : compte existant à l’adresse de la fiche', () => {
  it('jamais lié, même non vérifié : supprimé et remplacé par un compte neuf', async () => {
    sim.utilisateur('int1', { role: 'intervenant' });
    sim.utilisateur('ben9', { role: 'beneficiaire' }, { emailVerified: false });
    sim.poser('dossiers/d1', {
      numero: 'D-1',
      statut: 'actif',
      equipeIds: ['int1'],
      referentId: 'int1',
      coordonnees: { courriel: 'ben9@exemple.test' },
    });
    const r = await app.request(
      '/api/portail/acces',
      requeteJson('POST', await jetonId({ uid: 'int1', role: 'intervenant', totp: true }), {
        dossierId: 'd1',
        courriel: 'ben9@exemple.test',
      }),
      env,
    );
    expect(r.status).toBe(201);
    const { uid } = (await r.json()) as { uid: string };
    expect(uid).not.toBe('ben9');
    expect(sim.lire('dossiers/d1')?.beneficiaireUid).toBe(uid);
    expect(sim.lire('utilisateurs/ben9')).toBeNull();
    expect(sim.comptes.has('ben9')).toBe(false);
  });
});

describe('Q-01 : recalcul manuel des statistiques', () => {
  it('une fois par heure pour tout l’organisme → 429 avec message clair', async () => {
    sim.utilisateur('sa1', { role: 'superadmin' });
    sim.utilisateur('adm1', { role: 'admin', permissions: PERMISSIONS_MAXIMALES });
    const recalculer = async (uid: string, role: string) =>
      app.request(
        '/api/statistiques/recalculer',
        requeteJson('POST', await jetonId({ uid, role, totp: true }), {}),
        env,
      );
    const r1 = await recalculer('sa1', 'superadmin');
    expect(r1.status).toBe(200);
    expect(sim.lire('statistiques/global')).not.toBeNull();
    const r2 = await recalculer('adm1', 'admin');
    expect(r2.status).toBe(429);
    const corps = (await r2.json()) as { erreur: { message: string } };
    expect(corps.erreur.message).toContain('moins d’une heure');
  });
});
