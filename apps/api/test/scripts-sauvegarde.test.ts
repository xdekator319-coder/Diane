/**
 * Format d'archive chiffrée des sauvegardes (scripts/lib/archive-chiffree.mjs) : aller-retour, phrase
 * secrète erronée, altération, troncature. L'aller-retour complet Firestore → fichier → Firestore est
 * vérifié sur un projet d'émulateur isolé (procédure dans docs/DEPLOIEMENT.md).
 */
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

interface ModuleArchive {
  ecrireArchive(
    chemin: string,
    o: {
      phrase: string;
      entete?: Record<string, unknown>;
      lignes: Iterable<unknown> | AsyncIterable<unknown>;
      scryptParams?: { N: number; r: number; p: number };
    },
  ): Promise<{ octets: number }>;
  lireArchive(chemin: string, phrase: string): AsyncGenerator<Record<string, unknown>>;
  verifierArchive(
    chemin: string,
    phrase: string,
  ): Promise<{ entete: Record<string, unknown>; decompte: Record<string, number> }>;
  phraseSecrete(env: Record<string, string | undefined>, o?: { creation?: boolean }): string;
  SIGNATURE: string;
}

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const PHRASE = 'phrase fictive de test, assez longue';
const RAPIDE = { N: 2 ** 14, r: 8, p: 1 };
let m: ModuleArchive;
let dossier = '';

const lignes = (): Record<string, unknown>[] => [
  { type: 'entete', projet: 'demo-test' },
  {
    type: 'document',
    chemin: 'dossiers/a',
    champs: { n: { integerValue: '1' }, t: { stringValue: 'é « »' } },
  },
  { type: 'document', chemin: 'dossiers/a/notes/b', champs: { x: { doubleValue: 2 } } },
  { type: 'fin', documents: 2, fichiers: 0 },
];

async function lireTout(chemin: string, phrase = PHRASE): Promise<Record<string, unknown>[]> {
  const res: Record<string, unknown>[] = [];
  for await (const l of m.lireArchive(chemin, phrase)) res.push(l);
  return res;
}

beforeAll(async () => {
  m = (await import(
    pathToFileURL(path.join(RACINE, 'scripts', 'lib', 'archive-chiffree.mjs')).href
  )) as ModuleArchive;
  dossier = await mkdtemp(path.join(tmpdir(), 'diane-sauvegarde-'));
});

afterAll(async () => {
  await rm(dossier, { recursive: true, force: true });
});

describe('scripts/lib/archive-chiffree.mjs', () => {
  it('aller-retour sans perte, en-tête public sans contenu en clair', async () => {
    const f = path.join(dossier, 'a.sauvegarde');
    await m.ecrireArchive(f, {
      phrase: PHRASE,
      entete: { projet: 'demo-test' },
      lignes: lignes(),
      scryptParams: RAPIDE,
    });
    expect(await lireTout(f)).toEqual(lignes());
    const brut = await readFile(f);
    expect(brut.subarray(0, m.SIGNATURE.length).toString()).toBe(m.SIGNATURE);
    expect(brut.includes(Buffer.from('dossiers/a'))).toBe(false);
    const v = await m.verifierArchive(f, PHRASE);
    expect(v.decompte).toEqual({ entete: 1, document: 2, fin: 1 });
    expect(v.entete.projet).toBe('demo-test');
  });

  it('refuse une phrase secrète erronée', async () => {
    const f = path.join(dossier, 'b.sauvegarde');
    await m.ecrireArchive(f, { phrase: PHRASE, lignes: lignes(), scryptParams: RAPIDE });
    await expect(m.verifierArchive(f, 'une autre phrase fictive')).rejects.toThrow(/authentification/);
  });

  it('détecte une altération du contenu ou de l’en-tête, et une troncature', async () => {
    const f = path.join(dossier, 'c.sauvegarde');
    await m.ecrireArchive(f, { phrase: PHRASE, lignes: lignes(), scryptParams: RAPIDE });
    const orig = await readFile(f);

    const contenu = Buffer.from(orig);
    contenu[contenu.length - 20]! ^= 1;
    await writeFile(f, contenu);
    await expect(m.verifierArchive(f, PHRASE)).rejects.toThrow();

    const entete = Buffer.from(
      orig.toString('latin1').replace('"aes-256-gcm"', '"aes-256-gcm","x":1'),
      'latin1',
    );
    await writeFile(f, entete);
    await expect(m.verifierArchive(f, PHRASE)).rejects.toThrow();

    await writeFile(f, orig.subarray(0, orig.length - 30));
    await expect(m.verifierArchive(f, PHRASE)).rejects.toThrow();
  });

  it('exige une ligne de fin cohérente', async () => {
    const f = path.join(dossier, 'd.sauvegarde');
    await m.ecrireArchive(f, { phrase: PHRASE, lignes: lignes().slice(0, 3), scryptParams: RAPIDE });
    await expect(m.verifierArchive(f, PHRASE)).rejects.toThrow(/incomplète/);
  });

  it('phrase secrète : absente ou trop courte à la création', () => {
    expect(() => m.phraseSecrete({})).toThrow(/DIANE_SAUVEGARDE_PHRASE/);
    expect(() => m.phraseSecrete({ DIANE_SAUVEGARDE_PHRASE: 'court' }, { creation: true })).toThrow(/16/);
    expect(m.phraseSecrete({ DIANE_SAUVEGARDE_PHRASE: 'court' })).toBe('court');
  });
});
