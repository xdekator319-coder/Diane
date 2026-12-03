/**
 * Worker « diane » : API Hono (`/api/*`) et tâches planifiées.
 * Les autres chemins sont servis directement par les assets statiques (apps/web/out),
 * `run_worker_first: ["/api/*"]` ne fait passer par le Worker que l'API.
 */
import { reponseSanteSchema, type ReponseSante } from '@diane/shared';
import { Hono } from 'hono';

import type { AppEnv, Env } from './env';
import { gererErreur, reponseErreur } from './lib/erreurs';

export const app = new Hono<AppEnv>().basePath('/api');

app.use('*', async (c, next) => {
  c.set('requeteId', crypto.randomUUID());
  await next();
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('Cache-Control', 'no-store');
  c.header('Referrer-Policy', 'no-referrer');
});

app.get('/sante', (c) => c.json<ReponseSante>(reponseSanteSchema.parse({ ok: true })));

app.notFound((c) => reponseErreur(c, 'introuvable', 'Route d’API inconnue.'));
app.onError(gererErreur);

export default {
  fetch: app.fetch,

  /** Tâches planifiées (voir `triggers.crons` dans wrangler.jsonc). À implémenter. */
  async scheduled(controller: ScheduledController, _env: Env, _ctx: ExecutionContext): Promise<void> {
    switch (controller.cron) {
      case '0 * * * *':
        // Rappels de rendez-vous, rendez-vous passés non pointés.
        break;
      case '0 9 * * *':
        // Inactivité des dossiers, expirations, recalcul des statistiques, conservation.
        break;
      default:
        break;
    }
  },
} satisfies ExportedHandler<Env>;
