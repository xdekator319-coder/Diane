import {
  cleDoublon,
  consentementSchema,
  controleDoublonsSchema,
  DEFAUT_CONFIG_PORTAIL,
  dossierSchema,
  evaluationSchema,
  jetonsRecherche,
  rendezVousSchema,
} from '@diane/shared';
import { beforeEach, describe, expect, it } from 'vitest';

import type { Env } from '../src/env';
import { app } from '../src/app';
import { jetonId, requeteJson, Simulateur } from './simulateur';

let sim: Simulateur;
let env: Env;
const H = 3600_000;

function activerAutoInscription(quotaMensuel: number | null = null): void {
  sim.poser('config/portail', {
    modules: {
      ...DEFAUT_CONFIG_PORTAIL.modules,
      autoInscription: { actif: true, domaines: [], quotaMensuel },
    },
  });
}

beforeEach(async () => {
  sim = new Simulateur().installer();
  env = await sim.env();
});

// ---------------------------------------------------------------------------
// Inscription
// ---------------------------------------------------------------------------

describe('POST /api/portail/inscription', () => {
  const corps = {
    courriel: 'personne.fictive@exemple.test',
    motDePasse: 'UnMotDePasse2026',
    prenom: 'Camille',
    nom: 'Fictif',
    accepteConditions: true,
  };
  const inscrire = (c: unknown = corps, ip = '203.0.113.7') =>
    app.request('/api/portail/inscription', requeteJson('POST', null, c, { 'cf-connecting-ip': ip }), env);

  it('module désactivé → 403 module_inactif, aucun compte créé', async () => {
    const res = await inscrire();
    expect(res.status).toBe(403);
    expect(((await res.json()) as { erreur: { code: string } }).erreur.code).toBe('module_inactif');
    expect(sim.comptes.size).toBe(0);
  });

  it('crée un compte bénéficiaire (courriel non vérifié, claim, profil) — réponse neutre', async () => {
    activerAutoInscription();
    const res = await inscrire();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    const [compte] = [...sim.comptes.values()];
    expect(compte!.emailVerified).toBe(false);
    expect(JSON.parse(compte!.customAttributes!)).toEqual({ role: 'beneficiaire' });
    expect(sim.lire(`utilisateurs/${compte!.localId}`)).toMatchObject({ role: 'beneficiaire', actif: true });
  });

  it('adresse déjà utilisée → même réponse neutre, rien de modifié', async () => {
    activerAutoInscription();
    sim.utilisateur('existant', { role: 'intervenant', courriel: corps.courriel });
    const avant = JSON.stringify(sim.lire('utilisateurs/existant'));
    const res = await inscrire();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(sim.comptes.size).toBe(1);
    expect(JSON.stringify(sim.lire('utilisateurs/existant'))).toBe(avant);
  });

  it('mot de passe hors politique (12 car., majuscule, minuscule, chiffre) → 400, aucun compte', async () => {
    activerAutoInscription();
    for (const motDePasse of ['motdepasse10', 'Court1a', 'SANSMINUSCULE2026', 'SansChiffreDuTout']) {
      const res = await inscrire({ ...corps, motDePasse });
      expect(res.status).toBe(400);
      expect(((await res.json()) as { erreur: { code: string } }).erreur.code).toBe('requete_invalide');
    }
    expect(sim.comptes.size).toBe(0);
  });

  it('champ piège rempli → réponse neutre, aucun compte', async () => {
    activerAutoInscription();
    const res = await inscrire({ ...corps, piege: 'robot' });
    expect(await res.json()).toEqual({ ok: true });
    expect(sim.comptes.size).toBe(0);
  });

  it('quota mensuel atteint → 429', async () => {
    activerAutoInscription(0);
    const res = await inscrire();
    expect(res.status).toBe(429);
    expect(sim.comptes.size).toBe(0);
  });

  it('limitation par IP, sans stocker l’IP en clair', async () => {
    activerAutoInscription();
    const statuts: number[] = [];
    for (let i = 0; i < 6; i++) {
      statuts.push((await inscrire({ ...corps, courriel: `p${i}@exemple.test` })).status);
    }
    expect(statuts.slice(0, 5)).toEqual([200, 200, 200, 200, 200]);
    expect(statuts[5]).toBe(429);
    const limites = [...sim.docs.keys()].filter((k) => k.startsWith('limites/'));
    expect(limites.length).toBeGreaterThan(0);
    for (const k of limites) {
      expect(k).not.toContain('203.0.113.7');
      expect(JSON.stringify(sim.lire(k))).not.toContain('203.0.113.7');
    }
  });
});

