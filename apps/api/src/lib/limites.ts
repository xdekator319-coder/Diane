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
 * 0. (S-04) Filtre gratuit en mémoire, par isolat : `limiteMemoire()` (avant toute écriture Firestore d'une
 *    requête anonyme) et cache des clés déjà dépassées (`verifierLimites` ne réécrit plus un compteur saturé).
 *    Approximatif (un isolat par emplacement), mais il absorbe une rafale sans consommer le quota Spark.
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

/**
 * Identifiant de limitation d'une adresse IP (N-07) : une adresse IPv4 telle quelle ; une adresse IPv6
 * ramenée à son préfixe /64 (un abonné dispose en général d'un /64 entier : faire tourner les adresses à
 * l'intérieur ne contourne plus la limite). Toute valeur non reconnue est renvoyée telle quelle.
 */
export function prefixeIp(ip: string): string {
  const brut = ip.trim().toLowerCase();
  if (!brut.includes(':')) return brut;
  // Suffixe IPv4 éventuel (« ::ffff:192.0.2.1 ») : adresse IPv4 mappée.
  const v4 = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(brut);
  if (v4) return v4[1]!;
  const sansZone = brut.split('%')[0]!;
  const parties = sansZone.split('::');
  if (parties.length > 2) return brut;
  const tete = parties[0] ? parties[0].split(':') : [];
  const queue = parties.length === 2 && parties[1] ? parties[1].split(':') : [];
  const manquants = 8 - tete.length - queue.length;
  if (parties.length === 1 ? manquants !== 0 : manquants < 1) return brut;
  const groupes = [...tete, ...Array<string>(manquants).fill('0'), ...queue];
  if (groupes.some((g) => !/^[0-9a-f]{1,4}$/.test(g))) return brut;
  return `${groupes
    .slice(0, 4)
    .map((g) => g.replace(/^0+(?=.)/, ''))
    .join(':')}::/64`;
}

/** IP du client (en-tête posé par Cloudflare), IPv6 regroupée par /64, ou « inconnue ». */
export function ipClient(c: Context<AppEnv>): string {
  const ip = c.req.header('cf-connecting-ip');
  return ip ? prefixeIp(ip) : 'inconnue';
}

export interface RegleLimite {
  /** Nom court de la règle (ex. « inscription-ip »). */
  portee: string;
  /** Nombre maximal d'appels par fenêtre. */
  limite: number;
  /** Durée de la fenêtre en secondes. */
  fenetreS: number;
}

/** Nombre maximal d'entrées des tables en mémoire (au-delà : remise à zéro, mémoire bornée). */
const MAX_ENTREES_MEMOIRE = 10_000;
/** Compteurs Firestore dont la limite est atteinte : chemin → fin de fenêtre (ms). */
const saturees = new Map<string, number>();
/** Compteurs en mémoire : clé → [fenêtre, nombre]. */
const memoire = new Map<string, [number, number]>();

/** Vide les tables en mémoire (tests). */
export function viderLimitesMemoire(): void {
  saturees.clear();
  memoire.clear();
}

/**
 * Filtre gratuit (S-04) : compteur en mémoire de l'isolat, sans sous-requête ni écriture. À appeler
 * AVANT toute écriture Firestore d'une requête anonyme. Lève `trop_de_requetes` au-delà de la limite.
 */
export function limiteMemoire(regle: RegleLimite, identifiant: string): void {
  const fenetre = Math.floor(Date.now() / (regle.fenetreS * 1000));
  const cle = `${regle.portee}|${identifiant}`;
  const e = memoire.get(cle);
  const n = e && e[0] === fenetre ? e[1] + 1 : 1;
  if (memoire.size >= MAX_ENTREES_MEMOIRE && !e) memoire.clear();
  memoire.set(cle, [fenetre, n]);
  if (n > regle.limite) throw new ErreurHttp('trop_de_requetes');
}

/**
 * Compte un appel pour chaque règle, en UN commit, et lève `trop_de_requetes` si une limite est dépassée.
 * Une clé déjà saturée dans cette fenêtre est refusée sans nouvelle écriture (S-04).
 * @param identifiant valeur brute (IP, uid…) — hachée avant tout usage.
 */
