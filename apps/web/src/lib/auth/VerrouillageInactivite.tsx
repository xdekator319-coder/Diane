'use client';

import { useEffect, useRef } from 'react';
import { toast } from 'sonner';

import { useAuth } from '@/lib/auth/AuthProvider';
import { doitVerrouiller } from '@/lib/auth/redirections';
import { deconnecter } from '@/lib/auth/session';

const CLE_ACTIVITE = 'diane.derniereActivite';
const EVENEMENTS = ['pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll'] as const;
const INTERVALLE_VERIFICATION_MS = 15_000;
const PREAVIS_MS = 60_000;

function lireActivite(): number {
  const v = Number(localStorage.getItem(CLE_ACTIVITE));
  return Number.isFinite(v) && v > 0 ? v : Date.now();
}

/**
 * Verrouillage après inactivité (`config/securite.verrouillageInactiviteMin`).
 *
 * L'activité est partagée entre onglets (localStorage). À l'échéance, la session est fermée SANS purge
 * du cache (les écritures en file sont conservées) — et UNIQUEMENT SI L'APPAREIL EST EN LIGNE :
 * hors-ligne, se reconnecter (mot de passe + code 2FA) est impossible ; déconnecter un intervenant en
 * visite à domicile ou en zone blanche le priverait des dossiers pré-chargés et des notes en cours.
 * Le risque résiduel (appareil hors-ligne laissé déverrouillé) est couvert par le verrouillage de
 * l'appareil lui-même ; le verrouillage s'applique dès le retour du réseau si le délai est dépassé.
 */
export function VerrouillageInactivite() {
  const { config, statut } = useAuth();
  const delaiMinutes = config.securite.verrouillageInactiviteMin;
  const preavisAffiche = useRef(false);

  useEffect(() => {
    if (statut !== 'pret' || !(delaiMinutes > 0)) return;
    let derniereEcriture = 0;
    const marquer = () => {
      const maintenant = Date.now();
      preavisAffiche.current = false;
      // Limite les écritures dans localStorage (au plus toutes les 5 s).
      if (maintenant - derniereEcriture > 5_000) {
        derniereEcriture = maintenant;
        localStorage.setItem(CLE_ACTIVITE, String(maintenant));
      }
    };
    marquer();

    const verifier = () => {
      const derniereActivite = lireActivite();
      const maintenant = Date.now();
      const entree = { derniereActivite, maintenant, delaiMinutes, enLigne: navigator.onLine };
      if (doitVerrouiller(entree)) {
        void deconnecter({ purger: false, motif: 'inactivite' });
        return;
      }
      const restant = derniereActivite + delaiMinutes * 60_000 - maintenant;
      if (navigator.onLine && restant <= PREAVIS_MS && !preavisAffiche.current) {
        preavisAffiche.current = true;
        toast.warning('Votre session va se fermer dans une minute pour cause d’inactivité.', {
          action: { label: 'Rester connecté·e', onClick: marquer },
        });
      }
    };

    for (const e of EVENEMENTS) window.addEventListener(e, marquer, { passive: true });
    const surVisibilite = () => document.visibilityState === 'visible' && verifier();
    document.addEventListener('visibilitychange', surVisibilite);
    window.addEventListener('online', verifier);
    const minuterie = setInterval(verifier, INTERVALLE_VERIFICATION_MS);
    return () => {
      for (const e of EVENEMENTS) window.removeEventListener(e, marquer);
      document.removeEventListener('visibilitychange', surVisibilite);
      window.removeEventListener('online', verifier);
      clearInterval(minuterie);
    };
  }, [statut, delaiMinutes]);

  return null;
}