// ---------------------------------------------------------------------------
// Pré-demande
// ---------------------------------------------------------------------------

describe('POST /api/portail/pre-demande', () => {
  const identite = {
    nom: 'Lavoie-Fictif',
    prenom: 'Camille',
    dateNaissance: '1990-04-12',
    langues: ['français'],
    interpretariat: false,
  };
  const coordonnees = {
    telephones: [{ numero: '555-010-0199', type: 'mobile', principal: true }],
    sansDomicileFixe: false,
  };
  const demande = {
    identite,
    coordonnees,
    foyer: { membres: [] },
    besoins: {
      domaines: ['logement'],
      parDomaine: { logement: { niveau: 'eleve', besoins: ['Recherche de logement'] } },
      message: 'Message fictif.',
    },
    consentement: {
      accepte: true,
      versionTexte: '1.0',
      partageEquipe: true,
      partagePartenaires: false,
      signataire: 'Camille Lavoie-Fictif',
    },
  };

  beforeEach(() => {
    activerAutoInscription();
    sim.utilisateur('ben1', { role: 'beneficiaire' });
    sim.utilisateur('acc1', { role: 'accueil' });
    sim.utilisateur('sa1', { role: 'superadmin' });
    sim.poser('dossiers/dExistant', {
      numero: 'D-2025-EXIST',
      statut: 'actif',
      identite,
      coordonnees,
      cleDoublon: cleDoublon(identite),
      recherche: jetonsRecherche({ numero: 'D-2025-EXIST', identite, coordonnees }),
    });
  });

  it('crée le pré-dossier ; le doublon est consigné mais jamais renvoyé', async () => {
    const jeton = await jetonId({ uid: 'ben1', role: 'beneficiaire', courrielVerifie: true });
    const res = await app.request('/api/portail/pre-demande', requeteJson('POST', jeton, demande), env);
    expect(res.status).toBe(201);
    const texte = await res.text();
    const corps = JSON.parse(texte) as Record<string, unknown>;
    expect(Object.keys(corps).sort()).toEqual(['dossierId', 'numero']);
    expect(texte).not.toContain('dExistant');
    expect(texte).not.toContain('D-2025-EXIST');
    expect(texte.toLowerCase()).not.toContain('doublon');

    const id = corps.dossierId as string;
    expect(sim.lire(`dossiers/${id}`)).toMatchObject({
      statut: 'pre_dossier',
      canal: 'portail',
      beneficiaireUid: 'ben1',
      urgenceGlobale: null,
    });
    const controle = sim.lire(`dossiers/${id}/interne/controle`)!;
    const doublons = controle.doublonsPotentiels as { dossierId: string }[];
    expect(doublons[0]!.dossierId).toBe('dExistant');
    expect(sim.lire('utilisateurs/ben1')?.dossierId).toBe(id);
    expect(sim.collection(`dossiers/${id}/evaluations`)).toHaveLength(1);
    expect(sim.lire(sim.collection(`dossiers/${id}/evaluations`)[0]!)).toMatchObject({
      autoEvaluation: true,
    });

    // Documents conformes au contrat (lisibles par la PWA).
    const conforme = (
      schema: { safeParse: (v: unknown) => { success: boolean; error?: unknown } },
      c: string,
    ) => {
      const r = schema.safeParse(sim.lire(c));
      expect(r.success, `${c} : ${JSON.stringify(r.error)}`).toBe(true);
    };
    conforme(dossierSchema, `dossiers/${id}`);
    conforme(evaluationSchema, sim.collection(`dossiers/${id}/evaluations`)[0]!);
    conforme(consentementSchema, sim.collection(`dossiers/${id}/consentements`)[0]!);
    conforme(controleDoublonsSchema, `dossiers/${id}/interne/controle`);

    // N-09 : le résumé de consentement référence la pièce qui le fonde.
    const pieceConsentement = sim.collection(`dossiers/${id}/consentements`)[0]!.split('/').pop();
    expect(sim.lire(`dossiers/${id}`)?.consentement).toMatchObject({
      statut: 'valide',
      pieceId: pieceConsentement,
    });

    const destinataires = sim
      .collection('notifications')
      .map((c) => sim.lire(c)!.destinataireId)
      .sort();
    expect(destinataires).toEqual(['acc1', 'sa1']);

    // Seconde pré-demande refusée.
    const res2 = await app.request('/api/portail/pre-demande', requeteJson('POST', jeton, demande), env);
    expect(res2.status).toBe(409);
  });

  it('S-27 : notifications plafonnées par pré-demande, l’accueil en premier', async () => {
    for (let i = 0; i < 12; i++) sim.utilisateur(`acc-n${i}`, { role: 'accueil' });
    sim.utilisateur('adm1', { role: 'admin' });
    const jeton = await jetonId({ uid: 'ben1', role: 'beneficiaire', courrielVerifie: true });
    const res = await app.request('/api/portail/pre-demande', requeteJson('POST', jeton, demande), env);
    expect(res.status).toBe(201);
    const roles = sim
      .collection('notifications')
      .map((c) => sim.lire(`utilisateurs/${String(sim.lire(c)!.destinataireId)}`)?.role);
    expect(roles).toHaveLength(10);
    expect(roles.every((r) => r === 'accueil')).toBe(true);
  });

  it('S-27 : adresse non vérifiée → 403, rien n’est créé', async () => {
    const jeton = await jetonId({ uid: 'ben1', role: 'beneficiaire', courrielVerifie: false });
    const res = await app.request('/api/portail/pre-demande', requeteJson('POST', jeton, demande), env);
    expect(res.status).toBe(403);
    expect(sim.collection('dossiers')).toHaveLength(1);
    expect(sim.collection('notifications')).toHaveLength(0);
  });

  it('refusée au personnel et si le module est désactivé', async () => {
    const jetonAcc = await jetonId({ uid: 'acc1', role: 'accueil', totp: true });
    expect(
      (await app.request('/api/portail/pre-demande', requeteJson('POST', jetonAcc, demande), env)).status,
    ).toBe(403);
    sim.poser('config/portail', { modules: DEFAUT_CONFIG_PORTAIL.modules });
    const jeton = await jetonId({ uid: 'ben1', role: 'beneficiaire', courrielVerifie: true });
    const res = await app.request('/api/portail/pre-demande', requeteJson('POST', jeton, demande), env);
    expect(res.status).toBe(403);
    expect(sim.lire('utilisateurs/ben1')?.dossierId).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// Réservations
// ---------------------------------------------------------------------------

describe('réservations en ligne', () => {
  beforeEach(() => {
    sim.poser('config/portail', { modules: DEFAUT_CONFIG_PORTAIL.modules });
    for (const b of ['ben1', 'ben2']) {
      sim.utilisateur(b, { role: 'beneficiaire', dossierId: `d-${b}` });
      sim.poser(`dossiers/d-${b}`, {
        numero: `D-${b}`,
        statut: 'actif',
        beneficiaireUid: b,
        identite: { nom: 'Fictif', prenom: b },
      });
    }
    const creneau = (h: number) => ({
      statut: 'libre',
      categorie: 'accueil',
      intervenantId: 'int1',
      debut: new Date(Date.now() + h * H),
      fin: new Date(Date.now() + (h + 1) * H),
    });
    sim.poser('creneaux/c1', creneau(72));
    sim.poser('creneaux/c2', creneau(96));
    sim.poser('creneaux/proche', creneau(1)); // < DELAI_RESERVATION_HEURES
  });

  const reserver = async (uid: string, creneauId: string) =>
    app.request(
      '/api/portail/reservations',
      requeteJson('POST', await jetonId({ uid, role: 'beneficiaire' }), { creneauId }),
      env,
    );

  it('réservation concurrente du même créneau : un seul succès', async () => {
    const [a, b] = await Promise.all([reserver('ben1', 'c1'), reserver('ben2', 'c1')]);
    const statuts = [a.status, b.status].sort();
    expect(statuts).toEqual([201, 409]);
    const perdant = a.status === 409 ? a : b;
    expect(((await perdant.json()) as { erreur: { code: string } }).erreur.code).toBe('creneau_indisponible');
    expect(sim.collection('rendezVous')).toHaveLength(1);
    const creneau = sim.lire('creneaux/c1')!;
    expect(creneau.statut).toBe('reserve');
    expect(rendezVousSchema.safeParse(sim.lire(`rendezVous/${String(creneau.rendezVousId)}`)).success).toBe(
      true,
    );
    expect(sim.lire(`rendezVous/${String(creneau.rendezVousId)}`)).toMatchObject({
      statut: 'planifie',
      reserveEnLigne: true,
    });
  });

  it('un seul rendez-vous futur réservé en ligne par catégorie', async () => {
    expect((await reserver('ben1', 'c1')).status).toBe(201);
    const r = await reserver('ben1', 'c2');
    expect(r.status).toBe(409);
    expect(sim.lire('creneaux/c2')?.statut).toBe('libre');
  });

  it('config/portail absente (non amorcée) → modules inactifs, comme dans les règles', async () => {
    sim.docs.delete('config/portail');
    expect((await reserver('ben1', 'c1')).status).toBe(403);
  });

  it('module priseRdv désactivé → 403', async () => {
    sim.poser('config/portail', {
      modules: { ...DEFAUT_CONFIG_PORTAIL.modules, priseRdv: { actif: false } },
    });
    expect((await reserver('ben1', 'c1')).status).toBe(403);
  });

  it('annulation : par le titulaire seulement, et pas moins de 24 h avant', async () => {
    const r = (await (await reserver('ben1', 'c1')).json()) as { rendezVousId: string };
    const annuler = async (uid: string, id: string) =>
      app.request(
        `/api/portail/reservations/${id}`,
        requeteJson('DELETE', await jetonId({ uid, role: 'beneficiaire' })),
        env,
      );
    expect((await annuler('ben2', r.rendezVousId)).status).toBe(404);
    expect((await annuler('ben1', r.rendezVousId)).status).toBe(200);
    expect(sim.lire(`rendezVous/${r.rendezVousId}`)?.statut).toBe('annule');
    expect(sim.lire('creneaux/c1')).toMatchObject({ statut: 'libre' });
    expect(sim.lire('creneaux/c1')?.rendezVousId).toBeUndefined();

    sim.poser('rendezVous/bientot', {
      statut: 'planifie',
      beneficiaireUid: 'ben1',
      debut: new Date(Date.now() + 5 * H),
      fin: new Date(Date.now() + 6 * H),
    });
    expect((await annuler('ben1', 'bientot')).status).toBe(409);
  });

  it('N-03 : réservation refusée pour un dossier en attente, refusé, clos ou archivé', async () => {
    for (const statut of ['en_attente', 'refuse', 'clos', 'archive']) {
      sim.poser('dossiers/d-ben1', { ...sim.lire('dossiers/d-ben1')!, statut });
      const r = await reserver('ben1', 'c1');
      expect(r.status, statut).toBe(403);
      expect(sim.lire('creneaux/c1')?.statut).toBe('libre');
    }
    expect(sim.collection('rendezVous')).toHaveLength(0);
  });

  it('N-03 : pré-dossier → réservation permise seulement si l’adresse du compte est vérifiée', async () => {
    sim.poser('dossiers/d-ben1', { ...sim.lire('dossiers/d-ben1')!, statut: 'pre_dossier' });
    const avec = async (courrielVerifie: boolean) =>
      app.request(
        '/api/portail/reservations',
        requeteJson('POST', await jetonId({ uid: 'ben1', role: 'beneficiaire', courrielVerifie }), {
          creneauId: 'c1',
        }),
        env,
      );
    // T-02 : adresse non vérifiée avec un dossier lié → refus dès l'authentification, compte neutralisé.
    expect((await avec(false)).status).toBe(401);
    expect(sim.lire('creneaux/c1')?.statut).toBe('libre');
    expect(sim.lire('utilisateurs/ben1')?.actif).toBe(false);
    sim.poser('utilisateurs/ben1', { ...sim.lire('utilisateurs/ben1')!, actif: true });
    expect((await avec(true)).status).toBe(201);
    expect(sim.lire('creneaux/c1')?.statut).toBe('reserve');
  });

  it('créneau trop proche → 409 creneau_indisponible', async () => {
    expect((await reserver('ben1', 'proche')).status).toBe(409);
  });
});
