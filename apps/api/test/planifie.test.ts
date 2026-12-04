import { beforeEach, describe, expect, it } from 'vitest';

import type { Env } from '../src/env';
import { tacheHoraire } from '../src/planifie/horaire';
import {
  PAGE_INACTIVITE,
  tacheEntretien,
  tacheQuotidienne,
  tacheStatistiques,
} from '../src/planifie/quotidien';
import { CHEMIN_SUIVI, SEUIL_ECHECS } from '../src/planifie/suivi';
import { Simulateur } from './simulateur';

const H = 3600_000;
let sim: Simulateur;
let env: Env;

beforeEach(async () => {
  sim = new Simulateur().installer();
  env = await sim.env({
    RESEND_API_KEY: 'cle-resend-fictive',
    COURRIEL_EXPEDITEUR: 'Diane <ne-pas-repondre@exemple.test>',
  });
  sim.poser('config/organisme', { nom: 'Organisme fictif', fuseauHoraire: 'America/Toronto' });
  sim.poser('dossiers/d1', {
    numero: 'D-2026-SECRET',
    statut: 'actif',
    referentId: 'int1',
    identite: { nom: 'Nom-Confidentiel', prenom: 'Prénom-Confidentiel' },
    coordonnees: { courriel: 'personne@exemple.test', preferenceContact: 'courriel' },
    consentement: { statut: 'valide', partageEquipe: true, partagePartenaires: false },
  });
});

describe('tâche horaire', () => {
  it('rappels idempotents (une seule notification et un seul courriel par seuil)', async () => {
    sim.poser('rendezVous/r1', {
      statut: 'planifie',
      debut: new Date(Date.now() + 20 * H),
      fin: new Date(Date.now() + 21 * H),
      dossierId: 'd1',
      beneficiaireUid: 'ben1',
      titre: 'Suivi logement — confidentiel',
      lieu: { type: 'salle', nom: 'Salle 2' },
    });
    const b1 = await tacheHoraire(env);
    expect(b1).toMatchObject({ rappels: 1, courriels: 1 });
    const b2 = await tacheHoraire(env);
    expect(b2).toMatchObject({ rappels: 0, courriels: 0 });

    expect(sim.courriels).toHaveLength(1);
    const contenu = JSON.stringify(sim.courriels[0]);
    expect(contenu).toContain('personne@exemple.test');
    for (const sensible of ['D-2026-SECRET', 'Nom-Confidentiel', 'confidentiel', 'logement']) {
      expect(contenu).not.toContain(sensible);
    }
    const notifs = sim.collection('notifications').map((c) => sim.lire(c)!);
    expect(notifs.filter((n) => n.type === 'rappel_rdv')).toHaveLength(1);
    expect((sim.lire('rendezVous/r1')!.rappels as { envoyes: number[] }).envoyes.sort()).toEqual([24, 48]);
    const journal = sim.collection('courriels').map((c) => sim.lire(c)!);
    expect(journal).toHaveLength(1);
    expect(JSON.stringify(journal[0])).not.toContain('personne@exemple.test');
  });

  it('sans fournisseur de courriel : notification seulement', async () => {
    env = await sim.env();
    sim.poser('rendezVous/r1', {
      statut: 'confirme',
      debut: new Date(Date.now() + 2 * H),
      fin: new Date(Date.now() + 3 * H),
      dossierId: 'd1',
      beneficiaireUid: 'ben1',
    });
    expect(await tacheHoraire(env)).toMatchObject({ rappels: 1, courriels: 0 });
    expect(sim.courriels).toHaveLength(0);
  });

  it('rendez-vous passés non pointés signalés une seule fois ; annulés ignorés', async () => {
    const passe = (statut: string) => ({
      statut,
      debut: new Date(Date.now() - 4 * H),
      fin: new Date(Date.now() - 3 * H),
      dossierId: 'd1',
      intervenantIds: ['int1'],
    });
    sim.poser('rendezVous/p1', passe('planifie'));
    sim.poser('rendezVous/p2', passe('annule'));
    sim.poser('rendezVous/p3', passe('realise'));
    expect((await tacheHoraire(env)).aPointer).toBe(1);
    expect((await tacheHoraire(env)).aPointer).toBe(0);
    const n = sim.collection('notifications').map((c) => sim.lire(c)!);
    expect(n.filter((x) => x.type === 'rdv_manque')).toHaveLength(1);
  });
});

