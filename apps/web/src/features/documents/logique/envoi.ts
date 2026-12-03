/**
 * Envoi direct d'un fichier : quelles erreurs de l'API justifient de différer l'envoi dans la file
 * chiffrée (reprise automatique), et lesquelles doivent être montrées tout de suite.
 */
import { ErreurApi } from '@/lib/api';

/**
 * Vrai si l'envoi doit être confié à la file hors-ligne : erreur transitoire (réseau, service, débit)
 * ou métadonnées pas encore visibles par l'API (`introuvable`). Un `conflit` (dossier clos, refusé ou
 * archivé — N-11) ou un `quota_depasse` (plafond quotidien atteint) échoueraient de nouveau : ils sont
 * remontés à l'appelant pour un message immédiat, sans rien laisser en file.
 */
export function differerEnvoi(e: unknown): boolean {
  return e instanceof ErreurApi && (e.transitoire || e.code === 'introuvable');
}
