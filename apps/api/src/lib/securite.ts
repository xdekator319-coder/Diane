/**
 * En-têtes de sécurité et CSP à nonce pour la PWA (export statique Next.js).
 *
 * Les navigations HTML passent par le Worker (`assets.run_worker_first`) : la page est lue via `env.ASSETS`,
 * un nonce aléatoire est posé sur CHAQUE `<script>` (en ligne ou `src`) ainsi que sur les préchargements de
 * scripts (`modulepreload`, `preload as=script`), et la CSP `'nonce-…' 'strict-dynamic'` est envoyée.
 * Avec `'strict-dynamic'`, les morceaux chargés dynamiquement par le chargeur de Next (scripts créés par un
 * script de confiance) sont autorisés ; `'self'` n'est conservé que pour les navigateurs CSP2.
 *
 * Les validateurs (ETag/Last-Modified) des pages sont retirés et les requêtes conditionnelles neutralisées :
 * une réponse 304 réutiliserait un HTML portant un ancien nonce, incompatible avec le nouvel en-tête.
 */
import type { Env } from '../env';

export const ENTETES_SECURITE_BASE: Readonly<Record<string, string>> = {
  'Strict-Transport-Security': 'max-age=63072000; includeSubDomains',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(self), microphone=(self), geolocation=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'X-Frame-Options': 'DENY',
};

export function appliquerEntetesBase(h: Headers): void {
  for (const [k, v] of Object.entries(ENTETES_SECURITE_BASE)) h.set(k, v);
}

/**
 * Hôtes exacts joints par le SDK Firebase du client (S-21) : `firebase/auth` (identitytoolkit, securetoken)
 * et `firebase/firestore` (canal WebChannel sur firestore.googleapis.com). Aucun joker.
 */
export const HOTES_FIREBASE = [
  'https://identitytoolkit.googleapis.com',
  'https://securetoken.googleapis.com',
  'https://firestore.googleapis.com',
] as const;

/**
 * `emulateurs` : origines locales des émulateurs Firebase, ajoutées à `connect-src` UNIQUEMENT en
 * développement (`ENVIRONMENT === 'dev'`) ; jamais en production.
 *
 * `style-src 'unsafe-inline'` est conservé à dessein (S-21) : les composants Radix/shadcn posent des
 * attributs `style` en ligne (positionnement des menus, `--radix-*`), et next/font injecte une balise
 * `<style>`. Les attributs `style` ne peuvent pas porter de nonce ; le risque résiduel (injection CSS) est
 * faible avec un `script-src` strict et sans contenu HTML fourni par les utilisateurs.
 */
export function politiqueCsp(nonce: string, emulateurs: readonly string[] = []): string {
  const locales = emulateurs.map((h) => ` http://${h}`).join('');
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    `connect-src 'self' ${HOTES_FIREBASE.join(' ')}${locales}`,
    "worker-src 'self'",
    "manifest-src 'self'",
    "frame-src 'none'",
    "frame-ancestors 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ');
}

/** Nonce aléatoire de 128 bits (base64). */
export function genererNonce(): string {
  const o = crypto.getRandomValues(new Uint8Array(16));
  let s = '';
  for (const b of o) s += String.fromCharCode(b);
  return btoa(s);
}

const PRECHARGEMENT_SCRIPT = (rel: string, as: string): boolean =>
  rel === 'modulepreload' || (rel === 'preload' && as === 'script');

/**
 * Repli sans HTMLRewriter (tests Node) : pose le nonce par expressions régulières.
 * En production, HTMLRewriter (analyseur en flux de workerd) est toujours utilisé.
 */
