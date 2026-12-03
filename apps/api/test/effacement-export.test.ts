/**
 * S-13 / Q-36 : effacement définitif complet, idempotent, sans borne silencieuse.
 * S-03 : export réservé au personnel qui pilote le suivi ; rendez-vous filtrés.
 */
import { DEFAUT_CONFIG_SECURITE, PERMISSIONS_AUCUNES } from '@diane/shared';
import { beforeEach, describe, expect, it } from 'vitest';

import type { Env } from '../src/env';
import { app } from '../src/app';
import { jetonId, requeteJson, Simulateur } from './simulateur';

let sim: Simulateur;
let env: Env;

async function appeler(methode: string, chemin: string, uid: string, corps?: unknown) {
  const role = sim.lire(`utilisateurs/${uid}`)?.role as string;
  const res = await app.request(
    chemin,
    requeteJson(methode, await jetonId({ uid, role, totp: true }), corps),
    env,
  );
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
}

beforeEach(async () => {
  sim = new Simulateur().installer();
  env = await sim.env();
  sim.poser('config/securite', DEFAUT_CONFIG_SECURITE);
  sim.utilisateur('sa1', { role: 'superadmin' });
  sim.utilisateur('int1', { role: 'intervenant' });
  sim.utilisateur('ben1', { role: 'beneficiaire', dossierId: 'd1' });
  sim.utilisateur('ben2', { role: 'beneficiaire', dossierId: 'd1' });
  sim.utilisateur('vol1', { role: 'benevole' });
  sim.utilisateur('adm0', { role: 'admin', permissions: PERMISSIONS_AUCUNES });
  sim.poser('dossiers/d1', {
    numero: 'D-2026-FICTIF',
    statut: 'actif',
    equipeIds: ['int1', 'vol1', 'adm0'],
    beneficiaireUid: 'ben1',
    identite: { nom: 'Fictif', prenom: 'Personne' },
  });
  sim.poser('dossiers/d1/notes/n1', { texte: 'note fictive' });
  sim.poser('dossiers/d1/messages/m1', { texte: 'message fictif' });
  sim.poser('dossiers/pre9', { numero: 'D-2026-PRE9', statut: 'refuse', fusionneVers: 'd1', equipeIds: [] });
  sim.poser('dossiers/pre9/consentements/k1', { signataire: 'Personne Fictive' });
  sim.poser('rendezVous/r1', { dossierId: 'd1', creneauId: 'c1', beneficiaireUid: 'ben1' });
  sim.poser('rendezVous/r2', { dossierId: 'autre', participantsDossierIds: ['d1', 'autre'] });
  sim.poser('creneaux/c1', { statut: 'reserve', rendezVousId: 'r1' });
  sim.poser('taches/t1', { dossierId: 'd1' });
  sim.poser('notifications/x1', { dossierId: 'd1', destinataireId: 'int1' });
  void sim.r2.put('dossiers/d1/doc1', 'contenu fictif');
});

describe('S-13 : effacement définitif', () => {
  it('efface tout (pré-dossier fusionné compris), comptes du portail supprimés, motif non journalisé', async () => {
    const corps = { confirmationNumero: 'D-2026-FICTIF', motif: 'Demande de Personne Fictive' };
    const r1 = await appeler('DELETE', '/api/admin/dossiers/d1', 'sa1', corps);
    expect(r1.json.termine).toBe(false); // le pré-dossier fusionné d'abord
    expect(sim.lire('dossiers/pre9')).toBeNull();
    expect(sim.lire('dossiers/pre9/consentements/k1')).toBeNull();

    const r2 = await appeler('DELETE', '/api/admin/dossiers/d1', 'sa1', corps);
    expect(r2).toMatchObject({ status: 200, json: { termine: true } });
    for (const ch of [
      'dossiers/d1',
      'dossiers/d1/notes/n1',
      'dossiers/d1/messages/m1',
      'rendezVous/r1',
      'taches/t1',
      'notifications/x1',
      'utilisateurs/ben1',
      'utilisateurs/ben2',
    ]) {
      expect(sim.lire(ch), ch).toBeNull();
    }
    // Plus de limite à 5 comptes : tous les comptes liés sont supprimés d'Authentication.
    expect(sim.comptes.has('ben1')).toBe(false);
    expect(sim.comptes.has('ben2')).toBe(false);
    expect(sim.comptes.has('int1')).toBe(true);
    expect(sim.lire('creneaux/c1')?.statut).toBe('libre');
    expect(sim.lire('rendezVous/r2')?.participantsDossierIds).toEqual(['autre']);
    expect([...sim.r2.objets.keys()]).toHaveLength(0);
    const journal = sim.collection('audit').map((x) => String(sim.lire(x)?.details));
    expect(journal.some((d) => d.includes('terminé'))).toBe(true);
    expect(journal.some((d) => d.includes('Fictive'))).toBe(false);

    // Reprise : le dossier n'existe plus → 404, rien d'autre n'est touché.
    expect((await appeler('DELETE', '/api/admin/dossiers/d1', 'sa1', corps)).status).toBe(404);
  });

  it('échec de suppression d’un compte : rien n’est dissocié, l’appel suivant reprend', async () => {
    sim.docs.delete('dossiers/pre9');
    sim.docs.delete('dossiers/pre9/consentements/k1');
    const fetchOrigine = globalThis.fetch;
    globalThis.fetch = ((e: RequestInfo | URL, i?: RequestInit) =>
      String(e instanceof Request ? e.url : e).includes(':delete')
        ? Promise.resolve(Response.json({ error: { message: 'INTERNAL' } }, { status: 500 }))
        : fetchOrigine(e, i)) as typeof fetch;
    const corps = { confirmationNumero: 'D-2026-FICTIF', motif: 'x' };
    expect((await appeler('DELETE', '/api/admin/dossiers/d1', 'sa1', corps)).status).toBe(503);
    expect(sim.lire('utilisateurs/ben1')?.dossierId).toBe('d1');
    expect(sim.lire('dossiers/d1/notes/n1')).not.toBeNull();
    globalThis.fetch = fetchOrigine;
    expect((await appeler('DELETE', '/api/admin/dossiers/d1', 'sa1', corps)).json.termine).toBe(true);
  });
});

describe('S-03 : export', () => {
  it('bénévole ou admin sans droit, même dans equipeIds → 404 ; intervenant de l’équipe → 200', async () => {
    expect((await appeler('GET', '/api/admin/dossiers/d1/export', 'vol1')).status).toBe(404);
    expect((await appeler('GET', '/api/admin/dossiers/d1/export', 'adm0')).status).toBe(404);
    const r = await appeler('GET', '/api/admin/dossiers/d1/export', 'int1');
    expect(r.status).toBe(200);
    expect((r.json.sousCollections as Record<string, unknown[]>).rendezVous).toHaveLength(1);
  });
});
