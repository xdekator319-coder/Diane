/**
 * Notifications internes (`notifications/{id}`), créées par l'API ou les tâches planifiées.
 * Titres courts et sans détail sensible (le destinataire ouvre le dossier pour en savoir plus).
 */
import type { TypeNotification } from '@diane/shared';

import { HEURE_SERVEUR, idAleatoire, type Ecriture } from './firestore';

export interface NouvelleNotification {
  destinataireId: string;
  type: TypeNotification;
  titre: string;
  corps?: string;
  /** Chemin interne (`/dossiers/fiche/?id=…`). */
  lien?: string;
  dossierId?: string;
}

export function ecritureNotification(n: NouvelleNotification): Ecriture {
  return {
    type: 'creer',
    chemin: `notifications/${idAleatoire()}`,
    donnees: {
      destinataireId: n.destinataireId,
      type: n.type,
      titre: n.titre.slice(0, 200),
      ...(n.corps ? { corps: n.corps.slice(0, 2000) } : {}),
      ...(n.lien && /^\/(?!\/)/.test(n.lien) ? { lien: n.lien.slice(0, 500) } : {}),
      ...(n.dossierId ? { dossierId: n.dossierId } : {}),
      lu: false,
      creeLe: HEURE_SERVEUR,
    },
  };
}

/**
 * Lien interne vers la fiche d'un dossier (route statique avec paramètres de requête), éventuellement
 * vers un onglet (clés de `apps/web/src/features/dossiers/pages/FicheDossierPage.tsx` : `rendez-vous`,
 * `documents`, `consentement`, `messages`…).
 */
export const lienDossier = (dossierId: string, onglet?: string): string =>
  `/dossiers/fiche/?id=${encodeURIComponent(dossierId)}${onglet ? `&onglet=${encodeURIComponent(onglet)}` : ''}`;
