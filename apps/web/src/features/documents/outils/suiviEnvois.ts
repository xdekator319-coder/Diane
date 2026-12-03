'use client';

/**
 * Téléversements directs en cours dans cet onglet (identifiants de documents), pour afficher
 * « Envoi en cours… » sur la pièce même après la fermeture du dialogue d'ajout.
 * (Les envois différés sont suivis par la file chiffrée de la coquille : `useFileTeleversement`.)
 */
import { useSyncExternalStore } from 'react';

let enCours: ReadonlySet<string> = new Set();
const abonnes = new Set<() => void>();

function publier(suivant: ReadonlySet<string>): void {
  enCours = suivant;
  for (const a of abonnes) a();
}

export function debutEnvoi(documentId: string): void {
  publier(new Set(enCours).add(documentId));
}

export function finEnvoi(documentId: string): void {
  const suivant = new Set(enCours);
  suivant.delete(documentId);
  publier(suivant);
}

function abonner(rappel: () => void): () => void {
  abonnes.add(rappel);
  return () => abonnes.delete(rappel);
}

const VIDE: ReadonlySet<string> = new Set();

/** Identifiants des documents dont le fichier est en cours d'envoi depuis cet onglet. */
export function useEnvoisEnCours(): ReadonlySet<string> {
  return useSyncExternalStore(
    abonner,
    () => enCours,
    () => VIDE,
  );
}
