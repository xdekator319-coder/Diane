/**
 * POST /api/statistiques/recalculer — superadmin, admin `statistiques ≥ 2`.
 */
import { reponseRecalculStatistiquesSchema } from '@diane/shared';
import { Hono } from 'hono';

import type { AppEnv } from '../env';
import { ecritureAudit } from '../lib/audit';
import { authentifier, exigerCapacite } from '../lib/auth';
import { LIMITES, verifierLimite } from '../lib/limites';
import { firestoreServeur } from '../lib/services';
import { recalculerStatistiques } from '../statistiques/recalcul';

export const routesStatistiques = new Hono<AppEnv>();

routesStatistiques.post('/recalculer', authentifier(), exigerCapacite('stats.global'), async (c) => {
  const fs = firestoreServeur(c.env);
  await verifierLimite(c.env, fs, LIMITES.statistiquesUid, c.var.acteur.uid);
  const { genereLe, documents } = await recalculerStatistiques(fs);
  await fs.ecrireLot([
    ecritureAudit({
      acteur: c.var.acteur,
      action: 'modification',
      cible: { type: 'statistiques', id: 'recalcul' },
      details: `Statistiques recalculées (${documents} document(s))`,
    }),
  ]);
  return c.json(reponseRecalculStatistiquesSchema.parse({ ok: true, genereLe }));
});
