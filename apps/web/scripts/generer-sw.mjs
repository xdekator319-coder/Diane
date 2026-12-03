/**
 * Génère le service worker (Workbox `generateSW`) après `next build` (export statique dans `out/`).
 *
 * - pré-cache de tout l'export statique (html, js, css, txt, woff2, png, svg, webmanifest, ico) ;
 * - les paramètres de requête sont ignorés pour retrouver la page pré-cachée (`/dossiers/fiche/?id=…`) ;
 * - `/api/*` n'est JAMAIS mis en cache ni servi par le repli de navigation ;
 * - `skipWaiting: false` : la nouvelle version attend l'accord de l'utilisateur (message SKIP_WAITING) ;
 * - `clientsClaim: true`, nettoyage des anciens caches.
 */
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateSW } from 'workbox-build';

const racineWeb = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(racineWeb, 'out');

if (!existsSync(join(out, 'index.html'))) {
  console.error('✖ out/index.html introuvable : lancez `next build` (output: export) avant ce script.');
  process.exit(1);
}

const repli = existsSync(join(out, '404.html')) ? '/404.html' : '/index.html';

const { count, size, warnings } = await generateSW({
  mode: 'production',
  globDirectory: out,
  globPatterns: ['**/*.{html,js,css,txt,woff2,png,svg,webmanifest,ico}'],
  globIgnores: ['sw.js', 'sw.js.map', 'workbox-*.js', 'workbox-*.js.map', '**/__next.*/**/*'],
  swDest: join(out, 'sw.js'),
  inlineWorkboxRuntime: true,
  sourcemap: false,
  maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
  // Fichiers déjà empreintés par Next : pas de paramètre de révision supplémentaire.
  dontCacheBustURLsMatching: /^_next\/static\//,
  directoryIndex: 'index.html',
  ignoreURLParametersMatching: [/.*/],
  navigateFallback: repli,
  navigateFallbackDenylist: [/^\/api\//],
  skipWaiting: false,
  clientsClaim: true,
  cleanupOutdatedCaches: true,
  // Aucune mise en cache à l'exécution : /api/* passe toujours par le réseau.
  runtimeCaching: [],
});

for (const w of warnings) console.warn(`⚠ ${w}`);
console.log(`✔ out/sw.js généré : ${count} fichiers pré-cachés (${(size / 1024 / 1024).toFixed(2)} Mo).`);
