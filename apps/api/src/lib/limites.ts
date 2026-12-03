/**
 * Limitation de débit des routes publiques ou coûteuses (inscription, pré-demande, Ari, réinitialisations…).
 *
 * Deux niveaux :
 * 1. Liaison « Rate Limiting » de Workers (`LIMITE_RAFALE`, facultative) : rafales à la minute, sans sous-requête,
 *    approximative et propre à chaque emplacement Cloudflare. Non déclarée par défaut dans wrangler.jsonc
 *    (disponibilité sur le palier gratuit non confirmée par la documentation) ; utilisée si présente.
 * 2. Compteurs Firestore à fenêtre fixe (`limites/{cle}`, collection inaccessible aux clients) : une seule
 *    sous-requête (commit avec incrément ; la valeur incrémentée est lue dans `transformResults`).
 *    Les documents portent `expireLe` (à déclarer comme politique TTL Firestore pour leur purge automatique).
 *
 * La clé ne contient jamais d'IP ni d'uid en clair : HMAC-SHA-256 avec une clé dérivée du secret du compte de service.
 */
import type { Context } from 'hono';

import type { AppEnv, Env } from '../env';
import { ErreurHttp } from './erreurs';
import { HorodatageFs, incrementer, type Firestore } from './firestore';
import { compteService } from './services';

let cleHmac: { source: string; cle: Promise<CryptoKey> } | null = null;

function cleDeHachage(env: Env): Promise<CryptoKey> {
  let source = 'diane-limites';
  try {
    source = compteService(env).private_key;
  } catch {
    /* sans compte de service (tests, dev) : clé fixe */
  }
  if (cleHmac?.source !== source) {
    const cle = crypto.subtle
      .digest('SHA-256', new TextEncoder().encode(`limites:${source}`))
      .then((brut) =>
        crypto.subtle.importKey('raw', brut, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']),
      );
    cleHmac = { source, cle };
  }
  return cleHmac.cle;
}

const hex = (b: ArrayBuffer): string =>
  [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');

/** Empreinte non réversible d'un identifiant (IP, uid, courriel). */
export async function empreinte(env: Env, valeur: string): Promise<string> {
  const cle = await cleDeHachage(env);
  return hex(await crypto.subtle.sign('HMAC', cle, new TextEncoder().encode(valeur))).slice(0, 40);
}

/** IP du client (en-tête posé par Cloudflare), ou « inconnue ». */
export function ipClient(c: Context<AppEnv>): string {
  return c.req.header('cf-connecting-ip') ?? 'inconnue';
}

export interface RegleLimite {
  /** Nom court de la règle (ex. « inscription-ip »). */
  portee: string;
  /** Nombre maximal d'appels par fenêtre. */
  limite: number;
  /** Durée de la fenêtre en secondes. */
  fenetreS: number;
}

/**
 * Compte un appel et lève `trop_de_requetes` si la limite est dépassée.
 * @param identifiant valeur brute (IP, uid…) — hachée avant tout usage.
 */
export async function verifierLimite(
  env: Env,
  fs: Firestore,
  regle: RegleLimite,
  identifiant: string,
): Promise<void> {
  const h = await empreinte(env, `${regle.portee}|${identifiant}`);

  if (env.LIMITE_RAFALE) {
    const { success } = await env.LIMITE_RAFALE.limit({ key: `${regle.portee}:${h}` });
    if (!success) throw new ErreurHttp('trop_de_requetes');
  }

  const maintenant = Date.now();
  const fenetre = Math.floor(maintenant / (regle.fenetreS * 1000));
  const chemin = `limites/${regle.portee}_${h}_${fenetre}`;
  const { transformations } = await fs.ecrireLot([
    {
      type: 'modifier',
      chemin,
      precondition: 'aucune',
      champs: {
        compte: incrementer(1),
        expireLe: HorodatageFs.depuisMs((fenetre + 1) * regle.fenetreS * 1000 + 3600_000),
      },
    },
  ]);
  const compte = Number(transformations[0]?.[0] ?? 0);
  if (compte > regle.limite) throw new ErreurHttp('trop_de_requetes');
}

/** Règles en vigueur. */
export const LIMITES = {
  inscriptionIp: { portee: 'inscription-ip', limite: 5, fenetreS: 3600 },
  preDemandeUid: { portee: 'pre-demande-uid', limite: 5, fenetreS: 86_400 },
  reservationUid: { portee: 'reservation-uid', limite: 20, fenetreS: 3600 },
  accesPortailUid: { portee: 'acces-portail-uid', limite: 30, fenetreS: 3600 },
  lienMotDePasseUid: { portee: 'lien-mdp-uid', limite: 30, fenetreS: 3600 },
  statistiquesUid: { portee: 'stats-uid', limite: 6, fenetreS: 3600 },
  ariUid: { portee: 'ari-uid', limite: 30, fenetreS: 60 },
} as const satisfies Record<string, RegleLimite>;
