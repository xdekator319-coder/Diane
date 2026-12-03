/**
 * GET /api/public/config — configuration nécessaire à une page non connectée (N-07).
 *
 * Les règles Firestore ne permettent plus la lecture anonyme de `config/portail` et `config/organisme` :
 * une page publique (connexion, inscription) passe par cette route. Réponse servie depuis le cache en
 * mémoire de l'isolat (au plus une lecture Firestore par minute et par isolat) et cachable 60 s par le
 * navigateur et les caches intermédiaires. N'expose ni `modifiePar` ni `modifieLe`, ni les réglages de
 * l'auto-inscription (domaines, quota), ni aucun autre champ que ceux d'une page publique.
 */
import { MODULES_PORTAIL, type ReponseConfigPublique } from '@diane/shared';
import { Hono } from 'hono';

import type { AppEnv } from '../env';
import { DUREE_CACHE_CONFIG_PUBLIQUE_S, lireConfigPubliqueEnCache } from '../lib/config';
import { firestoreServeur } from '../lib/services';

export const routesPublic = new Hono<AppEnv>();

routesPublic.get('/config', async (c) => {
  const { portail, organisme } = await lireConfigPubliqueEnCache(firestoreServeur(c.env));
  const modules = Object.fromEntries(
    MODULES_PORTAIL.map((m) => [m, { actif: portail.modules[m].actif }]),
  ) as ReponseConfigPublique['portail']['modules'];
  // Valeurs déjà normalisées par `fusionnerPortail` / `fusionnerOrganisme` (pas de nouvelle validation :
  // une coordonnée mal saisie ne doit pas rendre la page de connexion indisponible).
  const reponse: ReponseConfigPublique = {
    portail: { modules },
    organisme: {
      nom: organisme.nom,
      ...(organisme.courriel ? { courriel: organisme.courriel } : {}),
      ...(organisme.telephone ? { telephone: organisme.telephone } : {}),
      ...(organisme.adresse ? { adresse: organisme.adresse } : {}),
      mentionsConsentement: organisme.mentionsConsentement,
      versionConsentement: organisme.versionConsentement,
    },
  };
  c.header('Cache-Control', `public, max-age=${DUREE_CACHE_CONFIG_PUBLIQUE_S}`);
  return c.json(reponse);
});
