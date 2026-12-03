'use client';

import { limitToLast, orderBy, query } from 'firebase/firestore';
import { useMemo } from 'react';

import { refs, useCollection } from '@/lib/firestore';

import { messagesNonLus } from './logique/fil';

/** Nombre de messages chargés dans un fil (les plus récents). */
export const TAILLE_FIL = 300;

/** Messages d'un dossier (les plus récents, ordre chronologique). `null` désactive l'abonnement. */
export function useMessages(dossierId: string | null) {
  return useCollection(
    useMemo(
      () =>
        dossierId ? query(refs.messages(dossierId), orderBy('creeLe', 'asc'), limitToLast(TAILLE_FIL)) : null,
      [dossierId],
    ),
  );
}

/** Nombre de messages non lus par `uid` dans le fil du dossier (0 tant que non chargé). */
export function useMessagesNonLus(dossierId: string | null, uid: string | null): number {
  const { donnees } = useMessages(uid ? dossierId : null);
  return uid ? messagesNonLus(donnees, uid).length : 0;
}
