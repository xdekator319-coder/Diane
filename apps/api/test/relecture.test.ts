/**
 * Relecture des correctifs du contre-audit (docs/audits/RELECTURE-CONTRE-AUDIT.md) :
 * R-01 / R-08 (retrait de l'accès au portail), R-02 / R-03 (adresse du jeton comparée au profil),
 * R-06 (fiches de pièces d'un pré-dossier créées par l'API, plafond total).
 * Toutes les données sont fictives.
 */
import {
  cleR2Fichier,
  DEFAUT_CONFIG_PORTAIL,
  ENTETE_PIECE_CATEGORIE,
  ENTETE_PIECE_NOM,
  PLAFOND_PIECES_PRE_DOSSIER,
} from '@diane/shared';
import { beforeEach, describe, expect, it } from 'vitest';

import type { Env } from '../src/env';
import { app } from '../src/app';
import { cheminCompteurDepots } from '../src/routes/fichiers';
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
// R-02 / R-03 : adresse du jeton = adresse du profil (bénéficiaire)
// ---------------------------------------------------------------------------

describe('R-02 : adresse du jeton comparée à celle du profil bénéficiaire', () => {
  const moi = async (o: Parameters<typeof jetonId>[0]) =>
    app.request('/api/moi', { headers: { authorization: `Bearer ${await jetonId(o)}` } }, env);

  beforeEach(() => {
    sim.utilisateur('ben1', { role: 'beneficiaire', courriel: 'personne.fictive@exemple.test' });
    sim.utilisateur('int1', { role: 'intervenant', courriel: 'int1@exemple.test' });
  });

  it('adresse identique (sans casse ni espaces) → accepté', async () => {
    expect((await moi({ uid: 'ben1', courriel: 'Personne.Fictive@EXEMPLE.test' })).status).toBe(200);
  });

  it('adresse changée côté Firebase (profil inchangé) → 401 jeton_invalide', async () => {
    const r = await moi({ uid: 'ben1', courriel: 'tiers@exemple.test' });
    expect(r.status).toBe(401);
    expect((await erreur(r)).code).toBe('jeton_invalide');
  });

  it('jeton sans adresse → 401', async () => {
    expect((await moi({ uid: 'ben1', courriel: '' })).status).toBe(401);
  });

  it('profil sans adresse → 401', async () => {
    sim.poser('utilisateurs/ben1', { ...sim.lire('utilisateurs/ben1')!, courriel: '' });
    expect((await moi({ uid: 'ben1', courriel: 'personne.fictive@exemple.test' })).status).toBe(401);
  });

  it('personnel : non concerné', async () => {
    const r = await moi({ uid: 'int1', role: 'intervenant', totp: true, courriel: 'autre@exemple.test' });
    expect(r.status).toBe(200);
  });

  it('inscription : courriel du profil enregistré sous forme normalisée', async () => {
    sim.poser('config/portail', {
      modules: {
        ...DEFAUT_CONFIG_PORTAIL.modules,
        autoInscription: { actif: true, domaines: [], quotaMensuel: null },
      },
    });
    const r = await app.request(
      '/api/portail/inscription',
      requeteJson(
        'POST',
        null,
        {
          courriel: '  Nouvelle.Personne@EXEMPLE.test ',
          motDePasse: 'UnMotDePasse2026',
          prenom: 'Camille',
          nom: 'Fictif',
          accepteConditions: true,
        },
        { 'cf-connecting-ip': '203.0.113.9' },
      ),
      env,
    );
    expect(r.status).toBe(200);
    const profils = sim.collection('utilisateurs').map((c) => sim.lire(c)!);
    expect(profils.some((p) => p.courriel === 'nouvelle.personne@exemple.test')).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// R-01 / R-08 : POST /api/portail/acces/retrait
// ---------------------------------------------------------------------------

describe('R-01 / R-08 : retrait de l’accès au portail', () => {
  beforeEach(() => {
    sim.utilisateur('acc1', { role: 'accueil' });
    sim.utilisateur('int1', { role: 'intervenant' });
    sim.utilisateur('int2', { role: 'intervenant' });
    sim.utilisateur('ben1', { role: 'beneficiaire', dossierId: 'pre1', origine: 'auto_inscription' });
    sim.poser('dossiers/pre1', {
      numero: 'D-2026-PRE',
      statut: 'pre_dossier',
      canal: 'portail',
      beneficiaireUid: 'ben1',
      equipeIds: [],
      referentId: 'int1',
      coordonnees: { courriel: 'ben1@exemple.test' },
    });
    // Réservation en ligne du compte, et rendez-vous posé par l'équipe.
    sim.poser('rendezVous/r1', {
      dossierId: 'pre1',
      statut: 'planifie',
      beneficiaireUid: 'ben1',
      visiblePortail: true,
      reserveEnLigne: true,
      creneauId: 'c1',
      intervenantIds: ['int2'],
    });
    sim.poser('creneaux/c1', { statut: 'reserve', rendezVousId: 'r1', intervenantId: 'int2' });
    sim.poser('rendezVous/r2', {
      dossierId: 'pre1',
      statut: 'planifie',
      beneficiaireUid: 'ben1',
      visiblePortail: true,
    });
    // Pièce déposée par le compte, et pièce demandée par l'équipe.
    sim.poser('dossiers/pre1/documents/p1', {
      nom: 'Pièce en ligne',
      origine: 'portail',
      statut: 'depose',
      deposePar: 'ben1',
      visiblePortail: true,
    });
    sim.poser('dossiers/pre1/documents/p2', {
      nom: 'Pièce demandée',
      origine: 'equipe',
      statut: 'demande',
      visiblePortail: true,
    });
  });

  const retirer = async (uid: string, role: string, dossierId = 'pre1') =>
    app.request(
      '/api/portail/acces/retrait',
      requeteJson('POST', await jetonId({ uid, role, totp: true }), { dossierId }),
      env,
    );

  it('pré-dossier, par l’accueil : compte et profil supprimés, dossier détaché, réservation annulée', async () => {
    const r = await retirer('acc1', 'accueil');
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({
      ok: true,
      retire: true,
      rendezVousAnnules: 1,
      piecesMasquees: 1,
      consentementNeutralise: false,
    });
    // R-04 : la pièce déposée par le compte retiré est masquée au portail, pas celle de l'équipe.
    expect(sim.lire('dossiers/pre1/documents/p1')).toMatchObject({
      visiblePortail: false,
      deposePar: 'ben1',
    });
    expect(sim.lire('dossiers/pre1/documents/p2')).toMatchObject({ visiblePortail: true });
    expect(sim.comptes.has('ben1')).toBe(false);
    expect(sim.lire('utilisateurs/ben1')).toBeNull();
    expect(sim.lire('dossiers/pre1')).toMatchObject({ statut: 'pre_dossier', beneficiaireUid: null });
    expect(sim.lire('rendezVous/r1')).toMatchObject({
      statut: 'annule',
      beneficiaireUid: null,
      visiblePortail: false,
    });
    expect(sim.lire('creneaux/c1')).toMatchObject({ statut: 'libre' });
    // Rendez-vous de l'équipe : conservé, détaché du compte.
    expect(sim.lire('rendezVous/r2')).toMatchObject({
      statut: 'planifie',
      beneficiaireUid: null,
      visiblePortail: true,
    });
    const audit = sim.collection('audit').map((c) => sim.lire(c)!);
    expect(
      audit.some((e) => e.action === 'suppression' && String(e.details).includes('Accès au portail retiré')),
    ).toBe(true);
    const notes = sim.collection('notifications').map((c) => sim.lire(c)!);
    expect(notes.some((n) => n.destinataireId === 'int1' && String(n.titre).includes('retiré'))).toBe(true);
    expect(notes.some((n) => n.destinataireId === 'int2' && n.lien === '/agenda/')).toBe(true);
  });

  it('idempotente : dossier sans compte → 200 { retire: false }, rien d’écrit', async () => {
    expect((await retirer('acc1', 'accueil')).status).toBe(200);
    const audits = sim.collection('audit').length;
    const r = await retirer('acc1', 'accueil');
    expect(await r.json()).toEqual({
      ok: true,
      retire: false,
      rendezVousAnnules: 0,
      piecesMasquees: 0,
      consentementNeutralise: false,
    });
    expect(sim.collection('audit')).toHaveLength(audits);
  });

  it('refusée sans droit : intervenant hors équipe, bénéficiaire', async () => {
    expect((await retirer('int2', 'intervenant')).status).toBe(403);
    expect((await retirer('ben1', 'beneficiaire')).status).toBe(403);
    expect(sim.comptes.has('ben1')).toBe(true);
    expect(sim.lire('dossiers/pre1')?.beneficiaireUid).toBe('ben1');
  });

  it('dossier actif : réservation en ligne détachée (non annulée), puis « Accès au portail » ouvre un compte neuf', async () => {
    sim.poser('dossiers/pre1', { ...sim.lire('dossiers/pre1')!, statut: 'actif', equipeIds: ['int1'] });
    const r = await retirer('int1', 'intervenant');
    expect(await r.json()).toEqual({
      ok: true,
      retire: true,
      rendezVousAnnules: 0,
      piecesMasquees: 0,
      consentementNeutralise: false,
    });
    expect(sim.lire('rendezVous/r1')).toMatchObject({ statut: 'planifie', beneficiaireUid: null });
    // T-01 : dossier venu du portail → l'adresse est d'abord confirmée avec la personne.
    const confirmation = await app.request(
      '/api/portail/acces/adresse',
      requeteJson('POST', await jetonId({ uid: 'int1', role: 'intervenant', totp: true }), {
        dossierId: 'pre1',
        courriel: 'ben1@exemple.test',
        moyen: 'en_personne',
      }),
      env,
    );
    expect(confirmation.status).toBe(200);
    const acces = await app.request(
      '/api/portail/acces',
      requeteJson('POST', await jetonId({ uid: 'int1', role: 'intervenant', totp: true }), {
        dossierId: 'pre1',
        courriel: 'ben1@exemple.test',
      }),
      env,
    );
    expect(acces.status).toBe(201);
    const { uid } = (await acces.json()) as { uid: string };
    expect(uid).not.toBe('ben1');
    // Le rendez-vous de l'équipe suit le compte neuf ; la réservation en ligne de l'ancien compte, non.
    expect(sim.lire('rendezVous/r2')?.beneficiaireUid).toBe(uid);
    expect(sim.lire('rendezVous/r1')?.beneficiaireUid).toBeNull();
  });

  it('compte lié à un autre dossier ouvert → détaché seulement, compte conservé', async () => {
    sim.poser('dossiers/autre', { numero: 'D-2026-0003', statut: 'actif', beneficiaireUid: 'ben1' });
    sim.poser('utilisateurs/ben1', { ...sim.lire('utilisateurs/ben1')!, dossierId: 'autre' });
    expect((await retirer('acc1', 'accueil')).status).toBe(200);
    expect(sim.comptes.has('ben1')).toBe(true);
    expect(sim.lire('utilisateurs/ben1')).toMatchObject({ dossierId: 'autre' });
    expect(sim.lire('dossiers/pre1')?.beneficiaireUid).toBeNull();
  });

  it('compte du personnel → détaché seulement, jamais supprimé', async () => {
    sim.poser('dossiers/pre1', { ...sim.lire('dossiers/pre1')!, beneficiaireUid: 'int2' });
    expect((await retirer('acc1', 'accueil')).status).toBe(200);
    expect(sim.comptes.has('int2')).toBe(true);
    expect(sim.lire('utilisateurs/int2')).not.toBeNull();
    expect(sim.lire('dossiers/pre1')?.beneficiaireUid).toBeNull();
  });

  it('échec de la suppression du compte d’authentification → 200, profil supprimé (le compte n’ouvre plus rien)', async () => {
    sim.suppressionEnEchec = true;
    expect((await retirer('acc1', 'accueil')).status).toBe(200);
    expect(sim.lire('utilisateurs/ben1')).toBeNull();
    expect(sim.lire('dossiers/pre1')?.beneficiaireUid).toBeNull();
    const r = await app.request(
      '/api/moi',
      { headers: { authorization: `Bearer ${await jetonId({ uid: 'ben1' })}` } },
      env,
    );
    expect(r.status).toBe(403);
  });
});

// ---------------------------------------------------------------------------
// R-06 : fiche de pièce créée par l'API sur un pré-dossier
// ---------------------------------------------------------------------------

describe('R-06 : nouvelle pièce sur un pré-dossier (PUT /api/fichiers)', () => {
  const PDF = new TextEncoder().encode('%PDF-1.7\n% document fictif\n%%EOF\n');

  beforeEach(() => {
    sim.utilisateur('ben1', { role: 'beneficiaire', dossierId: 'pre1' });
    sim.utilisateur('ben2', { role: 'beneficiaire', dossierId: 'pre2' });
    sim.poser('config/portail', { modules: DEFAUT_CONFIG_PORTAIL.modules });
    sim.poser('dossiers/pre1', {
      numero: 'D-2026-PRE',
      statut: 'pre_dossier',
      canal: 'portail',
      beneficiaireUid: 'ben1',
      equipeIds: [],
    });
    // Règles simulées : la personne lit les fiches de son dossier (fiche absente → 404).
    sim.regleLecture = (uid, chemin) => uid === 'ben1' && chemin.startsWith('dossiers/pre1/');
  });

  const deposer = async (
    o: { uid?: string; doc?: string; nom?: string | null; categorie?: string | null } = {},
  ) =>
    app.request(
      `/api/fichiers/pre1/${o.doc ?? 'nouv1'}`,
      {
        method: 'PUT',
        headers: {
          authorization: `Bearer ${await jetonId({ uid: o.uid ?? 'ben1' })}`,
          'content-type': 'application/pdf',
          'x-nom-fichier': encodeURIComponent('Avis été 2026.pdf'),
          ...(o.nom === null
            ? {}
            : { [ENTETE_PIECE_NOM]: encodeURIComponent(o.nom ?? 'Avis d’imposition 2026') }),
          ...(o.categorie === null ? {} : { [ENTETE_PIECE_CATEGORIE]: o.categorie ?? 'ressources' }),
        },
        body: PDF,
      },
      env,
    );

  it('fiche créée par l’API, conforme, dans le commit du fichier ; compteur et audit', async () => {
    const r = await deposer();
    expect(r.status).toBe(200);
    const fiche = sim.lire('dossiers/pre1/documents/nouv1')!;
    expect(fiche).toMatchObject({
      nom: 'Avis d’imposition 2026',
      categorie: 'ressources',
      sensibilite: 'sensible',
      statut: 'depose',
      origine: 'portail',
      visiblePortail: true,
      deposePar: 'ben1',
      creePar: 'ben1',
      modifiePar: 'ben1',
      fichier: { mime: 'application/pdf', taille: PDF.byteLength },
    });
    expect(fiche.creeLe).toBeDefined();
    expect(fiche.modifieLe).toBeDefined();
    expect(Object.keys(fiche).sort()).toEqual(
      [
        'categorie',
        'creeLe',
        'creePar',
        'deposePar',
        'fichier',
        'modifieLe',
        'modifiePar',
        'nom',
        'origine',
        'sensibilite',
        'statut',
        'visiblePortail',
      ].sort(),
    );
    expect(sim.r2.objets.has(cleR2Fichier('pre1', 'nouv1'))).toBe(true);
    const jour = Math.floor(Date.now() / 86_400_000);
    expect(sim.lire(cheminCompteurDepots('pre1', jour))).toMatchObject({ fichiers: 1 });
    const audit = sim.collection('audit').map((c) => sim.lire(c)!);
    expect(audit.some((e) => e.action === 'creation' && (e.cible as { id: string }).id === 'nouv1')).toBe(
      true,
    );
  });

  it('catégorie « identite » → sensibilité administrative', async () => {
    expect((await deposer({ categorie: 'identite' })).status).toBe(200);
    expect(sim.lire('dossiers/pre1/documents/nouv1')?.sensibilite).toBe('administratif');
  });

  it('en-têtes absents ou invalides → 400, rien de créé', async () => {
    expect((await deposer({ nom: null })).status).toBe(400);
    expect((await deposer({ categorie: null })).status).toBe(400);
    expect((await deposer({ categorie: 'inconnue' })).status).toBe(400);
    expect((await deposer({ nom: '   ' })).status).toBe(400);
    expect((await deposer({ nom: 'x'.repeat(201) })).status).toBe(400);
    expect(sim.collection('dossiers/pre1/documents')).toHaveLength(0);
    expect(sim.r2.objets.size).toBe(0);
  });

  it(`plafond total de ${PLAFOND_PIECES_PRE_DOSSIER} pièces déposées en ligne → 429 ; pièces de l’équipe non comptées`, async () => {
    for (let i = 0; i < PLAFOND_PIECES_PRE_DOSSIER - 1; i++) {
      sim.poser(`dossiers/pre1/documents/p${i}`, { nom: `P${i}`, origine: 'portail', statut: 'depose' });
    }
    sim.poser('dossiers/pre1/documents/eq1', { nom: 'Équipe', origine: 'equipe', statut: 'demande' });
    expect((await deposer({ doc: 'nouv1' })).status).toBe(200);
    const r = await deposer({ doc: 'nouv2' });
    expect(r.status).toBe(429);
    expect((await erreur(r)).code).toBe('quota_depasse');
    expect(sim.lire('dossiers/pre1/documents/nouv2')).toBeNull();
  });

  it('pas titulaire, dossier non pré-dossier ou module inactif → 404', async () => {
    expect((await deposer({ uid: 'ben2' })).status).toBe(404);
    sim.poser('config/portail', {
      modules: { ...DEFAUT_CONFIG_PORTAIL.modules, depotPieces: { actif: false } },
    });
    expect((await deposer()).status).toBe(404);
    sim.poser('config/portail', { modules: DEFAUT_CONFIG_PORTAIL.modules });
    sim.poser('dossiers/pre1', { ...sim.lire('dossiers/pre1')!, statut: 'actif' });
    expect((await deposer()).status).toBe(404);
    expect(sim.collection('dossiers/pre1/documents')).toHaveLength(0);
  });

  it('échec R2 → fiche créée retirée', async () => {
    sim.r2.put = () => Promise.reject(new Error('R2 indisponible'));
    const r = await deposer();
    expect(r.status).toBeGreaterThanOrEqual(500);
    expect(sim.lire('dossiers/pre1/documents/nouv1')).toBeNull();
  });
});