export async function verifierLimites(
  env: Env,
  fs: Firestore,
  regles: readonly { regle: RegleLimite; identifiant: string }[],
): Promise<void> {
  const maintenant = Date.now();
  const cibles: { regle: RegleLimite; chemin: string; finFenetre: number }[] = [];
  for (const { regle, identifiant } of regles) {
    const h = await empreinte(env, `${regle.portee}|${identifiant}`);
    if (env.LIMITE_RAFALE) {
      const { success } = await env.LIMITE_RAFALE.limit({ key: `${regle.portee}:${h}` });
      if (!success) throw new ErreurHttp('trop_de_requetes');
    }
    const fenetre = Math.floor(maintenant / (regle.fenetreS * 1000));
    const chemin = `limites/${regle.portee}_${h}_${fenetre}`;
    const fin = saturees.get(chemin);
    if (fin !== undefined && fin > maintenant) throw new ErreurHttp('trop_de_requetes');
    cibles.push({ regle, chemin, finFenetre: (fenetre + 1) * regle.fenetreS * 1000 });
  }
  if (cibles.length === 0) return;
  const { transformations } = await fs.ecrireLot(
    cibles.map((x) => ({
      type: 'modifier' as const,
      chemin: x.chemin,
      precondition: 'aucune' as const,
      champs: { compte: incrementer(1), expireLe: HorodatageFs.depuisMs(x.finFenetre + 3600_000) },
    })),
  );
  let depasse = false;
  cibles.forEach((x, i) => {
    if (Number(transformations[i]?.[0] ?? 0) >= x.regle.limite) {
      if (saturees.size >= MAX_ENTREES_MEMOIRE) saturees.clear();
      saturees.set(x.chemin, x.finFenetre);
    }
    if (Number(transformations[i]?.[0] ?? 0) > x.regle.limite) depasse = true;
  });
  if (depasse) throw new ErreurHttp('trop_de_requetes');
}

/** Compte un appel et lève `trop_de_requetes` si la limite est dépassée. */
export async function verifierLimite(
  env: Env,
  fs: Firestore,
  regle: RegleLimite,
  identifiant: string,
): Promise<void> {
  await verifierLimites(env, fs, [{ regle, identifiant }]);
}

/** Règles en vigueur. */
export const LIMITES = {
  inscriptionIp: { portee: 'inscription-ip', limite: 5, fenetreS: 3600 },
  /** Plafond global quotidien des inscriptions (toutes IP confondues, S-04). */
  inscriptionGlobaleJour: { portee: 'inscription-globale', limite: 200, fenetreS: 86_400 },
  preDemandeUid: { portee: 'pre-demande-uid', limite: 5, fenetreS: 86_400 },
  /** Pré-demandes par IP et par jour (S-27). */
  preDemandeIp: { portee: 'pre-demande-ip', limite: 10, fenetreS: 86_400 },
  /** Plafond global quotidien des pré-demandes (S-27). */
  preDemandeGlobaleJour: { portee: 'pre-demande-globale', limite: 100, fenetreS: 86_400 },
  /** Recalcul manuel des statistiques : une fois par heure pour tout l'organisme (Q-01). */
  recalculStatistiques: { portee: 'stats-recalcul', limite: 1, fenetreS: 3600 },
  reservationUid: { portee: 'reservation-uid', limite: 20, fenetreS: 3600 },
  accesPortailUid: { portee: 'acces-portail-uid', limite: 30, fenetreS: 3600 },
  lienMotDePasseUid: { portee: 'lien-mdp-uid', limite: 30, fenetreS: 3600 },
  statistiquesUid: { portee: 'stats-uid', limite: 6, fenetreS: 3600 },
  ariUid: { portee: 'ari-uid', limite: 30, fenetreS: 60 },
  /** Ouvertures de session journalisées par compte (N-07 : deux écritures par appel). */
  connexionUid: { portee: 'connexion-uid', limite: 10, fenetreS: 600 },
  /** Entrées de journal écrites par l'API pour un compte auto-inscrit (N-07, `POST /api/portail/journal`). */
  journalPortailUid: { portee: 'journal-portail-uid', limite: 20, fenetreS: 86_400 },
} as const satisfies Record<string, RegleLimite>;
