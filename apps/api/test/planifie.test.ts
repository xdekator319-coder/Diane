import { beforeEach, describe, expect, it } from 'vitest';

import type { Env } from '../src/env';
import { tacheHoraire } from '../src/planifie/horaire';
import { tacheQuotidienne } from '../src/planifie/quotidien';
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
    coordonnees: { courriel: 'personne@exemple.test' },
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
    const b1 = await tacheQuotidienne(env, { statistiques: false });
    expect(b1.conservation).toBe(1);
    expect(b1.erreurs).toEqual([]);
    expect(sim.lire('dossiers/vieux')).not.toBeNull();
    const b2 = await tacheQuotidienne(env, { statistiques: false });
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
    const b = await tacheQuotidienne(env, { statistiques: false });
    expect(b.consentements).toBe(1);
    expect((sim.lire('dossiers/d2')!.consentement as { statut: string }).statut).toBe('expire');
  });

  it('purge les compteurs de limitation expirés, et eux seuls', async () => {
    sim.poser('limites/ancien', { compte: 3, expireLe: new Date(Date.now() - 2 * H) });
    sim.poser('limites/courant', { compte: 1, expireLe: new Date(Date.now() + 2 * H) });
    const b = await tacheQuotidienne(env, { statistiques: false });
    expect(b.limitesPurgees).toBe(1);
    expect(sim.docs.has('limites/ancien')).toBe(false);
    expect(sim.docs.has('limites/courant')).toBe(true);
  });

  it('recalcule les statistiques', async () => {
    sim.utilisateur('int1', { role: 'intervenant' });
    sim.poser('equipe/int1', { nom: 'Fictif', prenom: 'Int', role: 'intervenant', actif: true });
    const b = await tacheQuotidienne(env);
    expect(b.statistiques).toBe(true);
    expect(sim.lire('statistiques/global')).not.toBeNull();
    expect(sim.lire('statistiques/intervenant_int1')).not.toBeNull();
  });
});
