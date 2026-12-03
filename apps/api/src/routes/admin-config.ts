/**
 * PUT /api/admin/config/portail   superadmin (tout) ; admin `basculePortail` (seulement les drapeaux `actif`,
 *                                 SAUF `autoInscription`, réservé au super administrateur — N-13)
 * PUT /api/admin/config/securite | organisme | ari   superadmin
 *
 * `config/ari` (N-14) : l'acceptation d'un fournisseur d'IA externe est enregistrée par le serveur avec le
 * fournisseur, l'heure et l'auteur (`acceptationExterne`) ; elle devient caduque dès que le fournisseur
 * change, et l'entrée d'audit détaille l'avant/après (sans secret).
 */
import {
  LIBELLES_FOURNISSEUR_ARI,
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
import type { ActeurApi } from '../lib/acteur';
import { ecritureAudit } from '../lib/audit';
import { authentifier } from '../lib/auth';
import { cheminConfig, configDepuisDoc, viderCacheConfigPublique } from '../lib/config';
import { ErreurHttp } from '../lib/erreurs';
import { HEURE_SERVEUR, type DocFs, type Precondition } from '../lib/firestore';
import { firestoreServeur } from '../lib/services';
import { lireJson } from '../lib/validation';

export const routesAdminConfig = new Hono<AppEnv>();

routesAdminConfig.use('*', authentifier());

const SCHEMAS: Record<Exclude<NomConfig, 'portail' | 'ari'>, z.ZodType<Record<string, unknown>>> = {
  securite: requeteConfigSecuriteSchema,
  organisme: requeteConfigOrganismeSchema,
};

/** Modules du portail dont la bascule n'est pas délégable (N-13). */
const MODULES_RESERVES_SUPERADMIN = ['autoInscription'] as const;

/** Fournisseurs d'Ari hors infrastructure de l'organisme (acceptation explicite requise). */
const FOURNISSEURS_EXTERNES: readonly string[] = ['gemini', 'anthropic'];

const libelleFournisseur = (f: string): string =>
  (LIBELLES_FOURNISSEUR_ARI as Record<string, string>)[f] ?? f;

/**
 * Nouveau document `config/ari` et détail d'audit (N-14). L'acceptation n'est conservée que pour le même
 * fournisseur externe ; `accepterFournisseurExterne` l'enregistre pour le fournisseur choisi.
 */
export function construireConfigAri(
  corps: z.infer<typeof requeteConfigAriSchema>,
  doc: DocFs | null,
  acteur: Pick<ActeurApi, 'uid'>,
): { donnees: Record<string, unknown>; details: string } {
  const avant = configDepuisDoc('ari', doc);
  const { accepterFournisseurExterne, ...config } = corps;
  const externe = FOURNISSEURS_EXTERNES.includes(config.fournisseur);
  const precedente = avant.acceptationExterne;

  let acceptation: Record<string, unknown> | null = null;
  let etat: string;
  if (!externe) {
    etat = precedente
      ? `retirée (fournisseur non externe ; était : ${precedente.fournisseur})`
      : 'sans objet';
  } else if (precedente?.fournisseur === config.fournisseur) {
    acceptation = { ...precedente };
    etat = `conservée (${config.fournisseur}, acceptée par ${precedente.par})`;
  } else if (accepterFournisseurExterne) {
    acceptation = { fournisseur: config.fournisseur, le: HEURE_SERVEUR, par: acteur.uid };
    etat = `accordée (${config.fournisseur}, par ${acteur.uid})${
      precedente ? ` ; caduque pour ${precedente.fournisseur}` : ''
    }`;
  } else {
    etat = precedente
      ? `caduque (changement de fournisseur : ${precedente.fournisseur} → ${config.fournisseur})`
      : 'absente (repli sur Workers AI)';
  }

  const modeleAvant = avant.modele ?? '(défaut)';
  const modeleApres = config.modele ?? '(défaut)';
  const details = [
    'config/ari',
    `actif : ${avant.actif ? 'oui' : 'non'} → ${config.actif ? 'oui' : 'non'}`,
    `fournisseur : ${libelleFournisseur(avant.fournisseur)} → ${libelleFournisseur(config.fournisseur)}`,
    `modèle : ${modeleAvant} → ${modeleApres}`,
    `acceptation externe : ${etat}`,
  ].join(' ; ');
  return { donnees: { ...config, ...(acceptation ? { acceptationExterne: acceptation } : {}) }, details };
}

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
        if (!v || v.actif === actuelle.modules[m].actif) continue;
        // N-13 : l'auto-inscription ouvre toute la surface d'attaque du portail → super administrateur.
        if ((MODULES_RESERVES_SUPERADMIN as readonly string[]).includes(m)) {
          throw new ErreurHttp(
            'acces_refuse',
            'L’auto-inscription au portail ne peut être activée ou désactivée que par un super administrateur.',
          );
        }
        actuelle.modules[m].actif = v.actif;
        modifies.push(`${m}=${v.actif ? 'actif' : 'inactif'}`);
      }
      donnees = { modules: actuelle.modules };
      precondition = doc ? { majLe: doc.majLe } : { existe: false };
      details = `config/portail (bascule) : ${modifies.join(', ') || 'aucun changement'}`;
    } else {
      throw new ErreurHttp('acces_refuse');
    }
  } else if (nom === 'ari') {
    if (!estSuperadmin) throw new ErreurHttp('acces_refuse');
    const corps = await lireJson(c, requeteConfigAriSchema);
    const doc = await fs.lire(chemin);
    ({ donnees, details } = construireConfigAri(corps, doc, acteur));
    precondition = doc ? { majLe: doc.majLe } : { existe: false };
  } else {
    if (!estSuperadmin) throw new ErreurHttp('acces_refuse');
    donnees = await lireJson(c, SCHEMAS[nom as Exclude<NomConfig, 'portail' | 'ari'>]);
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
  // Cet isolat sert aussitôt la nouvelle configuration publique ; les autres, au plus 60 s après (N-07).
  if (nom === 'portail' || nom === 'organisme') viderCacheConfigPublique();
  return c.json({ ok: true as const });
});
