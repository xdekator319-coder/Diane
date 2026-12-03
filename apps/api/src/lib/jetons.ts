/**
 * Vérification des jetons d'identité Firebase (Identity Platform) avec `jose`.
 *
 * - signature RS256 imposée, clés publiques JWKS de `securetoken@system.gserviceaccount.com` (mises en cache) ;
 * - `iss` = https://securetoken.google.com/{projet}, `aud` = {projet}, `exp`, `iat`, `auth_time` cohérents,
 *   `sub` non vide (≤ 128 caractères).
 *
 * Mode émulateur (jetons non signés de l'émulateur Auth) : accepté UNIQUEMENT si `environnement === 'dev'`
 * ET si l'émulateur est explicitement configuré. Jamais en production.
 */
import {
  createRemoteJWKSet,
  customFetch,
  decodeJwt,
  jwtVerify,
  type JWTPayload,
  type JWTVerifyGetKey,
} from 'jose';

export const URL_JWKS_SECURETOKEN =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

/** Tolérance d'horloge (secondes). */
const TOLERANCE_S = 5;

export interface JetonFirebaseVerifie {
  uid: string;
  courriel: string | null;
  /** Custom claim `role` (peut être absent ou obsolète). */
  role: string | null;
  /** `firebase.sign_in_second_factor` (« totp » si la session a été validée par TOTP). */
  secondFacteur: string | null;
  /** `firebase.sign_in_provider`. */
  fournisseur: string | null;
  /** Secondes epoch de l'authentification. */
  authTime: number;
  /** Claim `email_verified`. */
  courrielVerifie: boolean;
  revendications: JWTPayload;
}

export class ErreurJeton extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ErreurJeton';
  }
}

let jwksParDefaut: JWTVerifyGetKey | null = null;
function jwks(): JWTVerifyGetKey {
  jwksParDefaut ??= createRemoteJWKSet(new URL(URL_JWKS_SECURETOKEN), {
    cooldownDuration: 30_000,
    cacheMaxAge: 6 * 3600_000,
    // Toujours le `fetch` global courant (permet la simulation en test).
    [customFetch]: (url: string, init: RequestInit) => fetch(url, init),
  });
  return jwksParDefaut;
}

export interface OptionsVerification {
  projectId: string;
  environnement: 'production' | 'dev' | string;
  /** Vrai si l'émulateur Auth est configuré (ignoré hors `dev`). */
  emulateur?: boolean;
  /** Clés de vérification (tests). Défaut : JWKS distant de Google. */
  cles?: JWTVerifyGetKey;
}

function extraire(p: JWTPayload): JetonFirebaseVerifie {
  const sub = p.sub;
  if (typeof sub !== 'string' || sub.length === 0 || sub.length > 128) {
    throw new ErreurJeton('Sujet du jeton invalide.');
  }
  const maintenant = Math.floor(Date.now() / 1000);
  const authTime = typeof p.auth_time === 'number' ? p.auth_time : NaN;
  if (!Number.isFinite(authTime) || authTime > maintenant + TOLERANCE_S) {
    throw new ErreurJeton('Date d’authentification invalide.');
  }
  if (typeof p.iat !== 'number' || p.iat > maintenant + TOLERANCE_S) {
    throw new ErreurJeton('Date d’émission invalide.');
  }
  const firebase = (p.firebase ?? {}) as { sign_in_second_factor?: unknown; sign_in_provider?: unknown };
  return {
    uid: sub,
    courriel: typeof p.email === 'string' ? p.email : null,
    role: typeof p.role === 'string' ? p.role : null,
    secondFacteur: typeof firebase.sign_in_second_factor === 'string' ? firebase.sign_in_second_factor : null,
    fournisseur: typeof firebase.sign_in_provider === 'string' ? firebase.sign_in_provider : null,
    authTime,
    courrielVerifie: p.email_verified === true,
    revendications: p,
  };
}

/** Vérifie un jeton d'identité Firebase. Lève `ErreurJeton` s'il est invalide. */
export async function verifierJetonFirebase(
  jeton: string,
  o: OptionsVerification,
): Promise<JetonFirebaseVerifie> {
  if (!jeton || jeton.length > 8192) throw new ErreurJeton('Jeton absent ou trop long.');
  const issuer = `https://securetoken.google.com/${o.projectId}`;

  if (o.emulateur && o.environnement === 'dev') {
    // Jetons de l'émulateur : non signés (alg « none »). Revendications vérifiées quand même.
    let p: JWTPayload;
    try {
      p = decodeJwt(jeton);
    } catch {
      throw new ErreurJeton('Jeton illisible.');
    }
    const maintenant = Math.floor(Date.now() / 1000);
    if (p.iss !== issuer || p.aud !== o.projectId) throw new ErreurJeton('Émetteur ou audience invalide.');
    if (typeof p.exp !== 'number' || p.exp < maintenant - TOLERANCE_S) throw new ErreurJeton('Jeton expiré.');
    return extraire(p);
  }

  try {
    const { payload } = await jwtVerify(jeton, o.cles ?? jwks(), {
      algorithms: ['RS256'],
      issuer,
      audience: o.projectId,
      clockTolerance: TOLERANCE_S,
      requiredClaims: ['exp', 'iat', 'sub', 'auth_time'],
    });
    return extraire(payload);
  } catch (e) {
    if (e instanceof ErreurJeton) throw e;
    throw new ErreurJeton('Jeton invalide.');
  }
}
