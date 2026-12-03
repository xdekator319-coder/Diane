/**
 * Application Hono de l'API (`/api/*`) et constantes des tâches planifiées.
 *
 * Séparée de `index.ts` : le module d'entrée d'un Worker ne doit exporter (en plus de `default`) que des
 * gestionnaires — workerd refuse toute autre exportation nommée.
 */
import { Hono } from 'hono';

import { routesAri } from './ari/routes';
import type { AppEnv } from './env';
import { gererErreur, reponseErreur } from './lib/erreurs';
import { appliquerEntetesBase } from './lib/securite';
import { routesAdminConfig } from './routes/admin-config';
import { routesAdminDossiers } from './routes/admin-dossiers';
import { routesAdminUtilisateurs } from './routes/admin-utilisateurs';
import { routesFichiers } from './routes/fichiers';
import { routesFusion } from './routes/fusion';
import { routesPortail } from './routes/portail';
import { routesPublic } from './routes/public';
import { routesSession } from './routes/session';
import { routesStatistiques } from './routes/statistiques';

export const app = new Hono<AppEnv>().basePath('/api');

app.use('*', async (c, next) => {
  const id = crypto.randomUUID();
  c.set('requeteId', id);
  await next();
  const h = c.res.headers;
  appliquerEntetesBase(h);
  h.set('X-Requete-Id', id);
  // Seules les routes publiques (`/api/public/*`, sans donnée personnelle) peuvent être mises en cache.
  const cachePublic =
    c.req.path.startsWith('/api/public/') && /^public, max-age=\d+$/.test(h.get('cache-control') ?? '');
  if (!cachePublic && (!h.has('cache-control') || !/no-store/.test(h.get('cache-control') ?? '')))
    h.set('Cache-Control', 'no-store');
  if (!h.has('content-security-policy')) {
    h.set('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'; base-uri 'none'");
  }
});

app.route('/', routesSession);
app.route('/public', routesPublic);
app.route('/admin/utilisateurs', routesAdminUtilisateurs);
app.route('/admin/config', routesAdminConfig);
app.route('/admin/dossiers', routesAdminDossiers);
app.route('/portail/fusion', routesFusion);
app.route('/portail', routesPortail);
app.route('/fichiers', routesFichiers);
app.route('/statistiques', routesStatistiques);
app.route('/ari', routesAri);

app.notFound((c) => reponseErreur(c, 'introuvable', 'Route d’API inconnue.'));
app.onError(gererErreur);

/** Expressions cron (voir `triggers.crons` dans wrangler.jsonc). */
export const CRON_HORAIRE = '0 * * * *';
export const CRON_QUOTIDIEN = '0 9 * * *';
/** Statistiques : déclencheur dédié (≈ 35 sous-requêtes, Q-24). */
export const CRON_STATISTIQUES = '30 9 * * *';
/** Conservation et purges (Q-14). */
export const CRON_ENTRETIEN = '0 10 * * *';