describe('tâche quotidienne', () => {
  it('conservation : signalement sans aucune suppression, non répété', async () => {
    sim.utilisateur('sa1', { role: 'superadmin' });
    sim.poser('dossiers/vieux', { numero: 'D-2015-X', statut: 'clos', conservationJusquau: '2020-01-01' });
    const b1 = await tacheEntretien(env);
    expect(b1.conservation).toBe(1);
    expect(b1.erreurs).toEqual([]);
    expect(sim.lire('dossiers/vieux')).not.toBeNull();
    const b2 = await tacheEntretien(env);
    expect(b2.conservation).toBe(0);
    const notifs = sim.collection('notifications').map((c) => sim.lire(c)!);
    expect(notifs.filter((x) => x.destinataireId === 'sa1')).toHaveLength(1);
  });

  it('consentement expiré → statut expire et notification au référent', async () => {
    sim.poser('dossiers/d2', {
      numero: 'D-2',
      statut: 'actif',
      referentId: 'int1',
      consentement: {
        statut: 'valide',
        partageEquipe: true,
        partagePartenaires: false,
        expireLe: '2020-01-01',
      },
    });
    const b = await tacheQuotidienne(env);
    expect(b.consentements).toBe(1);
    expect((sim.lire('dossiers/d2')!.consentement as { statut: string }).statut).toBe('expire');
  });

  it('purge les compteurs de limitation expirés, et eux seuls', async () => {
    sim.poser('limites/ancien', { compte: 3, expireLe: new Date(Date.now() - 2 * H) });
    sim.poser('limites/courant', { compte: 1, expireLe: new Date(Date.now() + 2 * H) });
    const b = await tacheEntretien(env);
    expect(b.limitesPurgees).toBe(1);
    expect(sim.docs.has('limites/ancien')).toBe(false);
    expect(sim.docs.has('limites/courant')).toBe(true);
  });

  it('recalcule les statistiques', async () => {
    sim.utilisateur('int1', { role: 'intervenant' });
    sim.poser('equipe/int1', { nom: 'Fictif', prenom: 'Int', role: 'intervenant', actif: true });
    const b = await tacheStatistiques(env);
    expect(b.statistiques).toBe(true);
    expect(sim.lire('statistiques/global')).not.toBeNull();
    expect(sim.lire('statistiques/intervenant_int1')).not.toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Correctifs S-15, Q-02, Q-03, Q-15, Q-16 (rappels)
// ---------------------------------------------------------------------------

const rdvDans = (heures: number, autres: Record<string, unknown> = {}) => ({
  statut: 'planifie',
  debut: new Date(Date.now() + heures * H),
  fin: new Date(Date.now() + (heures + 1) * H),
  dossierId: 'd1',
  ...autres,
});

describe('rappels : préférences, consentement, groupe, reprise', () => {
  it('S-15 / Q-02 : pas de courriel sans préférence « courriel » ou sans consentement valide', async () => {
    sim.poser('dossiers/d1', {
      ...sim.lire('dossiers/d1')!,
      coordonnees: { courriel: 'personne@exemple.test', preferenceContact: 'telephone' },
    });
    sim.poser('dossiers/d3', {
      numero: 'D-3',
      statut: 'actif',
      coordonnees: { courriel: 'trois@exemple.test', preferenceContact: 'courriel' },
      consentement: { statut: 'retire', partageEquipe: false, partagePartenaires: false },
    });
    sim.poser('rendezVous/r1', rdvDans(20));
    sim.poser('rendezVous/r3', rdvDans(20, { dossierId: 'd3' }));
    expect(await tacheHoraire(env)).toMatchObject({ rappels: 2, courriels: 0 });
    expect(sim.courriels).toHaveLength(0);
  });

  it('Q-02 : courriel aussi sans compte du portail', async () => {
    sim.poser('rendezVous/r1', rdvDans(20));
    expect(await tacheHoraire(env)).toMatchObject({ rappels: 1, courriels: 1 });
    expect(JSON.stringify(sim.courriels[0])).not.toContain('Salle');
  });

  it('N-08 : rendez-vous masqué au portail → ni courriel ni notification, mais marqué traité', async () => {
    sim.poser('rendezVous/r1', rdvDans(20, { beneficiaireUid: 'ben1', visiblePortail: false }));
    expect(await tacheHoraire(env)).toMatchObject({ rappels: 1, courriels: 0 });
    expect(sim.courriels).toHaveLength(0);
    const notifs = sim.collection('notifications').map((c) => sim.lire(c)!);
    expect(notifs.filter((n) => n.type === 'rappel_rdv')).toHaveLength(0);
    // Démasqué plus tard : les seuils déjà passés ne sont pas rattrapés (pas de rafale de rappels).
    expect((sim.lire('rendezVous/r1')!.rappels as { envoyes: number[] }).envoyes.length).toBeGreaterThan(0);
  });

  it('Q-16 : participants d’un rendez-vous de groupe ; clé d’idempotence par destinataire', async () => {
    sim.poser('dossiers/d4', {
      numero: 'D-4',
      statut: 'actif',
      beneficiaireUid: 'ben4',
      coordonnees: { courriel: 'quatre@exemple.test', preferenceContact: 'courriel' },
      consentement: { statut: 'valide', partageEquipe: true, partagePartenaires: false },
    });
    sim.poser('rendezVous/g1', rdvDans(20, { participantsDossierIds: ['d4'] }));
    expect(await tacheHoraire(env)).toMatchObject({ rappels: 1, courriels: 2 });
    const destinataires = sim.courriels.map((c) => (c.to as string[])[0]).sort();
    expect(destinataires).toEqual(['personne@exemple.test', 'quatre@exemple.test']);
    expect(new Set(sim.courriels.map((c) => c.cleIdempotence)).size).toBe(2);
    const notifs = sim.collection('notifications').map((c) => sim.lire(c)!);
    expect(notifs.some((n) => n.destinataireId === 'ben4')).toBe(true);
  });

  it('Q-15 : échec d’envoi → rendez-vous non marqué, repris sans doublon', async () => {
    sim.poser('rendezVous/r1', rdvDans(20));
    sim.courrielEnEchec = true;
    expect(await tacheHoraire(env)).toMatchObject({ rappels: 0, reportes: 1 });
    expect(sim.lire('rendezVous/r1')!.rappels).toBeUndefined();
    sim.courrielEnEchec = false;
    expect(await tacheHoraire(env)).toMatchObject({ rappels: 1, courriels: 1 });
    expect(await tacheHoraire(env)).toMatchObject({ rappels: 0, courriels: 0 });
    expect(sim.courriels).toHaveLength(1);
  });

  it('Q-03 : un rendez-vous déplacé est ré-armé', async () => {
    sim.poser('rendezVous/r1', rdvDans(20));
    await tacheHoraire(env);
    expect(sim.courriels).toHaveLength(1);
    sim.poser('rendezVous/r1', { ...sim.lire('rendezVous/r1')!, ...rdvDans(30) });
    expect(await tacheHoraire(env)).toMatchObject({ rappels: 1, courriels: 1 });
    expect(sim.courriels).toHaveLength(2);
  });
});

describe('tâches quotidiennes : reprise, ré-armement, suivi, purges', () => {
  it('Q-03 : une pièce renouvelée (nouvelle date d’expiration) est ré-armée', async () => {
    sim.poser('config/securite', { alerteExpirationJours: [30] });
    const dans = (j: number) => new Date(Date.now() + j * 86_400_000).toISOString().slice(0, 10);
    sim.poser('dossiers/d1/documents/p1', { nom: 'Pièce', dateExpiration: dans(10) });
    expect((await tacheQuotidienne(env)).expirations).toBe(1);
    expect((await tacheQuotidienne(env)).expirations).toBe(0);
    sim.poser('dossiers/d1/documents/p1', {
      ...sim.lire('dossiers/d1/documents/p1')!,
      dateExpiration: dans(20),
    });
    expect((await tacheQuotidienne(env)).expirations).toBe(1);
  });

  it('Q-12 : inactivité lue par pages avec curseur de reprise', async () => {
    const vieux = new Date(Date.now() - 400 * 86_400_000);
    for (let i = 0; i < PAGE_INACTIVITE + 5; i++) {
      sim.poser(`dossiers/a${String(i).padStart(4, '0')}`, {
        numero: `D-${i}`,
        statut: 'actif',
        referentId: 'int1',
        dernierContactLe: vieux,
      });
    }
    const b1 = await tacheQuotidienne(env, { maxInactivite: 1000 });
    expect(b1.inactivite).toBe(PAGE_INACTIVITE);
    const cur = (sim.lire(CHEMIN_SUIVI)!.curseurs as Record<string, unknown>).inactivite;
    expect(typeof cur).toBe('string');
    const b2 = await tacheQuotidienne(env, { maxInactivite: 1000 });
    expect(b2.inactivite).toBeGreaterThanOrEqual(5);
    expect((sim.lire(CHEMIN_SUIVI)!.curseurs as Record<string, unknown>).inactivite).toBeNull();
  });

  it('Q-22 : échecs consécutifs consignés dans systeme/taches puis alerte au superadmin', async () => {
    sim.utilisateur('sa1', { role: 'superadmin' });
    const fetchOrigine = globalThis.fetch;
    globalThis.fetch = ((e: RequestInfo | URL, i?: RequestInit) => {
      const corps = typeof i?.body === 'string' ? i.body : '';
      return corps.includes('"consentement.statut"') &&
        String(e instanceof Request ? e.url : e).includes(':runQuery')
        ? Promise.resolve(
            Response.json([{ error: { status: 'INTERNAL', message: 'panne' } }], { status: 500 }),
          )
        : fetchOrigine(e, i);
    }) as typeof fetch;
    for (let i = 0; i < SEUIL_ECHECS; i++) {
      expect((await tacheQuotidienne(env)).erreurs).toContain('consentements');
    }
    globalThis.fetch = fetchOrigine;
    const etat = (sim.lire(CHEMIN_SUIVI)!.etapes as Record<string, Record<string, unknown>>)
      .quotidienne_consentements!;
    expect(etat.echecsConsecutifs).toBe(SEUIL_ECHECS);
    expect(String(etat.derniereErreur)).toContain('panne');
    const alertes = sim
      .collection('notifications')
      .map((c) => sim.lire(c)!)
      .filter((n) => n.destinataireId === 'sa1' && n.type === 'systeme');
    expect(alertes).toHaveLength(1);
    await tacheQuotidienne(env);
    const apres = (sim.lire(CHEMIN_SUIVI)!.etapes as Record<string, Record<string, unknown>>)
      .quotidienne_consentements!;
    expect(apres.echecsConsecutifs).toBe(0);
  });

  it('Q-22 : la tâche horaire alerte si la tâche quotidienne est muette depuis plus de 26 h', async () => {
    sim.utilisateur('sa1', { role: 'superadmin' });
    sim.poser(CHEMIN_SUIVI, { succesTache: { quotidienne: new Date(Date.now() - 30 * H) } });
    await tacheHoraire(env);
    await tacheHoraire(env);
    const alertes = sim
      .collection('notifications')
      .map((c) => sim.lire(c)!)
      .filter((n) => n.destinataireId === 'sa1' && String(n.titre).includes('quotidienne'));
    expect(alertes).toHaveLength(1);
  });

  it('Q-14 : purge des notifications lues anciennes et du journal des courriels', async () => {
    const ancien = new Date(Date.now() - 120 * 86_400_000);
    sim.poser('notifications/lue', { lu: true, creeLe: ancien, destinataireId: 'x' });
    sim.poser('notifications/nonlue', { lu: false, creeLe: ancien, destinataireId: 'x' });
    sim.poser('notifications/recente', { lu: true, creeLe: new Date(), destinataireId: 'x' });
    sim.poser('courriels/c1', { creeLe: ancien });
    sim.poser('courriels/c2', { creeLe: new Date() });
    const b = await tacheEntretien(env);
    expect(b).toMatchObject({ notificationsPurgees: 1, courrielsPurges: 1 });
    expect(sim.lire('notifications/nonlue')).not.toBeNull();
    expect(sim.lire('notifications/recente')).not.toBeNull();
    expect(sim.lire('courriels/c2')).not.toBeNull();
  });
});

describe('Q-01 : statistiques par agrégation et marqueur', () => {
  it('compteurs exacts par agrégation ; recalcul sauté sans modification', async () => {
    sim.poser('dossiers/d2', {
      numero: 'D-2',
      statut: 'clos',
      cloture: { motif: 'demenagement', date: new Date() },
    });
    const b1 = await tacheStatistiques(env);
    expect(b1.statistiques).toBe(true);
    expect(sim.agregations).toBeGreaterThan(20);
    const g = sim.lire('statistiques/global')!;
    expect((g.dossiers as { parStatut: Record<string, number> }).parStatut).toMatchObject({
      actif: 1,
      clos: 1,
    });
    expect((g.motifsCloture as Record<string, number>).demenagement).toBe(1);
    expect(g.partiel).toBeUndefined();

    const avant = sim.agregations;
    const b2 = await tacheStatistiques(env);
    expect(b2.statistiques).toBe(false);
    expect(sim.agregations - avant).toBe(4); // marqueur seulement

    sim.poser('dossiers/d5', { numero: 'D-5', statut: 'actif', modifieLe: new Date(Date.now() + 1000) });
    expect((await tacheStatistiques(env)).statistiques).toBe(true);
  });
});

describe('S-27 / N-16 : purge des comptes auto-inscrits sans dossier', () => {
  const VIEUX = new Date(Date.now() - 40 * 24 * H);
  const auto = (uid: string, profil: Record<string, unknown> = {}) =>
    sim.utilisateur(uid, { role: 'beneficiaire', origine: 'auto_inscription', creeLe: VIEUX, ...profil });

  it('supprime compte et profil abandonnés, et eux seuls ; audit écrit', async () => {
    auto('a-vieux');
    auto('a-recent', { creeLe: new Date(Date.now() - 5 * 24 * H) });
    auto('a-dossier', { dossierId: 'pre9' });
    sim.poser('dossiers/pre9', { numero: 'D-PRE-9', statut: 'pre_dossier', beneficiaireUid: 'a-dossier' });
    auto('a-reference');
    sim.poser('dossiers/d9', { numero: 'D-9', statut: 'actif', beneficiaireUid: 'a-reference' });
    sim.utilisateur('ben-equipe', { role: 'beneficiaire', creeLe: VIEUX }); // créé par l'équipe
    auto('a-perso', { role: 'intervenant' });
    auto('a-sans-date', { creeLe: null });
    const b = await tacheEntretien(env);
    expect(b.erreurs).toEqual([]);
    expect(b.comptesPurges).toBe(1);
    expect(sim.comptes.has('a-vieux')).toBe(false);
    expect(sim.lire('utilisateurs/a-vieux')).toBeNull();
    for (const uid of ['a-recent', 'a-dossier', 'a-reference', 'ben-equipe', 'a-perso', 'a-sans-date']) {
      expect(sim.comptes.has(uid), uid).toBe(true);
      expect(sim.lire(`utilisateurs/${uid}`), uid).not.toBeNull();
    }
    const audit = sim.collection('audit').map((c) => sim.lire(c)!);
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ action: 'suppression', cible: { type: 'utilisateur', id: 'a-vieux' } });
    expect(sim.lire(CHEMIN_SUIVI)?.curseurs).toMatchObject({ comptesAutoInscrits: null });
  });

  it('borné par exécution, reprise au curseur ; compte d’authentification déjà absent toléré', async () => {
    for (let i = 0; i < 4; i++) auto(`a${i}`);
    sim.comptes.delete('a0');
    const b1 = await tacheEntretien(env, { maxComptesPurges: 2 });
    expect(b1.comptesPurges).toBe(2);
    expect(sim.lire(CHEMIN_SUIVI)?.curseurs).toMatchObject({ comptesAutoInscrits: 'a1' });
    const b2 = await tacheEntretien(env, { maxComptesPurges: 2 });
    expect(b2.comptesPurges).toBe(2);
    expect(sim.collection('utilisateurs')).toHaveLength(0);
  });

  it('R-08 : profil supprimé AVANT le compte ; un échec ne laisse jamais un profil sans compte', async () => {
    auto('a-vieux');
    sim.suppressionEnEchec = true;
    const b = await tacheEntretien(env);
    expect(b.erreurs.length).toBeGreaterThan(0);
    // Le profil est déjà supprimé ; le compte restant n'ouvre plus rien (aucun profil).
    expect(sim.lire('utilisateurs/a-vieux')).toBeNull();
    expect(sim.comptes.has('a-vieux')).toBe(true);
    const commit = sim.appels.findIndex(
      (a) => a.url.endsWith(':commit') && JSON.stringify(a.corps).includes('utilisateurs/a-vieux'),
    );
    const suppression = sim.appels.findIndex((a) => a.url.endsWith('accounts:delete'));
    expect(commit).toBeGreaterThanOrEqual(0);
    expect(suppression).toBeGreaterThan(commit);
  });
});
