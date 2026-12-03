/**
 * Format d'archive chiffrée des sauvegardes de Diane (scripts/sauvegarde.mjs, scripts/restaurer.mjs).
 *
 *   « DIANE-SAUVEGARDE-1\n »            signature (ASCII)
 *   { …en-tête JSON… }\n                 paramètres publics : scrypt (N, r, p, sel), iv, projet, date
 *   octets chiffrés                      AES-256-GCM de gzip(JSONL)
 *   étiquette GCM (16 octets)
 *
 * La signature et l'en-tête sont authentifiés (données associées, AAD) : toute modification, troncature
 * ou mauvaise phrase secrète fait échouer la lecture. La clé est dérivée de la phrase secrète par scrypt
 * (sel aléatoire de 16 octets par archive). La phrase secrète n'est jamais écrite ni affichée.
 *
 * Module pur Node (aucune dépendance au code TypeScript du dépôt) : testé par apps/api/test/scripts-sauvegarde.test.ts.
 */
import { createCipheriv, createDecipheriv, randomBytes, scrypt as scryptRappel } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { open, rename, rm, stat, writeFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { createGunzip, createGzip } from 'node:zlib';

const scrypt = promisify(scryptRappel);

export const SIGNATURE = 'DIANE-SAUVEGARDE-1\n';
export const VARIABLE_PHRASE = 'DIANE_SAUVEGARDE_PHRASE';
export const LONGUEUR_MIN_PHRASE = 16;
/** Paramètres scrypt par défaut : 2^17 × 8 × 128 o = 128 Mio de mémoire, environ une demi-seconde. */
export const SCRYPT_DEFAUT = Object.freeze({ N: 2 ** 17, r: 8, p: 1 });
const TAILLE_ETIQUETTE = 16;
const TAILLE_MAX_ENTETE = 64 * 1024;

/** Lit la phrase secrète dans l'environnement ; lève une erreur explicite si elle manque ou est trop courte. */
export function phraseSecrete(env = process.env, { creation = false } = {}) {
  const phrase = env[VARIABLE_PHRASE];
  if (!phrase)
    throw new Error(`la variable d’environnement ${VARIABLE_PHRASE} (phrase secrète) est absente.`);
  if (creation && [...phrase].length < LONGUEUR_MIN_PHRASE) {
    throw new Error(`la phrase secrète doit compter au moins ${LONGUEUR_MIN_PHRASE} caractères.`);
  }
  return phrase;
}

async function deriverCle(phrase, sel, { N, r, p }) {
  if (
    ![N, r, p].every(Number.isSafeInteger) ||
    N < 2 ** 14 ||
    N > 2 ** 20 ||
    r < 1 ||
    r > 32 ||
    p < 1 ||
    p > 4
  ) {
    throw new Error('paramètres scrypt hors des bornes admises.');
  }
  return scrypt(phrase.normalize('NFC'), sel, 32, { N, r, p, maxmem: 256 * N * r + 1024 * 1024 });
}

/**
 * Écrit une archive chiffrée. `lignes` : itérable (éventuellement asynchrone) d'objets JSON, un par ligne.
 * Écriture dans `<chemin>.partiel`, renommé à la fin seulement : une archive présente est une archive complète.
 */
export async function ecrireArchive(chemin, { phrase, entete = {}, lignes, scryptParams = SCRYPT_DEFAUT }) {
  const sel = randomBytes(16);
  const iv = randomBytes(12);
  const cle = await deriverCle(phrase, sel, scryptParams);
  const enteteComplet = {
    ...entete,
    format: 1,
    chiffrement: 'aes-256-gcm',
    compression: 'gzip',
    kdf: { nom: 'scrypt', ...scryptParams, sel: sel.toString('base64') },
    iv: iv.toString('base64'),
  };
  const prefixe = Buffer.from(`${SIGNATURE}${JSON.stringify(enteteComplet)}\n`, 'utf8');
  const chiffreur = createCipheriv('aes-256-gcm', cle, iv);
  chiffreur.setAAD(prefixe);

  const partiel = `${chemin}.partiel`;
  await writeFile(partiel, prefixe, { mode: 0o600 });
  try {
    async function* texte() {
      for await (const l of lignes) yield `${JSON.stringify(l)}\n`;
    }
    await pipeline(
      Readable.from(texte()),
      createGzip(),
      chiffreur,
      createWriteStream(partiel, { flags: 'a' }),
    );
    await writeFile(partiel, chiffreur.getAuthTag(), { flag: 'a' });
    await rename(partiel, chemin);
  } catch (e) {
    await rm(partiel, { force: true });
    throw e;
  }
  return { entete: enteteComplet, octets: (await stat(chemin)).size };
}

/** Lit la signature et l'en-tête public (non vérifiés tant que l'archive n'a pas été lue jusqu'au bout). */
export async function lireEntete(chemin) {
  const f = await open(chemin, 'r');
  try {
    const { bytesRead, buffer } = await f.read(Buffer.alloc(TAILLE_MAX_ENTETE), 0, TAILLE_MAX_ENTETE, 0);
    const debut = buffer.subarray(0, bytesRead);
    if (!debut.subarray(0, SIGNATURE.length).equals(Buffer.from(SIGNATURE))) {
      throw new Error('ce fichier n’est pas une sauvegarde Diane (signature absente).');
    }
    const fin = debut.indexOf(0x0a, SIGNATURE.length);
    if (fin < 0) throw new Error('en-tête de sauvegarde illisible.');
    const entete = JSON.parse(debut.subarray(SIGNATURE.length, fin).toString('utf8'));
    if (entete.format !== 1 || entete.chiffrement !== 'aes-256-gcm' || entete.kdf?.nom !== 'scrypt') {
      throw new Error('format de sauvegarde non pris en charge.');
    }
    return { entete, prefixe: Buffer.from(debut.subarray(0, fin + 1)) };
  } finally {
    await f.close();
  }
}

/**
 * Lit une archive ligne à ligne (objets JSON). ⚠ GCM n'authentifie qu'à la FIN : les lignes produites
 * avant l'échec ne sont pas encore vérifiées. Pour restaurer, lire une première fois jusqu'au bout
 * (`verifierArchive`) avant toute écriture.
 */
export async function* lireArchive(chemin, phrase) {
  const { entete, prefixe } = await lireEntete(chemin);
  const taille = (await stat(chemin)).size;
  const debutChiffre = prefixe.length;
  if (taille < debutChiffre + TAILLE_ETIQUETTE) throw new Error('sauvegarde tronquée.');
  const etiquette = Buffer.alloc(TAILLE_ETIQUETTE);
  const f = await open(chemin, 'r');
  try {
    await f.read(etiquette, 0, TAILLE_ETIQUETTE, taille - TAILLE_ETIQUETTE);
  } finally {
    await f.close();
  }
  const cle = await deriverCle(phrase, Buffer.from(entete.kdf.sel, 'base64'), entete.kdf);
  const dechiffreur = createDecipheriv('aes-256-gcm', cle, Buffer.from(entete.iv, 'base64'));
  dechiffreur.setAAD(prefixe);
  dechiffreur.setAuthTag(etiquette);

  const source =
    taille - TAILLE_ETIQUETTE > debutChiffre
      ? createReadStream(chemin, { start: debutChiffre, end: taille - TAILLE_ETIQUETTE - 1 })
      : Readable.from([]);
  const gunzip = createGunzip();
  let erreur = null;
  const noter = (e) => {
    erreur ??= e;
    gunzip.destroy(e);
  };
  source.on('error', noter);
  dechiffreur.on('error', () =>
    noter(
      new Error('authentification de la sauvegarde impossible : phrase secrète erronée ou fichier altéré.'),
    ),
  );
  source.pipe(dechiffreur).pipe(gunzip);
  const lecteur = createInterface({ input: gunzip, crlfDelay: Infinity });
  try {
    for await (const ligne of lecteur) {
      if (ligne) yield JSON.parse(ligne);
    }
  } catch (e) {
    throw erreur ?? e;
  }
  if (erreur) throw erreur;
}

/** Lit toute l'archive (vérifie l'authenticité) et renvoie l'en-tête et le décompte des lignes par type. */
export async function verifierArchive(chemin, phrase) {
  const { entete } = await lireEntete(chemin);
  const decompte = {};
  let fin = null;
  for await (const l of lireArchive(chemin, phrase)) {
    decompte[l.type] = (decompte[l.type] ?? 0) + 1;
    if (l.type === 'fin') fin = l;
  }
  if (!fin) throw new Error('sauvegarde incomplète (ligne de fin absente).');
  if ((decompte.document ?? 0) !== fin.documents || (decompte.fichier ?? 0) !== (fin.fichiers ?? 0)) {
    throw new Error('sauvegarde incohérente (décompte différent de la ligne de fin).');
  }
  return { entete, decompte, fin };
}
