/**
 * Scripts d'exploitation (scripts/*.mjs) exécutés pour de vrai par Node contre le simulateur,
 * exposé comme « émulateur » HTTP local sur un port éphémère.
 */
import { execFile } from 'node:child_process';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  consentementSchema,
  dossierSchema,
  etapeSchema,
  evaluationSchema,
  noteSchema,
  objectifSchema,
  partenaireSchema,
  rendezVousSchema,
  tacheSchema,
  creneauSchema,
  documentSchema,
  utilisateurSchema,
  configPortailSaisieSchema,
  configSecuriteSaisieSchema,
} from '@diane/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { JETON_SERVEUR, PROJET, Simulateur } from './simulateur';

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
let sim: Simulateur;
let serveur: Server;
let hote = '';

beforeAll(async () => {
  serveur = createServer((req, res) => {
    const morceaux: Buffer[] = [];
    req.on('data', (m: Buffer) => morceaux.push(m));
    req.on('end', () => {
      const chemin = req.url ?? '/';
      const url = chemin.startsWith('/identitytoolkit.googleapis.com/')
        ? `https://${chemin.slice(1)}`
        : `https://firestore.googleapis.com${chemin}`;
      const corps = Buffer.concat(morceaux);
      sim
        .traiter(
          new Request(url, {
            method: req.method,
            headers: {
              authorization: req.headers.authorization === 'Bearer owner' ? `Bearer ${JETON_SERVEUR}` : '',
              'content-type': 'application/json',
            },
            ...(req.method === 'GET' ? {} : { body: corps }),
          }),
        )
        .then(async (r) => {
          res.writeHead(r.status, { 'content-type': 'application/json' });
          res.end(Buffer.from(await r.arrayBuffer()));
        })
        .catch((e: Error) => {
          res.writeHead(500);
          res.end(e.message);
        });
    });
  });
  await new Promise<void>((ok) => serveur.listen(0, '127.0.0.1', ok));
  hote = `127.0.0.1:${(serveur.address() as AddressInfo).port}`;
});

afterAll(() => {
  serveur.close();
});

beforeEach(() => {
  // Pas de stub de fetch : les scripts s'exécutent dans un autre processus.
  sim = new Simulateur();
});

function lancer(script: string, args: string[]): Promise<{ code: number; sortie: string }> {
  return new Promise((ok) => {
    execFile(
      process.execPath,
      [path.join(RACINE, 'scripts', script), ...args],
      {
        cwd: RACINE,
        env: { ...process.env, FIRESTORE_EMULATOR_HOST: hote, FIREBASE_AUTH_EMULATOR_HOST: hote },
        timeout: 60_000,
      },
      (err, stdout, stderr) => ok({ code: err ? Number(err.code ?? 1) : 0, sortie: `${stdout}${stderr}` }),
    );
  });
}

describe('scripts/amorcer-superadmin.mjs', () => {
  it('crée le superadmin et la configuration, de façon idempotente, sans afficher de secret', async () => {
    const args = [
      '--projet',
      PROJET,
      '--courriel',
      'Premiere.Admin@exemple.test',
      '--nom',
      'Fictif',
      '--prenom',
      'Alex',
    ];
    const r1 = await lancer('amorcer-superadmin.mjs', args);
    expect(r1.code, r1.sortie).toBe(0);
    const [compte] = [...sim.comptes.values()];
    expect(compte!.email).toBe('premiere.admin@exemple.test');
    expect(JSON.parse(compte!.customAttributes!)).toEqual({ role: 'superadmin' });
    const uid = compte!.localId;
    expect(utilisateurSchema.safeParse(sim.lire(`utilisateurs/${uid}`)).success).toBe(true);
    expect(sim.lire(`equipe/${uid}`)).toMatchObject({ role: 'superadmin', actif: true });
    expect(configPortailSaisieSchema.safeParse(sim.lire('config/portail')).success).toBe(true);
    expect(configSecuriteSaisieSchema.safeParse(sim.lire('config/securite')).success).toBe(true);
    expect(sim.lire('config/organisme')).not.toBeNull();
    expect(sim.lire('config/ari')).not.toBeNull();
    expect(r1.sortie).not.toMatch(/oobCode|password|motDePasse|private_key/i);

    // Relance : même compte, configuration existante conservée.
    sim.poser('config/securite', { ...sim.lire('config/securite')!, mfaObligatoire: false });
    const r2 = await lancer('amorcer-superadmin.mjs', args);
    expect(r2.code, r2.sortie).toBe(0);
    expect(sim.comptes.size).toBe(1);
    expect(sim.lire('config/securite')?.mfaObligatoire).toBe(false);
  }, 90_000);

  it('refuse une adresse invalide', async () => {
    const r = await lancer('amorcer-superadmin.mjs', [
      '--projet',
      PROJET,
      '--courriel',
      'pas-une-adresse',
      '--nom',
      'X',
      '--prenom',
      'Y',
    ]);
    expect(r.code).not.toBe(0);
    expect(sim.comptes.size).toBe(0);
  }, 60_000);
});

describe('scripts/donnees-demo.mjs', () => {
  it('charge des données fictives conformes au contrat, puis les purge sans toucher au reste', async () => {
    sim.poser('equipe/int-demo', { nom: 'Fictif', prenom: 'Intervenant', role: 'intervenant', actif: true });
    sim.poser('dossiers/reel', { numero: 'D-260101-REEL', statut: 'actif' });
    const r = await lancer('donnees-demo.mjs', ['--projet', PROJET]);
    expect(r.code, r.sortie).toBe(0);
    expect(sim.comptes.size).toBe(0);

    const dossiers = sim.collection('dossiers').filter((c) => c.includes('demo-'));
    expect(dossiers).toHaveLength(12);
    const verifier = (
      schema: { safeParse: (v: unknown) => { success: boolean; error?: unknown } },
      prefixe: string,
    ) => {
      const chemins = [...sim.docs.keys()].filter((k) => new RegExp(prefixe).test(k));
      expect(chemins.length, prefixe).toBeGreaterThan(0);
      for (const c of chemins) {
        const res = schema.safeParse(sim.lire(c));
        expect(res.success, `${c} : ${JSON.stringify(res.error)}`).toBe(true);
        expect(sim.lire(c)!.demo, c).toBe(true);
      }
    };
    verifier(dossierSchema, '^dossiers/demo-[^/]+$');
    verifier(consentementSchema, '/consentements/');
    verifier(evaluationSchema, '/evaluations/');
    verifier(noteSchema, '/notes/');
    verifier(objectifSchema, '/objectifs/');
    verifier(etapeSchema, '/etapes/');
    verifier(documentSchema, '/documents/');
    verifier(rendezVousSchema, '^rendezVous/');
    verifier(creneauSchema, '^creneaux/');
    verifier(partenaireSchema, '^partenaires/');
    verifier(tacheSchema, '^taches/');
    expect(sim.lire('dossiers/demo-dossier-01')?.referentId).toBe('int-demo');

    const p = await lancer('donnees-demo.mjs', ['--projet', PROJET, '--purger']);
    expect(p.code, p.sortie).toBe(0);
    const restants = [...sim.docs.keys()].filter((k) => !k.startsWith('audit/'));
    expect(restants.sort()).toEqual(['dossiers/reel', 'equipe/int-demo']);
  }, 120_000);
});
