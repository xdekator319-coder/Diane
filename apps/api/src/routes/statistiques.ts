/**
 * POST /api/statistiques/recalculer — superadmin, admin `statistiques ≥ 2` ; une fois par heure (429 sinon).
 */
import { reponseRecalculStatistiquesSchema } from '@diane/shared';
import { Hono } from 'hono';

import type { AppEnv } from '../env';
import { ecritureAudit } from '../lib/audit';
import { authentifier, exigerCapacite } from '../lib/auth';
import { ErreurHttp } from '../lib/erreurs';
import { LIMITES, verifierLimite } from '../lib/limites';
import { firestoreServeur } from '../lib/services';
import { recalculerStatistiques } from '../statistiques/recalcul';

export const routesStatistiques = new Hono<AppEnv>();

routesStatistiques.post('/recalculer', authentifier(), exigerCapacite('stats.global'), async (c) => {
  const fs = firestoreServeur(c.env);
  // Q-01 : au plus un recalcul manuel par heure pour tout l'organisme (≈ 35 sous-requêtes chacun).
  try {
    await verifierLimite(c.env, fs, LIMITES.recalculStatistiques, 'organisme');
  } catch (e) {
    if (e instanceof ErreurHttp && e.code === 'trop_de_requetes') {
      throw new ErreurHttp(
        'trop_de_requetes',
        'Les statistiques ont déjà été recalculées il y a moins d’une heure. Réessayez plus tard : elles sont aussi recalculées automatiquement chaque jour.',
      );
    }
    throw e;
  }
  const { genereLe, documents, partiel } = await recalculerStatistiques(fs, new Date(), { forcer: true });
  await fs.ecrireLot([
    ecritureAudit({
      acteur: c.var.acteur,
      action: 'modification',
      cible: { type: 'statistiques', id: 'recalcul' },
      details: `Statistiques recalculées (${documents} document(s)${partiel ? ', résultat partiel' : ''})`,
    }),
  ]);
  return c.json(reponseRecalculStatistiquesSchema.parse({ ok: true, genereLe, recalcule: true }));
});
