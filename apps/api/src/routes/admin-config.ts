/**
 * PUT /api/admin/config/portail   superadmin (tout) ; admin `basculePortail` (seulement les drapeaux `actif`)
 * PUT /api/admin/config/securite | organisme | ari   superadmin
 */
import {
  MODULES_PORTAIL,
  NOMS_CONFIG,
  peut,
  requeteBasculePortailSchema,
  requeteConfigAriSchema,
  requeteConfigOrganismeSchema,
  requeteConfigPortailSchema,
  requeteConfigSecuriteSchema,
  type NomConfig,
} from '@diane/shared';
import { Hono } from 'hono';
import type { z } from 'zod';

import type { AppEnv } from '../env';
import { ecritureAudit } from '../lib/audit';
import { authentifier } from '../lib/auth';
import { cheminConfig, configDepuisDoc } from '../lib/config';
import { ErreurHttp } from '../lib/erreurs';
import { HEURE_SERVEUR, type Precondition } from '../lib/firestore';
import { firestoreServeur } from '../lib/services';
import { lireJson } from '../lib/validation';

export const routesAdminConfig = new Hono<AppEnv>();

routesAdminConfig.use('*', authentifier());

const SCHEMAS: Record<Exclude<NomConfig, 'portail'>, z.ZodType<Record<string, unknown>>> = {
  securite: requeteConfigSecuriteSchema,
  organisme: requeteConfigOrganismeSchema,
  ari: requeteConfigAriSchema,
};

routesAdminConfig.put('/:nom', async (c) => {
  const nom = c.req.param('nom');
  if (!(NOMS_CONFIG as readonly string[]).includes(nom)) {
    throw new ErreurHttp('introuvable', 'Configuration inconnue.');
  }
  const acteur = c.var.acteur;
  const estSuperadmin = acteur.role === 'superadmin';
  const fs = firestoreServeur(c.env);
  const chemin = cheminConfig(nom as NomConfig);

  let donnees: Record<string, unknown>;
  let details: string;
  let precondition: Precondition | undefined;

  if (nom === 'portail') {
    if (estSuperadmin) {
      donnees = await lireJson(c, requeteConfigPortailSchema);
      details = 'config/portail (complète)';
    } else if (peut(acteur, 'admin.basculePortail')) {
      // Délégation du basculement : seuls les drapeaux `actif` sont pris en compte (le reste est ignoré).
      const bascule = await lireJson(c, requeteBasculePortailSchema);
      const doc = await fs.lire(chemin);
      const actuelle = configDepuisDoc('portail', doc);
      const modifies: string[] = [];
      for (const m of MODULES_PORTAIL) {
        const v = bascule.modules[m];
        if (v && v.actif !== actuelle.modules[m].actif) {
          actuelle.modules[m].actif = v.actif;
          modifies.push(`${m}=${v.actif ? 'actif' : 'inactif'}`);
        }
      }
      donnees = { modules: actuelle.modules };
      precondition = doc ? { majLe: doc.majLe } : { existe: false };
      details = `config/portail (bascule) : ${modifies.join(', ') || 'aucun changement'}`;
    } else {
      throw new ErreurHttp('acces_refuse');
    }
  } else {
    if (!estSuperadmin) throw new ErreurHttp('acces_refuse');
    donnees = await lireJson(c, SCHEMAS[nom as Exclude<NomConfig, 'portail'>]);
    details = `config/${nom}`;
  }

  try {
    await fs.ecrireLot([
      {
        type: 'remplacer',
        chemin,
        donnees: { ...donnees, modifieLe: HEURE_SERVEUR, modifiePar: acteur.uid },
        ...(precondition ? { precondition } : {}),
      },
      ecritureAudit({ acteur, action: 'configuration', cible: { type: 'config', id: nom }, details }),
    ]);
  } catch (e) {
    if (e instanceof Error && 'estConflit' in e && (e as { estConflit: boolean }).estConflit) {
      throw new ErreurHttp('conflit', 'La configuration a été modifiée entre-temps. Réessayez.');
    }
    throw e;
  }
  return c.json({ ok: true as const });
});
