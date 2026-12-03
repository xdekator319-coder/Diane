/**
 * Lecture et écriture d'objets R2 par la CLI `wrangler` déjà présente dans le dépôt (aucune clé S3 à créer).
 * wrangler ne sait pas lister les objets d'un seau : les clés sont déduites des métadonnées Firestore
 * (`dossiers/{dossierId}/documents/{documentId}` portant un champ `fichier` → clé `dossiers/{dossierId}/{documentId}`,
 * voir `cleR2Fichier` dans packages/shared/src/api.ts). Un objet orphelin (sans métadonnées) n'est donc pas sauvegardé.
 *
 * Distant : `wrangler login` préalable ou CLOUDFLARE_API_TOKEN (droit « R2 : lecture » pour sauvegarder,
 * « R2 : écriture » pour restaurer). Local (émulation) : `--local`, avec un répertoire de persistance facultatif.
 */
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';

import { RACINE_DEPOT } from './charger-ts.mjs';

const require = createRequire(import.meta.url);
const WRANGLER = path.join(path.dirname(require.resolve('wrangler/package.json')), 'bin', 'wrangler.js');
const RE_DOCUMENT = /^dossiers\/([^/]+)\/documents\/([^/]+)$/;

/** Clé R2 d'un document Firestore brut, ou `null` s'il ne porte pas de fichier. */
export function cleR2DuDocument(chemin, champs) {
  const m = RE_DOCUMENT.exec(chemin);
  if (!m || !champs?.fichier?.mapValue) return null;
  const mime = champs.fichier.mapValue.fields?.mime?.stringValue;
  return { cle: `dossiers/${m[1]}/${m[2]}`, mime: typeof mime === 'string' ? mime : undefined };
}

function executer(args, entree) {
  return new Promise((ok, ko) => {
    const p = spawn(process.execPath, [WRANGLER, ...args], {
      cwd: path.join(RACINE_DEPOT, 'apps', 'api'),
      env: { ...process.env, WRANGLER_SEND_METRICS: 'false' },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const sortie = [];
    const erreurs = [];
    p.stdout.on('data', (m) => sortie.push(m));
    p.stderr.on('data', (m) => erreurs.push(m));
    p.on('error', ko);
    p.on('close', (code) => {
      if (code === 0) ok(Buffer.concat(sortie));
      else {
        const texte = Buffer.concat(erreurs).toString('utf8').trim().split('\n').slice(-3).join(' ');
        ko(new Error(`wrangler a échoué (code ${code}) : ${texte}`));
      }
    });
    p.stdin.end(entree ?? undefined);
  });
}

function options({ local, persistance }) {
  return local ? ['--local', ...(persistance ? ['--persist-to', persistance] : [])] : ['--remote'];
}

export function lireObjet(seau, cle, o) {
  return executer(['r2', 'object', 'get', `${seau}/${cle}`, '--pipe', ...options(o)]);
}

export async function ecrireObjet(seau, cle, octets, { mime, ...o }) {
  await executer(
    [
      'r2',
      'object',
      'put',
      `${seau}/${cle}`,
      '--pipe',
      ...(mime ? ['--content-type', mime] : []),
      ...options(o),
    ],
    octets,
  );
}
