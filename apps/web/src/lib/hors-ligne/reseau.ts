'use client';

/**
 * État du réseau de l'appareil (`navigator.onLine` + événements `online`/`offline`).
 * `navigator.onLine === true` ne garantit pas l'accès à Internet (portail captif…), mais `false`
 * garantit l'absence de réseau : c'est le signal fiable dont on a besoin.
 */
import { useSyncExternalStore } from 'react';

import { useEcrituresEnAttente } from '@/lib/hors-ligne/ecritures';
import { useFileTeleversement } from '@/lib/hors-ligne/file-televersement';

function abonner(rappel: () => void): () => void {
  window.addEventListener('online', rappel);
  window.addEventListener('offline', rappel);
  return () => {
    window.removeEventListener('online', rappel);
    window.removeEventListener('offline', rappel);
  };
}

/** Vrai si l'appareil est en ligne (vrai lors du pré-rendu). */
export function estEnLigne(): boolean {
  return typeof navigator === 'undefined' ? true : navigator.onLine;
}

/** Hook : `{ enLigne }` mis à jour en temps réel. */
export function useEtatReseau(): { enLigne: boolean } {
  const enLigne = useSyncExternalStore(abonner, estEnLigne, () => true);
  return { enLigne };
}

export type EtatSynchronisation = 'hors_ligne' | 'synchronisation' | 'a_jour';

/**
 * État de synchronisation global :
 * - `hors_ligne` : pas de réseau (les écritures sont conservées localement) ;
 * - `synchronisation` : en ligne, des écritures Firestore ou des téléversements sont en attente ;
 * - `a_jour` : tout est synchronisé.
 */
export function useEtatSynchronisation(): {
  etat: EtatSynchronisation;
  ecrituresEnAttente: boolean;
  televersementsEnAttente: number;
} {
  const { enLigne } = useEtatReseau();
  const ecrituresEnAttente = useEcrituresEnAttente();
  const { elements } = useFileTeleversement();
  const televersementsEnAttente = elements.length;
  const etat: EtatSynchronisation = !enLigne
    ? 'hors_ligne'
    : ecrituresEnAttente || televersementsEnAttente > 0
      ? 'synchronisation'
      : 'a_jour';
  return { etat, ecrituresEnAttente, televersementsEnAttente };
}
