'use client';

/**
 * Point d'extension (assistante Ari) : un autre module propose un objectif (et ses étapes) au plan
 * d'un dossier. L'onglet Plan, s'il est ouvert (ou dès qu'il s'ouvre), affiche le formulaire
 * pré-rempli : l'humain relit, ajuste, puis enregistre. Rien n'est écrit automatiquement.
 * Les propositions ne vivent qu'en mémoire (jamais dans le stockage local ni l'URL).
 */
import { useCallback, useSyncExternalStore } from 'react';

import type { SuggestionObjectif } from './logique';

const propositions = new Map<string, SuggestionObjectif[]>();
const abonnes = new Set<() => void>();

function notifier(): void {
  for (const a of abonnes) a();
}

function abonner(rappel: () => void): () => void {
  abonnes.add(rappel);
  return () => abonnes.delete(rappel);
}

/** Propose un objectif (avec ses étapes éventuelles) au plan du dossier `dossierId`. */
export function proposerObjectifAuPlan(dossierId: string, suggestion: SuggestionObjectif): void {
  propositions.set(dossierId, [...(propositions.get(dossierId) ?? []), suggestion]);
  notifier();
}

/** Première proposition en attente pour ce dossier, et de quoi la retirer une fois traitée. */
export function usePropositionPlan(dossierId: string): {
  proposition: SuggestionObjectif | null;
  retirer: () => void;
} {
  const proposition = useSyncExternalStore(
    abonner,
    () => propositions.get(dossierId)?.[0] ?? null,
    () => null,
  );
  const retirer = useCallback(() => {
    const reste = (propositions.get(dossierId) ?? []).slice(1);
    if (reste.length > 0) propositions.set(dossierId, reste);
    else propositions.delete(dossierId);
    notifier();
  }, [dossierId]);
  return { proposition, retirer };
}
