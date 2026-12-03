/**
 * Outils communs aux tests des règles (émulateur Firestore).
 * Les tests ne s'exécutent que si FIRESTORE_EMULATOR_HOST est défini (via `npm run test:regles`).
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';

export const ID_PROJET_TEST = 'demo-diane';
export const SOUS_EMULATEUR = !!process.env.FIRESTORE_EMULATOR_HOST;

const cheminRegles = join(dirname(fileURLToPath(import.meta.url)), '..', 'firestore.rules');

export async function creerEnvironnement(): Promise<RulesTestEnvironment> {
  const [host, port] = (process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080').split(':');
  return initializeTestEnvironment({
    projectId: ID_PROJET_TEST,
    firestore: {
      rules: readFileSync(cheminRegles, 'utf8'),
      host: host ?? '127.0.0.1',
      port: Number(port ?? 8080),
    },
  });
}
