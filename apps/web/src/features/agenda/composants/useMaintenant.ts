'use client';

import { useEffect, useState } from 'react';

/** Heure courante, rafraîchie périodiquement (ligne « maintenant », jour courant). */
export function useMaintenant(intervalleMs = 60_000): Date {
  const [maintenant, setMaintenant] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setMaintenant(new Date()), intervalleMs);
    return () => clearInterval(id);
  }, [intervalleMs]);
  return maintenant;
}
