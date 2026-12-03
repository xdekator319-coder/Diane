/**
 * Jeton d'accès OAuth 2.0 du compte de service (flux « JWT bearer », RFC 7523).
 *
 * Le JWT est signé en RS256 avec WebCrypto (via `jose`), échangé contre un jeton d'accès,
 * puis mis en cache en mémoire (par isolat) jusqu'à 5 minutes avant son expiration.
 * Aucune dépendance propre à Workers : réutilisé tel quel par les scripts Node (`scripts/`).
 *
 * ⚠ Syntaxe TypeScript « effaçable » uniquement (pas d'enum ni de propriétés de paramètre) :
 * ce module est chargé directement par Node (suppression des types) dans les scripts.
 */
import { importPKCS8, SignJWT, type CryptoKey } from 'jose';

export const PORTEES_GOOGLE = [
  'https://www.googleapis.com/auth/datastore',
  'https://www.googleapis.com/auth/identitytoolkit',
  'https://www.googleapis.com/auth/firebase',
] as const;

const URL_JETON = 'https://oauth2.googleapis.com/token';

export interface CompteService {
  client_email: string;
  private_key: string;
  project_id?: string;
  token_uri?: string;
}

/** Analyse le JSON du compte de service (sans jamais journaliser son contenu). */
export function analyserCompteService(json: string | undefined): CompteService {
  if (!json) throw new Error('Secret FIREBASE_SERVICE_ACCOUNT absent.');
  let v: unknown;
  try {
    v = JSON.parse(json);
  } catch {
    throw new Error('Secret FIREBASE_SERVICE_ACCOUNT illisible (JSON invalide).');
  }
  const o = v as Partial<CompteService>;
  if (typeof o.client_email !== 'string' || typeof o.private_key !== 'string') {
    throw new Error('Secret FIREBASE_SERVICE_ACCOUNT incomplet (client_email, private_key).');
  }
  return {
    client_email: o.client_email,
    private_key: o.private_key,
    project_id: o.project_id,
    token_uri: o.token_uri,
  };
}

interface EntreeCache {
  jeton: string;
  expireA: number;
}

const cacheJetons = new Map<string, EntreeCache>();
const cacheCles = new Map<string, Promise<CryptoKey>>();
const enCours = new Map<string, Promise<string>>();

/** Vide les caches (tests). */
export function viderCacheGoogle(): void {
  cacheJetons.clear();
  cacheCles.clear();
  enCours.clear();
}

function cleDeSignature(compte: CompteService): Promise<CryptoKey> {
  let p = cacheCles.get(compte.client_email);
  if (!p) {
    p = importPKCS8(compte.private_key.replace(/\\n/g, '\n'), 'RS256');
    cacheCles.set(compte.client_email, p);
    p.catch(() => cacheCles.delete(compte.client_email));
  }
  return p;
}

async function demanderJeton(compte: CompteService, portees: readonly string[]): Promise<EntreeCache> {
  const cle = await cleDeSignature(compte);
  const maintenant = Math.floor(Date.now() / 1000);
  const assertion = await new SignJWT({ scope: portees.join(' ') })
    .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
    .setIssuer(compte.client_email)
    .setSubject(compte.client_email)
    .setAudience(URL_JETON)
    .setIssuedAt(maintenant)
    .setExpirationTime(maintenant + 3600)
    .sign(cle);

  const rep = await fetch(URL_JETON, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }).toString(),
  });
  if (!rep.ok) {
    // Le corps d'erreur OAuth ne contient pas de secret, mais on n'en garde que le code.
    let code = String(rep.status);
    try {
      const e = (await rep.json()) as { error?: string };
      if (e.error) code += ` ${e.error}`;
    } catch {
      /* ignoré */
    }
    throw new Error(`Échec de l'obtention du jeton d'accès Google (${code}).`);
  }
  const corps = (await rep.json()) as { access_token?: string; expires_in?: number };
  if (!corps.access_token) throw new Error('Réponse OAuth sans access_token.');
  const duree = typeof corps.expires_in === 'number' ? corps.expires_in : 3600;
  return { jeton: corps.access_token, expireA: Date.now() + duree * 1000 };
}

/** Marge avant expiration au-delà de laquelle un jeton en cache est renouvelé. */
const MARGE_MS = 5 * 60 * 1000;

/** Jeton d'accès du compte de service (mis en cache). */
export async function jetonAccesGoogle(
  compte: CompteService,
  portees: readonly string[] = PORTEES_GOOGLE,
): Promise<string> {
  const cle = `${compte.client_email}|${portees.join(' ')}`;
  const c = cacheJetons.get(cle);
  if (c && c.expireA - MARGE_MS > Date.now()) return c.jeton;
  let p = enCours.get(cle);
  if (!p) {
    p = demanderJeton(compte, portees).then((e) => {
      cacheJetons.set(cle, e);
      return e.jeton;
    });
    enCours.set(cle, p);
    p.finally(() => enCours.delete(cle)).catch(() => undefined);
  }
  return p;
}
