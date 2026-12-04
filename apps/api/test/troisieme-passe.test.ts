/**
 * Relecture des correctifs, 3ᵉ passe (docs/audits/RELECTURE-3E-PASSE.md) : scénarios T-01 à T-06.
 * Toutes les données sont fictives (adresses en `@exemple.test`).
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
import { descriptionAvecMention, MENTION_PIECE_COMPTE_RETIRE } from '../src/lib/comptes-portail';
import { Identite } from '../src/lib/identite';
import { tacheHoraire } from '../src/planifie/horaire';
import {
  DELAI_PURGE_PRE_DOSSIER_REFUSE_JOURS,
  tacheEntretien,
  tacheQuotidienne,
} from '../src/planifie/quotidien';
import { cheminCompteurPiecesPortail } from '../src/routes/fichiers';
import { MAX_RENDEZ_VOUS_A_VENIR, PLAFOND_RESERVATIONS_PRE_DOSSIER } from '../src/routes/portail';
import { JETON_SERVEUR, jetonId, PROJET, requeteJson, Simulateur } from './simulateur';

const H = 3600_000;
const J = 24 * H;
let sim: Simulateur;
let env: Env;

beforeEach(async () => {
  sim = new Simulateur().installer();
  env = await sim.env();
});

const erreur = async (r: Response): Promise<{ code: string; message: string }> =>
  ((await r.json()) as { erreur: { code: string; message: string } }).erreur;

const audits = () => sim.collection('audit').map((c) => sim.lire(c)!);
const notifications = () => sim.collection('notifications').map((c) => sim.lire(c)!);

// ---------------------------------------------------------------------------
// T-01 : adresse à confirmer avant « Accès au portail »
// ---------------------------------------------------------------------------

describe('T-01 : adresse d’un dossier venu du portail confirmée avant l’ouverture du portail', () => {
  const ADRESSE = 'personne.fictive@exemple.test';

  beforeEach(() => {
    sim.utilisateur('int1', { role: 'intervenant' });
    sim.utilisateur('int2', { role: 'intervenant' });
    sim.poser('dossiers/d1', {
      numero: 'D-2026-0001',
      statut: 'actif',
      canal: 'portail',
      beneficiaireUid: null,
      referentId: 'int2',
      equipeIds: ['int1', 'int2'],
      identite: { nom: 'Fictif', prenom: 'Camille' },
      coordonnees: { courriel: ADRESSE },
    });
    sim.poser('dossiers/d1/interne/controle', {
      doublonsPotentiels: [{ dossierId: 'dx', numero: 'D-X', score: 80, motifs: ['nom'] }],
      verifieLe: new Date(),
    });
  });

  const appel = async (route: string, corps: Record<string, unknown>, uid = 'int1') =>
    app.request(
      `/api/portail/${route}`,
      requeteJson('POST', await jetonId({ uid, role: 'intervenant', totp: true }), corps),
      env,
    );
  const ouvrir = () => appel('acces', { dossierId: 'd1', courriel: ADRESSE });
  const confirmer = (o: Record<string, unknown> = {}) =>
    appel('acces/adresse', { dossierId: 'd1', courriel: ADRESSE, moyen: 'telephone_connu', ...o });

  it('409 tant que l’adresse n’est pas confirmée, puis 201 après confirmation', async () => {
    const r = await ouvrir();
    expect(r.status).toBe(409);
    expect((await erreur(r)).message).toContain('saisie en ligne par l’auteur de la pré-demande');
    expect([...sim.comptes.values()].some((c) => c.email === ADRESSE)).toBe(false);
    expect(sim.lire('dossiers/d1')?.beneficiaireUid).toBeNull();

    const c = await confirmer();
    expect(c.status).toBe(200);
    expect(await c.json()).toEqual({ ok: true });
    const controle = sim.lire('dossiers/d1/interne/controle')!;
    // Les doublons consignés sont conservés.
    expect(controle.doublonsPotentiels).toHaveLength(1);
    expect(controle.adressePortail).toMatchObject({
      courriel: ADRESSE,
      confirmePar: 'int1',
      moyen: 'telephone_connu',
    });
    expect((controle.adressePortail as { confirmeLe: unknown }).confirmeLe).toBeDefined();
    // Journal sans l'adresse ; référent prévenu.
    const entree = audits().find((e) =>
      String(e.details).startsWith('Adresse courriel de la fiche confirmée'),
    );
    expect(entree).toMatchObject({ action: 'modification', cible: { type: 'dossier', id: 'd1' } });
    expect(String(entree!.details)).toContain('Par téléphone');
    expect(JSON.stringify(audits())).not.toContain(ADRESSE);
    expect(notifications().some((n) => n.destinataireId === 'int2' && n.dossierId === 'd1')).toBe(true);

    const r2 = await ouvrir();
    expect(r2.status).toBe(201);
    const { uid } = (await r2.json()) as { uid: string };
    expect(sim.lire('dossiers/d1')?.beneficiaireUid).toBe(uid);
  });

  it('confirmation d’une autre adresse que celle de la fiche → 422, rien d’écrit', async () => {
    const r = await confirmer({ courriel: 'tiers@exemple.test' });
    expect(r.status).toBe(422);
    expect((await erreur(r)).code).toBe('donnees_incoherentes');
    expect(sim.lire('dossiers/d1/interne/controle')?.adressePortail).toBeUndefined();
    expect(audits()).toHaveLength(0);
  });

  it('la confirmation vaut pour une adresse : fiche modifiée ensuite → de nouveau 409', async () => {
    expect((await confirmer()).status).toBe(200);
    sim.poser('dossiers/d1', {
      ...sim.lire('dossiers/d1')!,
      coordonnees: { courriel: 'nouvelle.adresse@exemple.test' },
    });
    const r = await appel('acces', { dossierId: 'd1', courriel: 'nouvelle.adresse@exemple.test' });
    expect(r.status).toBe(409);
  });

  it('branche « déjà lié » (renvoi d’invitation) : 409 elle aussi sans confirmation', async () => {
    sim.utilisateur('ben1', { role: 'beneficiaire', courriel: ADRESSE, dossierId: 'd1' });
    sim.poser('dossiers/d1', { ...sim.lire('dossiers/d1')!, beneficiaireUid: 'ben1' });
    expect((await ouvrir()).status).toBe(409);
    expect(sim.liensEnvoyes).toHaveLength(0);
  });

  it('contrôle absent : créé avec `doublonsPotentiels: []` ; « autre » exige une précision', async () => {
    sim.docs.delete('dossiers/d1/interne/controle');
    expect((await confirmer({ moyen: 'autre' })).status).toBe(400);
    expect((await confirmer({ moyen: 'autre', precision: 'Courrier recommandé' })).status).toBe(200);
    expect(sim.lire('dossiers/d1/interne/controle')).toMatchObject({
      doublonsPotentiels: [],
      adressePortail: { courriel: ADRESSE, moyen: 'autre' },
    });
    expect(audits().some((e) => String(e.details).includes('Autre moyen : Courrier recommandé'))).toBe(true);
  });

  it('droits et statut : mêmes droits que « Accès au portail », pré-dossier 409, bénéficiaire 403', async () => {
    sim.utilisateur('int3', { role: 'intervenant' });
    const hors = await appel(
      'acces/adresse',
      { dossierId: 'd1', courriel: ADRESSE, moyen: 'en_personne' },
      'int3',
    );
    expect(hors.status).toBe((await appel('acces', { dossierId: 'd1', courriel: ADRESSE }, 'int3')).status);
    expect([403, 404]).toContain(hors.status);
    expect(sim.lire('dossiers/d1/interne/controle')?.adressePortail).toBeUndefined();
    sim.poser('dossiers/d1', { ...sim.lire('dossiers/d1')!, statut: 'pre_dossier' });
    expect((await confirmer()).status).toBe(409);
    sim.utilisateur('ben9', { role: 'beneficiaire' });
    const r = await app.request(
      '/api/portail/acces/adresse',
      requeteJson('POST', await jetonId({ uid: 'ben9' }), {
        dossierId: 'd1',
        courriel: ADRESSE,
        moyen: 'en_personne',
      }),
      env,
    );
    expect(r.status).toBe(403);
  });

  it('dossier d’un autre canal : 200 sans rien écrire, et l’accès s’ouvre sans confirmation', async () => {
    sim.poser('dossiers/d1', { ...sim.lire('dossiers/d1')!, canal: 'accueil' });
    expect((await confirmer()).status).toBe(200);
    expect(sim.lire('dossiers/d1/interne/controle')?.adressePortail).toBeUndefined();
    expect(audits()).toHaveLength(0);
    expect((await ouvrir()).status).toBe(201);
  });
});

// ---------------------------------------------------------------------------
// T-03 : contenus du tiers neutralisés ; rappels suspendus
// ---------------------------------------------------------------------------

describe('T-03 : retrait d’un pré-dossier — consentement et pièces neutralisés', () => {
  beforeEach(() => {
    sim.utilisateur('acc1', { role: 'accueil' });
    sim.utilisateur('ben1', { role: 'beneficiaire', dossierId: 'pre1', origine: 'auto_inscription' });
    sim.poser('dossiers/pre1', {
      numero: 'D-2026-PRE',
      statut: 'pre_dossier',
      canal: 'portail',
      beneficiaireUid: 'ben1',
      equipeIds: [],
      referentId: null,
      consentement: { statut: 'valide', partageEquipe: true, partagePartenaires: true, pieceId: 'cons1' },
    });
    sim.poser('dossiers/pre1/consentements/cons1', { mode: 'signature_electronique' });
    sim.poser('dossiers/pre1/documents/p1', {
      nom: 'Pièce en ligne',
      origine: 'portail',
      statut: 'depose',
      deposePar: 'ben1',
      visiblePortail: true,
      description: 'Avis fourni par la personne',
    });
  });

  const retirer = async () =>
    app.request(
      '/api/portail/acces/retrait',
      requeteJson('POST', await jetonId({ uid: 'acc1', role: 'accueil', totp: true }), { dossierId: 'pre1' }),
      env,
    );

  it('consentement valide → absent sans partage ; pièce de consentement conservée ; mention apposée', async () => {
    const r = await retirer();
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ retire: true, piecesMasquees: 1, consentementNeutralise: true });
    expect(sim.lire('dossiers/pre1')?.consentement).toEqual({
      statut: 'absent',
      partageEquipe: false,
      partagePartenaires: false,
    });
    expect(sim.lire('dossiers/pre1/consentements/cons1')).not.toBeNull();
    const p1 = sim.lire('dossiers/pre1/documents/p1')!;
    expect(p1.visiblePortail).toBe(false);
    expect(String(p1.description)).toBe(`${MENTION_PIECE_COMPTE_RETIRE}\n\nAvis fourni par la personne`);
    expect(audits().some((e) => String(e.details).includes('consentement saisi en ligne neutralisé'))).toBe(
      true,
    );
  });

  it('consentement déjà absent : non signalé ; mention jamais dupliquée', async () => {
    sim.poser('dossiers/pre1', {
      ...sim.lire('dossiers/pre1')!,
      consentement: { statut: 'absent', partageEquipe: false, partagePartenaires: false },
    });
    const r = await retirer();
    expect(await r.json()).toMatchObject({ consentementNeutralise: false });
    const une = descriptionAvecMention(MENTION_PIECE_COMPTE_RETIRE, 'x');
    expect(descriptionAvecMention(MENTION_PIECE_COMPTE_RETIRE, une)).toBe(une);
  });

  it('T-04 / T-05 : pièces et rendez-vous lus jusqu’au bout (au-delà des anciennes limites)', async () => {
    for (let i = 0; i < 620; i++) {
      sim.poser(`dossiers/pre1/documents/q${String(i).padStart(4, '0')}`, {
        nom: `Q${i}`,
        origine: 'portail',
        statut: 'depose',
        deposePar: 'ben1',
        visiblePortail: true,
      });
    }
    for (let i = 0; i < 250; i++) {
      sim.poser(`rendezVous/a${String(i).padStart(4, '0')}`, {
        dossierId: 'pre1',
        statut: 'annule',
        beneficiaireUid: 'ben1',
        reserveEnLigne: true,
      });
    }
    // Réservation active, dernière dans l'ordre des identifiants.
    sim.poser('rendezVous/zz-actif', {
      dossierId: 'pre1',
      statut: 'planifie',
      beneficiaireUid: 'ben1',
      reserveEnLigne: true,
      visiblePortail: true,
    });
    const r = await retirer();
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ piecesMasquees: 621, rendezVousAnnules: 1 });
    expect(
      sim.collection('dossiers/pre1/documents').every((c) => sim.lire(c)!.visiblePortail === false),
    ).toBe(true);
    expect(sim.lire('rendezVous/zz-actif')).toMatchObject({ statut: 'annule', beneficiaireUid: null });
  });
});

describe('T-03 : rappels par courriel suspendus tant que l’adresse n’est pas confirmée', () => {
  beforeEach(async () => {
    env = await sim.env({
      RESEND_API_KEY: 'cle-resend-fictive',
      COURRIEL_EXPEDITEUR: 'Diane <ne-pas-repondre@exemple.test>',
    });
    sim.poser('config/organisme', { nom: 'Organisme fictif', fuseauHoraire: 'America/Toronto' });
    for (const [id, canal] of [
      ['dp', 'portail'],
      ['da', 'accueil'],
    ] as const) {
      sim.poser(`dossiers/${id}`, {
        numero: `D-${id}`,
        statut: 'actif',
        canal,
        coordonnees: { courriel: `${id}@exemple.test`, preferenceContact: 'courriel' },
        consentement: { statut: 'valide', partageEquipe: true, partagePartenaires: false },
      });
      sim.poser(`rendezVous/r-${id}`, {
        statut: 'planifie',
        debut: new Date(Date.now() + 20 * H),
        fin: new Date(Date.now() + 21 * H),
        dossierId: id,
      });
    }
  });

  it('dossier du portail non confirmé : aucun courriel ; autre canal : courriel ; confirmé : courriel', async () => {
    await tacheHoraire(env);
    const a = sim.courriels.map((x) => JSON.stringify(x.to));
    expect(a.some((x) => x.includes('da@exemple.test'))).toBe(true);
    expect(a.some((x) => x.includes('dp@exemple.test'))).toBe(false);

    sim.poser('dossiers/dp/interne/controle', {
      doublonsPotentiels: [],
      verifieLe: new Date(),
      adressePortail: { courriel: 'dp@exemple.test', confirmePar: 'int1', moyen: 'en_personne' },
    });
    sim.poser('rendezVous/r-dp2', {
      statut: 'planifie',
      debut: new Date(Date.now() + 22 * H),
      fin: new Date(Date.now() + 23 * H),
      dossierId: 'dp',
    });
    await tacheHoraire(env);
    expect(sim.courriels.some((x) => JSON.stringify(x.to).includes('dp@exemple.test'))).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// T-02 : adresse vérifiée exigée ; détection
// ---------------------------------------------------------------------------

describe('T-02 : adresse vérifiée exigée pour un bénéficiaire lié, détection et neutralisation', () => {
  beforeEach(() => {
    sim.poser('dossiers/d1', {
      numero: 'D-2026-0001',
      statut: 'actif',
      referentId: 'int1',
      equipeIds: ['int1'],
      beneficiaireUid: 'ben1',
    });
    sim.utilisateur('ben1', { role: 'beneficiaire', courriel: 'ben1@exemple.test', dossierId: 'd1' });
  });

  const moi = async (o: Parameters<typeof jetonId>[0]) =>
    app.request('/api/moi', { headers: { authorization: `Bearer ${await jetonId(o)}` } }, env);

  it('adresse non vérifiée avec un dossier lié → 401, compte neutralisé une seule fois', async () => {
    const r = await moi({ uid: 'ben1', courrielVerifie: false });
    expect(r.status).toBe(401);
    expect((await erreur(r)).code).toBe('jeton_invalide');
    expect(sim.lire('utilisateurs/ben1')?.actif).toBe(false);
    expect(sim.comptes.get('ben1')?.disabled).toBe(true);
    expect(audits().filter((e) => (e.cible as { id?: string }).id === 'ben1')).toHaveLength(1);
    expect(JSON.stringify(audits())).not.toContain('ben1@exemple.test');
    expect(notifications().filter((n) => n.destinataireId === 'int1' && n.dossierId === 'd1')).toHaveLength(
      1,
    );
    // Appel suivant : refusé plus tôt (profil inactif), rien de plus n'est écrit.
    const r2 = await moi({ uid: 'ben1', courrielVerifie: false });
    expect(r2.status).toBe(403);
    expect((await erreur(r2)).code).toBe('compte_inactif');
    expect(audits()).toHaveLength(1);
  });

  it('adresse discordante (les deux présentes) → 401 et neutralisation', async () => {
    const r = await moi({ uid: 'ben1', courriel: 'tiers@exemple.test' });
    expect(r.status).toBe(401);
    expect(sim.lire('utilisateurs/ben1')?.actif).toBe(false);
    expect(String(audits()[0]?.details)).toContain('ne correspond plus');
  });

  it('jeton sans adresse : refusé sans neutralisation ; adresse vérifiée et concordante : accepté', async () => {
    expect((await moi({ uid: 'ben1', courriel: '' })).status).toBe(401);
    expect(sim.lire('utilisateurs/ben1')?.actif).toBe(true);
    expect((await moi({ uid: 'ben1' })).status).toBe(200);
  });

  it('bénéficiaire sans dossier (auto-inscrit non confirmé) : non concerné', async () => {
    sim.utilisateur('ben2', { role: 'beneficiaire', origine: 'auto_inscription' });
    expect((await moi({ uid: 'ben2', courrielVerifie: false })).status).toBe(200);
    expect(sim.lire('utilisateurs/ben2')?.actif).toBe(true);
  });

  it('tâche quotidienne : comptes discordants ou non vérifiés neutralisés, lecture groupée, compte absent compté', async () => {
    sim.poser('config/organisme', { nom: 'Organisme fictif', fuseauHoraire: 'America/Toronto' });
    sim.comptes.get('ben1')!.emailVerified = false; // non vérifié, dossier lié
    sim.utilisateur('ben2', { role: 'beneficiaire', courriel: 'ben2@exemple.test' });
    sim.comptes.get('ben2')!.email = 'tiers@exemple.test'; // discordant
    sim.utilisateur('ben3', { role: 'beneficiaire', courriel: 'ben3@exemple.test' }); // conforme
    sim.utilisateur('ben4', { role: 'beneficiaire', courriel: 'ben4@exemple.test' });
    sim.comptes.delete('ben4'); // profil sans compte
    sim.utilisateur('ben5', { role: 'beneficiaire' }, { emailVerified: false }); // sans dossier : conforme
    const b = await tacheQuotidienne(env);
    expect(b.erreurs).toEqual([]);
    expect(b.comptesNeutralises).toBe(2);
    expect(b.comptesAbsents).toBe(1);
    expect(sim.lire('utilisateurs/ben1')?.actif).toBe(false);
    expect(sim.lire('utilisateurs/ben2')?.actif).toBe(false);
    expect(sim.lire('utilisateurs/ben3')?.actif).toBe(true);
    expect(sim.lire('utilisateurs/ben4')).not.toBeNull();
    expect(sim.lire('utilisateurs/ben5')?.actif).toBe(true);
    expect(sim.comptes.get('ben2')?.disabled).toBe(true);
    // Une seule lecture groupée des comptes.
    const lookups = sim.appelsVers('accounts:lookup');
    expect(lookups).toHaveLength(1);
    expect((lookups[0]!.corps as { localId: string[] }).localId.length).toBe(5);
  });

  it('Identite.lireLot : au plus 100 identifiants par appel', async () => {
    for (let i = 0; i < 150; i++) sim.utilisateur(`b${i}`, { role: 'beneficiaire' });
    const idt = new Identite({ projectId: PROJET, jeton: () => JETON_SERVEUR });
    const comptes = await idt.lireLot([...Array.from({ length: 150 }, (_, i) => `b${i}`), 'absent']);
    expect(comptes.size).toBe(150);
    expect(sim.appelsVers('accounts:lookup')).toHaveLength(2);
  });
});

// ---------------------------------------------------------------------------
// T-04 : plafond des pièces d'un pré-dossier atomique
// ---------------------------------------------------------------------------

describe('T-04 : plafond des pièces d’un pré-dossier face aux dépôts simultanés', () => {
  const PDF = new TextEncoder().encode('%PDF-1.7\n% document fictif\n%%EOF\n');

  beforeEach(() => {
    sim.utilisateur('ben1', { role: 'beneficiaire', dossierId: 'pre1' });
    sim.poser('config/portail', { modules: DEFAUT_CONFIG_PORTAIL.modules });
    sim.poser('dossiers/pre1', {
      numero: 'D-2026-PRE',
      statut: 'pre_dossier',
      canal: 'portail',
      beneficiaireUid: 'ben1',
      equipeIds: [],
    });
    sim.regleLecture = (uid, chemin) => uid === 'ben1' && chemin.startsWith('dossiers/pre1/documents/');
  });

  const deposer = async (doc: string) =>
    app.request(
      `/api/fichiers/pre1/${doc}`,
      {
        method: 'PUT',
        headers: {
          authorization: `Bearer ${await jetonId({ uid: 'ben1' })}`,
          'content-type': 'application/pdf',
          [ENTETE_PIECE_NOM]: encodeURIComponent('Avis 2026'),
          [ENTETE_PIECE_CATEGORIE]: 'ressources',
        },
        body: PDF,
      },
      env,
    );
  const enLigne = (n: number) => {
    for (let i = 0; i < n; i++) {
      sim.poser(`dossiers/pre1/documents/p${i}`, { nom: `P${i}`, origine: 'portail', statut: 'depose' });
    }
  };

  it('compteur absent (initialisé depuis le décompte) : deux dépôts simultanés pour la dernière place → un seul passe', async () => {
    enLigne(PLAFOND_PIECES_PRE_DOSSIER - 1);
    const [a, b] = await Promise.all([deposer('n1'), deposer('n2')]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    const perdant = a.status === 409 ? a : b;
    expect((await erreur(perdant)).message).toContain('Un autre dépôt est en cours');
    expect(sim.r2.objets.size).toBe(1);
    expect(sim.lire(cheminCompteurPiecesPortail('pre1'))).toMatchObject({
      deposees: PLAFOND_PIECES_PRE_DOSSIER,
    });
    expect((await deposer('n3')).status).toBe(429);
  });

  it('compteur présent : modifié avec précondition — dépôts simultanés, un seul passe', async () => {
    sim.poser(cheminCompteurPiecesPortail('pre1'), { deposees: PLAFOND_PIECES_PRE_DOSSIER - 1 });
    const [a, b] = await Promise.all([deposer('n1'), deposer('n2')]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect(sim.r2.objets.size).toBe(1);
    expect(sim.collection('dossiers/pre1/documents')).toHaveLength(1);
  });

  it('compteur plein → 429 même si les fiches ont été retirées ; échec R2 → place rendue', async () => {
    sim.poser(cheminCompteurPiecesPortail('pre1'), { deposees: PLAFOND_PIECES_PRE_DOSSIER });
    const r = await deposer('n1');
    expect(r.status).toBe(429);
    expect((await erreur(r)).code).toBe('quota_depasse');

    sim.poser(cheminCompteurPiecesPortail('pre1'), { deposees: 3 });
    sim.r2.put = () => Promise.reject(new Error('R2 indisponible'));
    expect((await deposer('n2')).status).toBeGreaterThanOrEqual(500);
    expect(sim.lire('dossiers/pre1/documents/n2')).toBeNull();
    expect(sim.lire(cheminCompteurPiecesPortail('pre1'))).toMatchObject({ deposees: 3 });
    expect(sim.r2.objets.has(cleR2Fichier('pre1', 'n2'))).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// T-05 : réservations — contrôle exact et plafond
// ---------------------------------------------------------------------------

describe('T-05 : contrôle « un rendez-vous par catégorie » exact, plafond d’un pré-dossier', () => {
  beforeEach(() => {
    sim.poser('config/portail', { modules: DEFAUT_CONFIG_PORTAIL.modules });
    sim.utilisateur('ben1', { role: 'beneficiaire', dossierId: 'd1' });
    sim.poser('dossiers/d1', {
      numero: 'D-1',
      statut: 'actif',
      beneficiaireUid: 'ben1',
      identite: { nom: 'Fictif', prenom: 'Camille' },
    });
    for (const [id, h] of [
      ['c1', 72],
      ['c2', 96],
    ] as const) {
      sim.poser(`creneaux/${id}`, {
        statut: 'libre',
        categorie: 'accueil',
        intervenantId: 'int1',
        debut: new Date(Date.now() + h * H),
        fin: new Date(Date.now() + (h + 1) * H),
      });
    }
  });

  const reserver = async (creneauId: string) =>
    app.request(
      '/api/portail/reservations',
      requeteJson('POST', await jetonId({ uid: 'ben1' }), { creneauId }),
      env,
    );
  const rdv = (id: string, o: Record<string, unknown>) =>
    sim.poser(`rendezVous/${id}`, {
      dossierId: 'd1',
      beneficiaireUid: 'ben1',
      categorie: 'accueil',
      reserveEnLigne: true,
      ...o,
    });

  it('250 rendez-vous passés annulés n’empêchent pas de voir la réservation active à venir', async () => {
    for (let i = 0; i < 250; i++) {
      rdv(`a${String(i).padStart(4, '0')}`, { statut: 'annule', debut: new Date(Date.now() - (i + 1) * J) });
    }
    rdv('zz-actif', { statut: 'planifie', debut: new Date(Date.now() + 10 * J) });
    const r = await reserver('c1');
    expect(r.status).toBe(409);
    expect((await erreur(r)).message).toContain('déjà un rendez-vous à venir');
  });

  it('page des rendez-vous à venir pleine → refus (échec fermé)', async () => {
    for (let i = 0; i < MAX_RENDEZ_VOUS_A_VENIR; i++) {
      rdv(`f${String(i).padStart(4, '0')}`, {
        statut: 'annule',
        debut: new Date(Date.now() + (i + 1) * H),
      });
    }
    const r = await reserver('c1');
    expect(r.status).toBe(429);
    expect(sim.lire('creneaux/c1')?.statut).toBe('libre');
  });

  it(`pré-dossier : au plus ${PLAFOND_RESERVATIONS_PRE_DOSSIER} réservations en ligne (annulées comprises) → 429`, async () => {
    sim.poser('dossiers/d1', { ...sim.lire('dossiers/d1')!, statut: 'pre_dossier' });
    for (let i = 0; i < PLAFOND_RESERVATIONS_PRE_DOSSIER - 1; i++) {
      rdv(`x${i}`, { statut: 'annule', debut: new Date(Date.now() - (i + 1) * J) });
    }
    expect((await reserver('c1')).status).toBe(201);
    const r = await reserver('c2');
    expect(r.status).toBe(429);
    expect((await erreur(r)).code).toBe('quota_depasse');
    expect(sim.lire('creneaux/c2')?.statut).toBe('libre');
  });
});

// ---------------------------------------------------------------------------
// T-06 : refus d'un pré-dossier — rattrapage côté serveur
// ---------------------------------------------------------------------------

describe('T-06 : rattrapage des refus et purge des comptes de pré-dossiers refusés', () => {
  beforeEach(() => {
    sim.poser('config/organisme', { nom: 'Organisme fictif', fuseauHoraire: 'America/Toronto' });
  });

  it('rendez-vous actifs et à venir d’un pré-dossier refusé récemment : annulés, créneaux libérés, intervenants prévenus', async () => {
    sim.poser('dossiers/ref1', { numero: 'D-REF-1', statut: 'refuse', modifieLe: new Date(Date.now() - J) });
    sim.poser('dossiers/ref-vieux', {
      numero: 'D-REF-2',
      statut: 'refuse',
      modifieLe: new Date(Date.now() - 10 * J),
    });
    sim.poser('dossiers/actif', { numero: 'D-ACT', statut: 'actif', modifieLe: new Date() });
    const futur = (dossierId: string, o: Record<string, unknown> = {}) => ({
      dossierId,
      statut: 'planifie',
      debut: new Date(Date.now() + 3 * J),
      fin: new Date(Date.now() + 3 * J + H),
      intervenantIds: ['int1'],
      ...o,
    });
    sim.poser(
      'rendezVous/r1',
      futur('ref1', { creneauId: 'c1', reserveEnLigne: true, beneficiaireUid: 'b1' }),
    );
    sim.poser('creneaux/c1', { statut: 'reserve', rendezVousId: 'r1' });
    sim.poser('rendezVous/r2', futur('ref1', { statut: 'confirme' }));
    sim.poser('rendezVous/r-passe', futur('ref1', { debut: new Date(Date.now() - J) }));
    sim.poser('rendezVous/r-annule', futur('ref1', { statut: 'annule' }));
    sim.poser('rendezVous/r-vieux', futur('ref-vieux'));
    sim.poser('rendezVous/r-actif', futur('actif'));

    const b = await tacheQuotidienne(env);
    expect(b.erreurs).toEqual([]);
    expect(b.rendezVousRefusAnnules).toBe(2);
    expect(sim.lire('rendezVous/r1')).toMatchObject({ statut: 'annule', beneficiaireUid: null });
    expect(sim.lire('rendezVous/r2')).toMatchObject({ statut: 'annule' });
    expect(sim.lire('creneaux/c1')).toMatchObject({ statut: 'libre' });
    expect(sim.lire('creneaux/c1')?.rendezVousId).toBeUndefined();
    for (const id of ['r-passe', 'r-vieux', 'r-actif']) {
      expect(sim.lire(`rendezVous/${id}`)?.statut, id).toBe('planifie');
    }
    expect(notifications().filter((n) => n.destinataireId === 'int1')).toHaveLength(2);
    expect(audits().some((e) => String(e.details).startsWith('Rattrapage du refus'))).toBe(true);
    // Idempotent.
    expect((await tacheQuotidienne(env)).rendezVousRefusAnnules).toBe(0);
  });

  it('purge : seul dossier = pré-dossier refusé ancien (détaché, neutralisé) ou dossier disparu ; sinon conservé', async () => {
    const VIEUX = new Date(Date.now() - 60 * J);
    const auto = (uid: string, dossierId: string) =>
      sim.utilisateur(uid, {
        role: 'beneficiaire',
        origine: 'auto_inscription',
        creeLe: VIEUX,
        dossierId,
      });
    const refuse = (id: string, uid: string, joursDepuis: number) =>
      sim.poser(`dossiers/${id}`, {
        numero: `D-${id}`,
        statut: 'refuse',
        canal: 'portail',
        beneficiaireUid: uid,
        modifieLe: new Date(Date.now() - joursDepuis * J),
        consentement: { statut: 'valide', partageEquipe: true, partagePartenaires: true, pieceId: 'k' },
      });
    auto('u-ancien', 'pre-ancien');
    refuse('pre-ancien', 'u-ancien', DELAI_PURGE_PRE_DOSSIER_REFUSE_JOURS + 5);
    sim.poser('dossiers/pre-ancien/documents/p1', {
      nom: 'P',
      origine: 'portail',
      statut: 'depose',
      deposePar: 'u-ancien',
      visiblePortail: true,
    });
    auto('u-recent', 'pre-recent');
    refuse('pre-recent', 'u-recent', 10);
    auto('u-disparu', 'pre-disparu');
    auto('u-autre', 'pre-autre');
    refuse('pre-autre', 'u-autre', DELAI_PURGE_PRE_DOSSIER_REFUSE_JOURS + 5);
    sim.poser('dossiers/actif-autre', { numero: 'D-A', statut: 'actif', beneficiaireUid: 'u-autre' });

    const b = await tacheEntretien(env);
    expect(b.erreurs).toEqual([]);
    expect(b.comptesPurges).toBe(2);
    for (const uid of ['u-ancien', 'u-disparu']) {
      expect(sim.lire(`utilisateurs/${uid}`), uid).toBeNull();
      expect(sim.comptes.has(uid), uid).toBe(false);
    }
    for (const uid of ['u-recent', 'u-autre']) {
      expect(sim.lire(`utilisateurs/${uid}`), uid).not.toBeNull();
      expect(sim.comptes.has(uid), uid).toBe(true);
    }
    expect(sim.lire('dossiers/pre-ancien')).toMatchObject({
      statut: 'refuse',
      beneficiaireUid: null,
      consentement: { statut: 'absent', partageEquipe: false, partagePartenaires: false },
    });
    expect(sim.lire('dossiers/pre-ancien/documents/p1')).toMatchObject({ visiblePortail: false });
    expect(String(sim.lire('dossiers/pre-ancien/documents/p1')?.description)).toContain(
      MENTION_PIECE_COMPTE_RETIRE,
    );
    expect(sim.lire('dossiers/pre-autre')?.beneficiaireUid).toBe('u-autre');
  });
});
