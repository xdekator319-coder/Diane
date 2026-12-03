#!/usr/bin/env node
/**
 * Export statique de Next.js : les segments RSC préchargés sont écrits en répertoires imbriqués
 * (`route/__next.<groupe>/<segment>/__PAGE__.txt`) alors que le client les demande à plat
 * (`route/__next.<groupe>.<segment>.__PAGE__.txt`). Sans copie à plat, chaque préchargement de lien
 * répond 404 et la navigation retombe sur un chargement complet de la page.
 *
 * Ce script ajoute, pour chaque fichier imbriqué, sa copie à plat (les « / » deviennent des « . »).
 */
import { copyFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const sortie = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'out');
if (!existsSync(sortie)) {
  console.error('✖ apps/web/out est absent : lancez `next build` d’abord.');
  process.exit(1);
}

let copies = 0;

/** Copie à plat tous les fichiers situés sous un répertoire `__next.*`. */
function aplatir(racineSegment, courant) {
  for (const nom of readdirSync(courant)) {
    const chemin = join(courant, nom);
    if (statSync(chemin).isDirectory()) {
      aplatir(racineSegment, chemin);
      continue;
    }
    const suffixe = relative(racineSegment, chemin).split(sep).join('.');
    const cible = `${racineSegment}.${suffixe}`;
    if (!existsSync(cible)) {
      copyFileSync(chemin, cible);
      copies += 1;
    }
  }
}

function parcourir(repertoire) {
  for (const nom of readdirSync(repertoire)) {
    const chemin = join(repertoire, nom);
    if (!statSync(chemin).isDirectory()) continue;
    if (nom.startsWith('__next.')) aplatir(chemin, chemin);
    else if (nom !== '_next') parcourir(chemin);
  }
}

parcourir(sortie);
console.log(`✔ Segments RSC aplatis : ${copies} copie(s).`);
