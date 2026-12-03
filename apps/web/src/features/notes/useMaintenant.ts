'use client';

import { useEffect, useState } from 'react';

/**
 * Instant courant (ms) rafraîchi périodiquement (compte à rebours de modification).
 * Vaut `null` avant le premier effet : pas d'écart d'horloge au rendu statique.
 */
export function useMaintenant(intervalleMs = 30_000): number | null {
  const [maintenant, setMaintenant] = useState<number | null>(null);
  useEffect(() => {
    const maj = () => setMaintenant(Date.now());
    const premier = setTimeout(maj, 0);
    const id = setInterval(maj, intervalleMs);
    return () => {
      clearTimeout(premier);
      clearInterval(id);
    };
  }, [intervalleMs]);
  return maintenant;
}
