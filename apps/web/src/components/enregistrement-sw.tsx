'use client';

import { useEffect } from 'react';
import { toast } from 'sonner';
import { Workbox } from 'workbox-window';

/** Garde-fou contre une boucle de rechargement : une seule activation automatique par onglet et par minute. */
const CLE_ACTIVATION = 'diane.swActivationAuto';
const DELAI_ACTIVATION_MS = 60_000;

function activationAutoPermise(): boolean {
  try {
    const dernier = Number(sessionStorage.getItem(CLE_ACTIVATION) ?? 0);
    if (Date.now() - dernier < DELAI_ACTIVATION_MS) return false;
    sessionStorage.setItem(CLE_ACTIVATION, String(Date.now()));
    return true;
  } catch {
    return false;
  }
}

/**
 * Enregistre le service worker généré au build (`out/sw.js`, voir scripts/generer-sw.mjs).
 * Production uniquement. Le nouveau service worker attend (`skipWaiting: false`).
 *
 * - Nouvelle version déjà en attente à l'ouverture de la page : elle est activée tout de suite et la page est
 *   rechargée. Rien n'a encore été saisi, et l'ancienne version peut ne plus correspondre à l'API ni aux règles
 *   déployées (correctifs de sécurité compris).
 * - Nouvelle version arrivée pendant l'utilisation : l'utilisateur choisit le moment (saisie en cours).
 */
export function EnregistrementServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return;

    const wb = new Workbox('/sw.js', { scope: '/' });
    const activer = () => {
      wb.addEventListener('controlling', () => window.location.reload());
      wb.messageSkipWaiting();
    };
    wb.addEventListener('waiting', (evenement) => {
      if (evenement.wasWaitingBeforeRegister && activationAutoPermise()) {
        activer();
        return;
      }
      toast('Une nouvelle version de Diane est disponible.', {
        id: 'mise-a-jour-sw',
        duration: Infinity,
        action: { label: 'Mettre à jour', onClick: activer },
      });
    });
    // L'application reste utilisable sans service worker (navigateur intégré, mode privé strict…).
    wb.register().catch(() => undefined);
  }, []);

  return null;
}
