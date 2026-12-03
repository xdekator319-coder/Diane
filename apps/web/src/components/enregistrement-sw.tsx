'use client';

import { useEffect } from 'react';
import { toast } from 'sonner';
import { Workbox } from 'workbox-window';

/**
 * Enregistre le service worker généré au build (`out/sw.js`, voir scripts/generer-sw.mjs).
 * Production uniquement. Le nouveau service worker attend (`skipWaiting: false`) :
 * l'utilisateur choisit quand activer la nouvelle version.
 */
export function EnregistrementServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return;

    const wb = new Workbox('/sw.js', { scope: '/' });
    wb.addEventListener('waiting', () => {
      toast('Une nouvelle version de Diane est disponible.', {
        id: 'mise-a-jour-sw',
        duration: Infinity,
        action: {
          label: 'Mettre à jour',
          onClick: () => {
            wb.addEventListener('controlling', () => window.location.reload());
            wb.messageSkipWaiting();
          },
        },
      });
    });
    // L'application reste utilisable sans service worker (navigateur intégré, mode privé strict…).
    wb.register().catch(() => undefined);
  }, []);

  return null;
}
