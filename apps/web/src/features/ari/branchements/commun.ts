'use client';

import type { FonctionAri } from '@diane/shared';

import { useAri } from '../useAri';

/**
 * Ari propose-t-elle `fonction` à l'utilisateur courant ? Statut partagé (`useAri`, une seule requête par
 * utilisateur et configuration, aucune si Ari est coupée). `contexteDossier` : exige en plus que l'administration
 * autorise l'envoi de données de dossier (`config/ari.contexteDossier`, revérifié par le serveur).
 */
export function useAriProposee(fonction: FonctionAri, o: { contexteDossier?: boolean } = {}): boolean {
  const { disponible, statut } = useAri();
  if (!disponible || !statut?.fonctions.includes(fonction)) return false;
  return !o.contexteDossier || statut.contexteDossier;
}
