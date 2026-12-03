import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    // Les tests partagent un seul émulateur : exécution séquentielle.
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 30_000,
    // N'affiche que le décompte des assertions par fichier ; les refus attendus journalisés par le SDK
    // (PERMISSION_DENIED) sont du bruit.
    silent: false,
    onConsoleLog: (log) => log.startsWith('[assertions]'),
  },
});
