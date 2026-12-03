/**
 * Ari — emplacement réservé (docs/ARCHITECTURE.md §9). Monté sous `/api/ari`.
 *
 * Ce dossier (`src/ari/`) sera remplacé par l'implémentation complète (fournisseurs, invites, garde-fous).
 * Tout ce qui est nécessaire est exporté par `src/lib/index.ts` : `authentifier`, `exigerCapacite`,
 * `ecritureAudit`/`journaliserServeur`, `verifierLimite`/`LIMITES.ariUid`, `lireConfigs`, `firestoreServeur`…
 */
import { reponseStatutAriSchema } from '@diane/shared';
import { Hono } from 'hono';

import type { AppEnv } from '../env';
import { authentifier } from '../lib/auth';
import { ErreurHttp } from '../lib/erreurs';

export const routesAri = new Hono<AppEnv>();

routesAri.use('*', authentifier());

routesAri.get('/statut', (c) =>
  c.json({
    actif: false,
    ...reponseStatutAriSchema.parse({
      disponible: false,
      audience: null,
      fournisseur: 'aucun',
      fonctions: [],
      quotaJournalier: 0,
      quotaRestant: 0,
      contexteDossier: false,
    }),
  }),
);

routesAri.post('/conversation', () => {
  throw new ErreurHttp('service_indisponible', 'L’assistante Ari n’est pas encore configurée.');
});
