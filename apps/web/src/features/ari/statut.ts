/**
 * Pré-contrôle local du statut d'Ari (fonction pure, testée).
 */
import type { ConfigAri } from '@diane/shared';

/**
 * Clé de cache du statut (`/api/ari/statut`), ou `null` quand aucune requête ne doit partir : session non prête
 * (déconnecté, 2FA en attente… : `acteur` nul), ou Ari coupée d'après la configuration lue en temps réel
 * (`autorisee` = `peut('ari.utiliser')`, fournisseur « aucun »). Tant que `config/ari` n'est pas lu, la configuration
 * par défaut (Ari inactive) s'applique : aucune requête avec une configuration provisoire, puis une seule une fois
 * la vraie lue. Le serveur reste seul juge ; ce pré-contrôle évite seulement des appels inutiles.
 */
export function cleStatutAri(
  acteur: { uid: string; role: string } | null,
  config: Pick<ConfigAri, 'actif' | 'audiences' | 'fournisseur'> & { portailAri?: boolean },
  autorisee: boolean,
  version = 0,
): string | null {
  if (!acteur || !autorisee || !config.actif || config.fournisseur === 'aucun') return null;
  return JSON.stringify([
    acteur.uid,
    acteur.role,
    config.actif,
    config.audiences,
    config.fournisseur,
    config.portailAri ?? null,
    version,
  ]);
}
