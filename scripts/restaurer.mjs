#!/usr/bin/env node
/**
 * Restaure une sauvegarde produite par scripts/sauvegarde.mjs dans un projet Firestore (ou l'émulateur).
 *
 *   GOOGLE_APPLICATION_CREDENTIALS=/chemin/compte.json DIANE_SAUVEGARDE_PHRASE=… \
 *     node scripts/restaurer.mjs <fichier.sauvegarde> --projet <id> --oui [--avec-fichiers]
 *
 * Garde-fous :
 *   - l'archive est d'abord lue ENTIÈREMENT et authentifiée (phrase secrète, intégrité) : rien n'est
 *     écrit si elle est altérée, tronquée ou si la phrase est fausse ;
 *   - hors émulateur, `--oui` est obligatoire ;
 *   - la base cible doit être VIDE ; `--forcer` écrit malgré tout (les documents de la sauvegarde
 *     remplacent ceux de même chemin ; les autres documents de la base sont conservés tels quels).
 *
 * Options : --verifier-seulement (test de restauration à blanc : authentifie et compte, n'écrit rien),
 * --avec-fichiers (réécrit aussi les objets R2 présents dans l'archive), --seau <nom>, --r2-local,
 * --r2-persistance <dir>. Les horodatages techniques createTime/updateTime ne peuvent pas être restaurés
 * (les champs métier creeLe/modifieLe le sont). Les comptes Firebase Authentication ne font pas partie
 * de la sauvegarde (voir docs/DEPLOIEMENT.md).
 */
import { parseArgs } from 'node:util';

import { lireArchive, phraseSecrete, verifierArchive } from './lib/archive-chiffree.mjs';
import { connecter } from './lib/firestore-brut.mjs';
import { ecrireObjet } from './lib/r2-wrangler.mjs';

const arreter = (m) => {
  console.error(`Erreur : ${m}`);
  process.exit(1);
};

let o;
let positionnels;
try {
  ({ values: o, positionals: positionnels } = parseArgs({
    allowPositionals: true,
    options: {
      projet: { type: 'string' },
      oui: { type: 'boolean', default: false },
      forcer: { type: 'boolean', default: false },
      'verifier-seulement': { type: 'boolean', default: false },
      'avec-fichiers': { type: 'boolean', default: false },
      seau: { type: 'string', default: 'diane-documents' },
      'r2-local': { type: 'boolean', default: false },
      'r2-persistance': { type: 'string' },
      aide: { type: 'boolean', short: 'h', default: false },
    },
  }));
} catch (e) {
  arreter(e.message);
}
if (o.aide || positionnels.length !== 1) {
  console.log(
    'Usage : node scripts/restaurer.mjs <fichier.sauvegarde> [--projet <id>] [--oui] [--forcer] [--verifier-seulement] [--avec-fichiers]',
  );
  process.exit(o.aide ? 0 : 1);
}
const fichier = positionnels[0];

let phrase;
try {
  phrase = phraseSecrete(process.env);
} catch (e) {
  arreter(e.message);
}

// 1. Lecture complète et authentification, avant toute connexion en écriture.
let verif;
try {
  verif = await verifierArchive(fichier, phrase);
} catch (e) {
  arreter(e.message);
}
const nbDocs = verif.decompte.document ?? 0;
const nbFichiers = verif.decompte.fichier ?? 0;
console.log(
  `Sauvegarde authentique : projet source ${verif.entete.projet}, ${verif.entete.date}, ` +
    `${nbDocs} documents, ${nbFichiers} fichiers R2.`,
);
if (o['verifier-seulement']) {
  console.log('Vérification seule : aucune écriture.');
  process.exit(0);
}

let db;
try {
  db = connecter({ projet: o.projet });
} catch (e) {
  arreter(e.message);
}
if (!db.emulateur && !o.oui) {
  arreter(`base réelle (${db.projet}) : ajoutez --oui pour confirmer la restauration.`);
}
if (o['avec-fichiers'] && !nbFichiers)
  console.warn('Attention : cette sauvegarde ne contient aucun fichier R2.');

// 2. Base cible vide, sauf --forcer.
if (!(await db.estVide())) {
  if (!o.forcer) {
    arreter(
      `la base cible (${db.projet}) n’est pas vide. Restaurez dans un projet vide, ou ajoutez --forcer ` +
        '(les documents de même chemin seront remplacés, les autres conservés).',
    );
  }
  console.warn('Base cible non vide : --forcer, les documents de même chemin seront remplacés.');
}

// 3. Documents.
console.log(`Restauration dans ${db.projet}${db.emulateur ? ' (émulateur)' : ''}…`);
// Les références Firestore (referenceValue) désignent le projet source : elles sont réécrites vers la cible.
const prefixeSource = `projects/${verif.entete.projet}/databases/`;
const prefixeCible = `projects/${db.projet}/databases/`;
const reecrire = (v) => {
  if (Array.isArray(v)) return v.map(reecrire);
  if (!v || typeof v !== 'object') return v;
  if (typeof v.referenceValue === 'string' && v.referenceValue.startsWith(prefixeSource)) {
    return { referenceValue: prefixeCible + v.referenceValue.slice(prefixeSource.length) };
  }
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, reecrire(x)]));
};
async function* documents() {
  for await (const l of lireArchive(fichier, phrase)) {
    if (l.type === 'document')
      yield prefixeSource === prefixeCible ? l : { ...l, champs: reecrire(l.champs) };
  }
}
try {
  const n = await db.ecrire(documents(), {
    ecraser: o.forcer,
    surLot: (t) => {
      if (t % 1000 < 200) console.log(`  ${t} / ${nbDocs} documents…`);
    },
  });
  console.log(`${n} documents restaurés.`);
} catch (e) {
  arreter(
    `restauration interrompue : ${e.message}\nLes lots déjà validés restent écrits ; relancez avec --forcer pour terminer.`,
  );
}

// 4. Fichiers R2.
if (o['avec-fichiers'] && nbFichiers) {
  const r2 = { local: o['r2-local'], persistance: o['r2-persistance'] };
  if (!r2.local && !o.oui) arreter('seau R2 distant : --oui est obligatoire.');
  let n = 0;
  let echecs = 0;
  for await (const l of lireArchive(fichier, phrase)) {
    if (l.type !== 'fichier') continue;
    const octets = Buffer.from(l.contenu, 'base64');
    if (octets.length !== l.taille) {
      console.warn(`  Taille incohérente, ignoré : ${l.cle}`);
      echecs++;
      continue;
    }
    try {
      await ecrireObjet(o.seau, l.cle, octets, { mime: l.mime, ...r2 });
      n++;
    } catch (e) {
      console.warn(`  Échec pour ${l.cle} : ${e.message}`);
      echecs++;
    }
  }
  console.log(`${n} fichiers R2 restaurés${echecs ? `, ${echecs} échec(s)` : ''}.`);
  if (echecs) process.exitCode = 2;
}
console.log('Ensuite : vérifier un échantillon de dossiers dans l’application (voir docs/DEPLOIEMENT.md).');
