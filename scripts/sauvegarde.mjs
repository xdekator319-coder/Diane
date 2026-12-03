#!/usr/bin/env node
/**
 * Sauvegarde complète de Firestore (toutes les collections et sous-collections, par pages) dans un fichier
 * local horodaté : JSONL compressé (gzip) puis chiffré en AES-256-GCM avec une clé dérivée par scrypt
 * d'une phrase secrète lue dans DIANE_SAUVEGARDE_PHRASE (jamais en argument : elle resterait dans
 * l'historique du terminal). Procédure complète : docs/DEPLOIEMENT.md, « Sauvegarde et reprise ».
 *
 *   GOOGLE_APPLICATION_CREDENTIALS=/chemin/compte-sauvegarde.json DIANE_SAUVEGARDE_PHRASE=… \
 *     node scripts/sauvegarde.mjs [--sortie <répertoire>] [--avec-fichiers]
 *
 * Options :
 *   --projet <id>          défaut : project_id du compte de service (obligatoire avec l'émulateur)
 *   --sortie <répertoire>  défaut : ~/diane-sauvegardes — refusé à l'intérieur du dépôt git
 *   --avec-fichiers        inclut les fichiers R2 des pièces (via `wrangler r2 object get`)
 *   --seau <nom>           seau R2 (défaut : diane-documents)
 *   --r2-local [--r2-persistance <dir>]   R2 local de wrangler (essais) au lieu du seau distant
 *   --parcours recursif    force le parcours par listCollectionIds (repli automatique sinon)
 *
 * Coût : une lecture Firestore par document (≈ un recalcul complet des statistiques) — une fois par
 * semaine suffit sur le palier gratuit. Émulateur : FIRESTORE_EMULATOR_HOST + --projet.
 * N'affiche jamais de donnée de dossier, de secret ni la phrase secrète.
 */
import { mkdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';

import { ecrireArchive, phraseSecrete } from './lib/archive-chiffree.mjs';
import { RACINE_DEPOT } from './lib/charger-ts.mjs';
import { connecter } from './lib/firestore-brut.mjs';
import { cleR2DuDocument, lireObjet } from './lib/r2-wrangler.mjs';

const arreter = (m) => {
  console.error(`Erreur : ${m}`);
  process.exit(1);
};

let o;
try {
  ({ values: o } = parseArgs({
    options: {
      projet: { type: 'string' },
      sortie: { type: 'string' },
      'avec-fichiers': { type: 'boolean', default: false },
      seau: { type: 'string', default: 'diane-documents' },
      'r2-local': { type: 'boolean', default: false },
      'r2-persistance': { type: 'string' },
      parcours: { type: 'string', default: 'requete' },
      aide: { type: 'boolean', short: 'h', default: false },
    },
  }));
} catch (e) {
  arreter(e.message);
}
if (o.aide) {
  console.log(
    'Usage : node scripts/sauvegarde.mjs [--projet <id>] [--sortie <dir>] [--avec-fichiers] (voir l’en-tête du script)',
  );
  process.exit(0);
}
if (!['requete', 'recursif'].includes(o.parcours)) arreter('--parcours vaut « requete » ou « recursif ».');

let phrase;
let db;
try {
  phrase = phraseSecrete(process.env, { creation: true });
  db = connecter({ projet: o.projet });
} catch (e) {
  arreter(e.message);
}

const sortie = path.resolve(o.sortie ?? path.join(homedir(), 'diane-sauvegardes'));
const relatif = path.relative(RACINE_DEPOT, sortie);
if (!relatif.startsWith('..') && !path.isAbsolute(relatif)) {
  arreter('le répertoire de sortie est dans le dépôt git : choisissez un répertoire extérieur (--sortie).');
}
await mkdir(sortie, { recursive: true, mode: 0o700 });

const date = new Date();
const horodatage = date
  .toISOString()
  .replace(/[-:]/g, '')
  .replace(/\.\d+Z$/, 'Z');
const fichier = path.join(sortie, `diane-${db.projet}-${horodatage}.sauvegarde`);
const r2 = { local: o['r2-local'], persistance: o['r2-persistance'] };

console.log(`Sauvegarde du projet ${db.projet}${db.emulateur ? ' (émulateur)' : ''}…`);
const bilan = { documents: 0, fichiers: 0, collections: new Set() };
const cles = [];

async function* lignes() {
  yield {
    type: 'entete',
    outil: 'diane-sauvegarde',
    version: 1,
    projet: db.projet,
    date: date.toISOString(),
  };
  for await (const d of db.documents({ parcours: o.parcours })) {
    bilan.documents++;
    bilan.collections.add(d.chemin.split('/')[0]);
    if (bilan.documents % 1000 === 0) console.log(`  ${bilan.documents} documents…`);
    if (o['avec-fichiers']) {
      const r = cleR2DuDocument(d.chemin, d.champs);
      if (r) cles.push(r);
    }
    yield { type: 'document', ...d };
  }
  for (const { cle, mime } of cles) {
    let octets;
    try {
      octets = await lireObjet(o.seau, cle, r2);
    } catch (e) {
      console.warn(`  Fichier non sauvegardé (${cle}) : ${e.message}`);
      bilan.manquants = (bilan.manquants ?? 0) + 1;
      continue;
    }
    bilan.fichiers++;
    yield { type: 'fichier', cle, mime, taille: octets.length, contenu: octets.toString('base64') };
  }
  yield { type: 'fin', documents: bilan.documents, fichiers: bilan.fichiers };
}

try {
  const { octets } = await ecrireArchive(fichier, {
    phrase,
    entete: { projet: db.projet, date: date.toISOString() },
    lignes: lignes(),
  });
  console.log(
    `Terminé : ${bilan.documents} documents (${bilan.collections.size} collections racines)` +
      `${o['avec-fichiers'] ? `, ${bilan.fichiers} fichiers R2` : ''} → ${fichier} (${(octets / 1e6).toFixed(1)} Mo).`,
  );
  if (bilan.manquants) {
    console.warn(
      `Attention : ${bilan.manquants} fichier(s) R2 introuvable(s) ou illisible(s) — voir ci-dessus.`,
    );
    process.exitCode = 2;
  }
  console.log('Copiez ce fichier sur un support hors ligne ; conservez la phrase secrète séparément.');
} catch (e) {
  arreter(`sauvegarde interrompue (aucun fichier conservé) : ${e.message}`);
}
