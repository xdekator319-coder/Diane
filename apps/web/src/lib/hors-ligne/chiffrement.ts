/**
 * Chiffrement local AES-GCM 256 (WebCrypto) de la file de téléversement hors-ligne (ARCHITECTURE §7).
 *
 * - La clé est générée NON EXTRACTIBLE (`extractable: false`) : son contenu ne peut jamais être lu par
 *   du JavaScript, seulement utilisé. Elle est persistée telle quelle dans IndexedDB (un `CryptoKey`
 *   est clonable) — elle ne quitte donc jamais l'appareil et n'est utilisable que par cette origine.
 * - IV aléatoire de 96 bits par chiffrement ; données additionnelles authentifiées (AAD) liant le
 *   contenu à son contexte (dossier/document) : un contenu déplacé vers une autre entrée est rejeté.
 * - Limite : la protection vaut contre la lecture du stockage brut (copie de disque, autre logiciel) ;
 *   pas contre un script exécuté dans l'application elle-même. Voir docs/SECURITE.md.
 */
import { createStore, del, get, set, type UseStore } from 'idb-keyval';

const LONGUEUR_IV = 12;
const NOM_CLE = 'file-televersement';

let magasinCles: UseStore | undefined;
function magasin(): UseStore {
  magasinCles ??= createStore('diane-cles', 'cles');
  return magasinCles;
}

/** Génère une clé AES-GCM 256 non extractible. */
export function genererCle(): Promise<CryptoKey> {
  return crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

let clePromesse: Promise<CryptoKey> | undefined;

/** Clé de l'appareil (créée et persistée au premier usage). */
export function obtenirCle(): Promise<CryptoKey> {
  clePromesse ??= (async () => {
    const existante = await get<CryptoKey>(NOM_CLE, magasin());
    if (existante) return existante;
    const cle = await genererCle();
    await set(NOM_CLE, cle, magasin());
    return cle;
  })().catch((e: unknown) => {
    clePromesse = undefined;
    throw e;
  });
  return clePromesse;
}

/** Supprime la clé de l'appareil (déconnexion) : tout contenu chiffré restant devient illisible. */
export async function oublierCle(): Promise<void> {
  clePromesse = undefined;
  await del(NOM_CLE, magasin());
}

/** Contenu chiffré. */
export interface Chiffre {
  iv: Uint8Array;
  donnees: ArrayBuffer;
}

const encodeur = new TextEncoder();

/** Chiffre `contenu` ; `contexte` (AAD) doit être fourni à l'identique au déchiffrement. */
export async function chiffrer(cle: CryptoKey, contenu: ArrayBuffer, contexte: string): Promise<Chiffre> {
  const iv = crypto.getRandomValues(new Uint8Array(LONGUEUR_IV));
  const donnees = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: encodeur.encode(contexte) },
    cle,
    contenu,
  );
  return { iv, donnees };
}

/** Déchiffre ; lève une erreur si le contenu, l'IV ou le contexte ont été altérés. */
export async function dechiffrer(cle: CryptoKey, chiffre: Chiffre, contexte: string): Promise<ArrayBuffer> {
  return crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: chiffre.iv as Uint8Array<ArrayBuffer>, additionalData: encodeur.encode(contexte) },
    cle,
    chiffre.donnees,
  );
}
