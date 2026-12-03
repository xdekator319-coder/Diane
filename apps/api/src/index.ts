/**
 * Worker « diane » : API Hono (`/api/*`), pages de la PWA avec CSP à nonce, tâches planifiées.
 *
 * `assets.run_worker_first` (wrangler.jsonc) fait passer par le Worker l'API et les navigations HTML ;
 * les fichiers statiques (`/_next/*`, icônes, manifeste, service worker…) sont servis directement.
 *
 * ⚠ Seul l'export par défaut est autorisé ici (workerd interprète toute exportation nommée comme un
 * point d'entrée) : l'application et les constantes vivent dans `app.ts`.
 */
import { app, CRON_ENTRETIEN, CRON_HORAIRE, CRON_QUOTIDIEN, CRON_STATISTIQUES } from './app';
import type { Env } from './env';
import { refusDevNonLocal, servirPage } from './lib/securite';
import { tacheHoraire } from './planifie/horaire';
import { tacheEntretien, tacheQuotidienne, tacheStatistiques } from './planifie/quotidien';

export default {
  fetch(requete: Request, env: Env, ctx: ExecutionContext): Response | Promise<Response> {
    const refus = refusDevNonLocal(requete, env);
    if (refus) return refus;
    const chemin = new URL(requete.url).pathname;
    if (chemin === '/api' || chemin.startsWith('/api/')) return app.fetch(requete, env, ctx);
    return servirPage(requete, env);
  },

  async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    // Q-22 : une erreur non rattrapée par les étapes (configuration illisible…) est journalisée.
    const executer = (tache: string, p: Promise<unknown>): void =>
      ctx.waitUntil(
        p.then(
          (bilan) => console.log(JSON.stringify({ niveau: 'info', tache, bilan })),
          (e: unknown) =>
            console.error(
              JSON.stringify({ niveau: 'erreur', tache, erreur: String((e as Error)?.message ?? e) }),
            ),
        ),
      );
    switch (controller.cron) {
      case CRON_HORAIRE:
        executer('horaire', tacheHoraire(env));
        break;
      case CRON_QUOTIDIEN:
        executer('quotidienne', tacheQuotidienne(env));
        break;
      case CRON_STATISTIQUES:
        executer('statistiques', tacheStatistiques(env));
        break;
      case CRON_ENTRETIEN:
        executer('entretien', tacheEntretien(env));
        break;
      default:
        break;
    }
  },
} satisfies ExportedHandler<Env>;
