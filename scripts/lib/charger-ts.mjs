/**
 * Permet aux scripts Node (≥ 22.18 / 24, suppression des types native) d'importer directement le code
 * TypeScript du dépôt (`apps/api/src/lib/*.ts`, `@diane/shared`) sans étape de compilation :
 * - `@diane/shared` → packages/shared/src/index.ts ;
 * - imports relatifs sans extension depuis un fichier .ts → `.ts` ou `/index.ts`.
 *
 * À importer EN PREMIER, puis charger les modules TypeScript par `await import(...)`.
 */
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const RACINE_DEPOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const PARTAGE = pathToFileURL(path.join(RACINE_DEPOT, 'packages', 'shared', 'src', 'index.ts')).href;

registerHooks({
  resolve(specifier, context, suivant) {
    if (specifier === '@diane/shared')
      return { url: PARTAGE, shortCircuit: true, format: 'module-typescript' };
    if (
      (specifier.startsWith('./') || specifier.startsWith('../')) &&
      context.parentURL?.endsWith('.ts') &&
      !path.extname(specifier)
    ) {
      const base = new URL(specifier, context.parentURL).href;
      for (const suffixe of ['.ts', '/index.ts']) {
        const url = `${base}${suffixe}`;
        if (existsSync(fileURLToPath(url))) return { url, shortCircuit: true, format: 'module-typescript' };
      }
    }
    return suivant(specifier, context);
  },
});

/** Chemin absolu d'un module du dépôt, en URL importable. */
export const cheminModule = (...segments) => pathToFileURL(path.join(RACINE_DEPOT, ...segments)).href;