export function ajouterNonceTexte(html: string, nonce: string): string {
  return html
    .replace(/<script\b([^>]*)>/gi, (_m, attrs: string) => `<script${retirerNonce(attrs)} nonce="${nonce}">`)
    .replace(/<link\b([^>]*)>/gi, (m, attrs: string) => {
      const rel = /\brel\s*=\s*["']?([^"'\s>]+)/i.exec(attrs)?.[1]?.toLowerCase() ?? '';
      const as = /\bas\s*=\s*["']?([^"'\s>]+)/i.exec(attrs)?.[1]?.toLowerCase() ?? '';
      if (!PRECHARGEMENT_SCRIPT(rel, as)) return m;
      const ferme = attrs.trimEnd().endsWith('/');
      const propres = retirerNonce(ferme ? attrs.trimEnd().slice(0, -1) : attrs);
      return `<link${propres} nonce="${nonce}"${ferme ? ' /' : ''}>`;
    });
}

function retirerNonce(attrs: string): string {
  return attrs.replace(/\snonce\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '');
}

function estNavigationProbable(req: Request): boolean {
  if (req.headers.get('sec-fetch-dest') === 'document') return true;
  if ((req.headers.get('accept') ?? '').includes('text/html')) return true;
  const chemin = new URL(req.url).pathname;
  return chemin.endsWith('/') || chemin.endsWith('.html') || !/\.[a-z0-9]+$/i.test(chemin);
}

const HOTES_LOCAUX = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * S-36 : `ENVIRONMENT=dev` assouplit la vérification des jetons (émulateurs) et expose des liens de
 * développement. Servi sur un nom d'hôte non local, c'est une erreur de déploiement : refus (503).
 */
export function refusDevNonLocal(requete: Request, env: Pick<Env, 'ENVIRONMENT'>): Response | null {
  if (env.ENVIRONMENT !== 'dev') return null;
  const hote = new URL(requete.url).hostname;
  if (HOTES_LOCAUX.has(hote) || hote.endsWith('.localhost')) return null;
  return new Response('Configuration de développement refusée sur un hôte public.', {
    status: 503,
    headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
  });
}

/** Sert un fichier de l'export statique, avec CSP à nonce pour le HTML. */
export async function servirPage(requete: Request, env: Env): Promise<Response> {
  let req = requete;
  if (estNavigationProbable(requete) && (requete.method === 'GET' || requete.method === 'HEAD')) {
    const h = new Headers(requete.headers);
    h.delete('if-none-match');
    h.delete('if-modified-since');
    req = new Request(requete.url, { method: requete.method, headers: h, redirect: 'manual' });
  }
  const rep = await env.ASSETS.fetch(req);
  const type = rep.headers.get('content-type') ?? '';

  if (!/^text\/html\b/i.test(type)) {
    const h = new Headers(rep.headers);
    appliquerEntetesBase(h);
    return new Response(rep.body, { status: rep.status, statusText: rep.statusText, headers: h });
  }

  const nonce = genererNonce();
  const h = new Headers(rep.headers);
  appliquerEntetesBase(h);
  const emulateurs =
    env.ENVIRONMENT === 'dev'
      ? [env.FIRESTORE_EMULATOR_HOST, env.FIREBASE_AUTH_EMULATOR_HOST].filter(
          (x): x is string => typeof x === 'string' && /^(127\.0\.0\.1|localhost):\d+$/.test(x),
        )
      : [];
  h.set('Content-Security-Policy', politiqueCsp(nonce, emulateurs));
  h.set('Cache-Control', 'no-cache, private');
  h.delete('etag');
  h.delete('last-modified');
  h.delete('content-length');

  if (typeof HTMLRewriter === 'undefined') {
    const html = ajouterNonceTexte(await rep.text(), nonce);
    return new Response(requete.method === 'HEAD' ? null : html, { status: rep.status, headers: h });
  }
  const transformee = new HTMLRewriter()
    .on('script', {
      element(e) {
        e.setAttribute('nonce', nonce);
      },
    })
    .on('link', {
      element(e) {
        const rel = (e.getAttribute('rel') ?? '').toLowerCase();
        const as = (e.getAttribute('as') ?? '').toLowerCase();
        if (PRECHARGEMENT_SCRIPT(rel, as)) e.setAttribute('nonce', nonce);
      },
    })
    .transform(new Response(rep.body, { status: rep.status, headers: h }));
  return transformee;
}
