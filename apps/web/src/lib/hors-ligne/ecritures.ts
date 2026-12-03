/**
 * Suivi global des écritures Firestore en attente de synchronisation.
 *
 * Firestore met les écritures en file localement (hors-ligne ou réseau lent) et ne résout la
 * promesse de `setDoc`/`updateDoc`/`commit` qu'à l'accusé de réception du serveur. Ce module expose
 * un indicateur unique « des écritures attendent » alimenté par :
 * - les aides d'écriture de `@/lib/firestore` (`creerDocument`, `modifierDocument`, `validerLot`, `journaliser`) ;
 * - les instantanés des hooks `useDocument`/`useCollection` (`hasPendingWrites`).
 * L'indicateur repasse à faux quand `waitForPendingWrites()` se résout.
 */
import { useSyncExternalStore } from 'react';
import { waitForPendingWrites } from 'firebase/firestore';

import { obtenirFirestore } from '@/lib/firebase';

let enAttente = false;
let generation = 0;
const abonnes = new Set<() => void>();

function definir(valeur: boolean): void {
  if (valeur === enAttente) return;
  enAttente = valeur;
  for (const a of abonnes) a();
}

/** Signale que des écritures sont en attente ; l'indicateur s'éteindra à leur synchronisation. */
export function signalerEcrituresEnAttente(): void {
  const g = ++generation;
  definir(true);
  let db;
  try {
    db = obtenirFirestore();
  } catch {
    return;
  }
  waitForPendingWrites(db)
    .catch(() => undefined)
    .finally(() => {
      if (g === generation) definir(false);
    });
}

/**
 * Enveloppe une promesse d'écriture Firestore : l'indicateur s'allume tout de suite.
 * La promesse est renvoyée telle quelle (ne l'attendez PAS dans l'UI : hors-ligne elle ne se résout
 * qu'au retour du réseau).
 */
export function suivreEcriture<T>(promesse: Promise<T>): Promise<T> {
  signalerEcrituresEnAttente();
  return promesse;
}

/**
 * Vrai si des écritures n'ont pas été confirmées par le serveur dans le délai donné.
 * Sert à avertir avant la déconnexion (qui purge le cache local et donc les écritures en file).
 */
export async function aDesEcrituresEnAttente(delaiMs = 1500): Promise<boolean> {
  let db;
  try {
    db = obtenirFirestore();
  } catch {
    return false;
  }
  const confirmation = waitForPendingWrites(db).then(
    () => false,
    () => false,
  );
  const expiration = new Promise<boolean>((resoudre) => setTimeout(() => resoudre(true), delaiMs));
  return Promise.race([confirmation, expiration]);
}

function abonner(rappel: () => void): () => void {
  abonnes.add(rappel);
  return () => abonnes.delete(rappel);
}

/** Hook : vrai tant que des écritures Firestore attendent la synchronisation. */
export function useEcrituresEnAttente(): boolean {
  return useSyncExternalStore(
    abonner,
    () => enAttente,
    () => false,
  );
}
