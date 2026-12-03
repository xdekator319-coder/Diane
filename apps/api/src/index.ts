/**
 * Worker « diane » : API Hono (`/api/*`), pages de la PWA avec CSP à nonce, tâches planifiées.
 *
 * `assets.run_worker_first` (wrangler.jsonc) fait passer par le Worker l'API et les navigations HTML ;
 * les fichiers statiques (`/_next/*`, icônes, manifeste, service worker…) sont servis directement.
 *
 * ⚠ Seul l'export par défaut est autorisé ici (workerd interprète toute exportation nommée comme un
 * point d'entrée) : l'application et les constantes vivent dans `app.ts`.
 */
import { app, CRON_HORAIRE, CRON_QUOTIDIEN } from './app';
import type { Env } from './env';
import { servirPage } from './lib/securite';
import { tacheHoraire } from './planifie/horaire';
import { tacheQuotidienne } from './planifie/quotidien';

export default {
  fetch(requete: Request, env: Env, ctx: ExecutionContext): Response | Promise<Response> {
    const chemin = new URL(requete.url).pathname;
    if (chemin === '/api' || chemin.startsWith('/api/')) return app.fetch(requete, env, ctx);
    return servirPage(requete, env);
  },

  async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    const journal = (tache: string, bilan: unknown): void =>
      console.log(JSON.stringify({ niveau: 'info', tache, bilan }));
    switch (controller.cron) {
      case CRON_HORAIRE:
        ctx.waitUntil(tacheHoraire(env).then((b) => journal('horaire', b)));
        break;
      case CRON_QUOTIDIEN:
        ctx.waitUntil(tacheQuotidienne(env).then((b) => journal('quotidienne', b)));
        break;
      default:
        break;
    }
  },
} satisfies ExportedHandler<Env>;
