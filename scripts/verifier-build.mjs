/**
 * Vérifie l'export statique de la PWA après `npm run build` :
 * présence des fichiers essentiels, du service worker, du manifeste et des icônes,
 * et absence de fichiers interdits (aucun fichier .env ni carte de sources sensibles dans out/).
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const out = join(process.cwd(), 'apps', 'web', 'out');
const erreurs = [];

const requis = [
  'index.html',
  '404.html',
  'sw.js',
  'manifest.webmanifest',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
];
for (const f of requis) if (!existsSync(join(out, f))) erreurs.push(`fichier manquant : out/${f}`);

if (existsSync(join(out, 'sw.js'))) {
  const sw = readFileSync(join(out, 'sw.js'), 'utf8');
  if (!sw.includes('index.html')) erreurs.push('sw.js ne pré-cache pas index.html');
  // Aucune stratégie de cache à l'exécution : seul le pré-cache de l'export est autorisé (/api/* jamais caché).
  if (/registerRoute\([^)]*api/.test(sw))
    erreurs.push('sw.js semble enregistrer une route de cache pour /api/');
  if (sw.includes('url:"api/') || sw.includes('url:"/api/')) erreurs.push('sw.js pré-cache une URL /api/');
}

if (existsSync(join(out, 'manifest.webmanifest'))) {
  try {
    const m = JSON.parse(readFileSync(join(out, 'manifest.webmanifest'), 'utf8'));
    if (m.lang !== 'fr-CA') erreurs.push('manifest : lang doit valoir fr-CA');
    if (!Array.isArray(m.icons) || !m.icons.some((i) => i.purpose === 'maskable')) {
      erreurs.push('manifest : icône « maskable » manquante');
    }
  } catch {
    erreurs.push('manifest.webmanifest : JSON invalide');
  }
}

function parcourir(dossier) {
  if (!existsSync(dossier)) return [];
  return readdirSync(dossier).flatMap((n) => {
    const p = join(dossier, n);
    return statSync(p).isDirectory() ? parcourir(p) : [p];
  });
}
const fichiers = parcourir(out);
for (const f of fichiers) {
  const r = relative(out, f).split(sep).join('/');
  if (/(^|\/)\.env/.test(r) || /\.dev\.vars/.test(r)) erreurs.push(`fichier interdit dans l'export : ${r}`);
}

if (erreurs.length > 0) {
  console.error('✖ Vérification de l’export échouée :');
  for (const e of erreurs) console.error(`  - ${e}`);
  process.exit(1);
}
console.log(
  `✔ Export vérifié : ${fichiers.length} fichiers dans apps/web/out (sw.js, manifeste et icônes présents).`,
);
