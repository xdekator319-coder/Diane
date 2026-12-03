/**
 * Configuration publique (N-07) : `config/portail` et `config/organisme` ne sont plus lisibles sans connexion
 * dans Firestore. Une page non connectée (connexion, inscription, coquille avant connexion) lit
 * `GET /api/public/config` (sans jeton, mise en cache par l'API) ; une fois connecté, l'AuthProvider suit
 * les documents Firestore. Logique pure ici, testée dans `config-publique.test.ts`.
 */
import {
  DEFAUT_CONFIG_ORGANISME,
  DEFAUT_CONFIG_PORTAIL,
  MODULES_PORTAIL,
  reponseConfigPubliqueSchema,
  type ConfigOrganisme,
  type ConfigPortail,
  type ReponseConfigPublique,
} from '@diane/shared';

import { appelApi } from '@/lib/api';

/** GET /api/public/config (anonyme). @throws {ErreurApi} hors ligne, réseau, réponse invalide. */
export function lireConfigPublique(signal?: AbortSignal): Promise<ReponseConfigPublique> {
  return appelApi('GET', '/public/config', {
    authentifie: false,
    schema: reponseConfigPubliqueSchema,
    signal,
  });
}

/**
 * Configuration effective tirée de la réponse publique : seuls les drapeaux `actif` et les coordonnées de
 * l'organisme sont publics ; le reste garde les valeurs par défaut du contrat (réglages de l'auto-inscription,
 * fuseau horaire), inutiles avant la connexion.
 */
export function configDepuisPublique(r: ReponseConfigPublique): {
  portail: ConfigPortail;
  organisme: ConfigOrganisme;
} {
  const modules = structuredClone(DEFAUT_CONFIG_PORTAIL.modules) as ConfigPortail['modules'];
  for (const m of MODULES_PORTAIL) modules[m].actif = r.portail.modules[m].actif;
  return {
    portail: { modules },
    organisme: {
      ...DEFAUT_CONFIG_ORGANISME,
      nom: r.organisme.nom,
      mentionsConsentement: r.organisme.mentionsConsentement,
      versionConsentement: r.organisme.versionConsentement,
      ...(r.organisme.courriel ? { courriel: r.organisme.courriel } : {}),
      ...(r.organisme.telephone ? { telephone: r.organisme.telephone } : {}),
      ...(r.organisme.adresse ? { adresse: r.organisme.adresse } : {}),
    },
  };
}

/** État de la configuration publique : en cours de lecture, lue, ou indisponible (hors ligne, panne). */
export type EtatConfigPublique = 'chargement' | 'ok' | 'erreur';
