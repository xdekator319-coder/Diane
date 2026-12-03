'use client';

import { LockIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { useAuth } from '@/lib/auth/AuthProvider';
import { doitVerrouiller } from '@/lib/auth/redirections';
import { verrouillerSession } from '@/lib/auth/session';

const CLE_ACTIVITE = 'diane.derniereActivite';
const EVENEMENTS = ['pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll'] as const;
const INTERVALLE_VERIFICATION_MS = 15_000;
/** Préavis avant verrouillage (WCAG 2.2.1 : au moins 20 s pour prolonger d'une action simple). */
const PREAVIS_MS = 120_000;

function lireActivite(): number {
  const v = Number(localStorage.getItem(CLE_ACTIVITE));
  return Number.isFinite(v) && v > 0 ? v : Date.now();
}

/**
 * Verrouillage après inactivité (`config/securite.verrouillageInactiviteMin`).
 *
 * L'activité est partagée entre onglets (localStorage). Deux minutes avant l'échéance, une boîte de
 * dialogue modale (focus sur « Rester connecté·e ») prévient : elle est annoncée par les lecteurs
 * d'écran, y compris en mode navigation où les flèches ne produisent aucun événement (Q-42).
 *
 * À l'échéance — en ligne COMME HORS LIGNE (S-14) — l'interface est immédiatement masquée, puis
 * `verrouillerSession()` ferme la session, purge le cache local (sauf saisies non synchronisées) et
 * recharge la page : plus aucune donnée n'est affichée ni en mémoire. Hors ligne, la reconnexion
 * attendra le retour du réseau ; les écritures en file ne sont pas perdues.
 */
export function VerrouillageInactivite() {
  const { config, statut } = useAuth();
  const delaiMinutes = config.securite.verrouillageInactiviteMin;
  const [preavis, setPreavis] = useState(false);
  const [verrouille, setVerrouille] = useState(false);
  const marquerRef = useRef<() => void>(() => undefined);
  const verrouillerRef = useRef<() => void>(() => undefined);

  useEffect(() => {
    if (statut !== 'pret' || !(delaiMinutes > 0)) return;
    let derniereEcriture = 0;
    let enCours = false;
    const marquer = (forcer = false) => {
      if (enCours) return;
      const maintenant = Date.now();
      setPreavis(false);
      // Limite les écritures dans localStorage (au plus toutes les 5 s).
      if (forcer || maintenant - derniereEcriture > 5_000) {
        derniereEcriture = maintenant;
        localStorage.setItem(CLE_ACTIVITE, String(maintenant));
      }
    };
    const verrouiller = () => {
      if (enCours) return;
      enCours = true;
      setPreavis(false);
      setVerrouille(true);
      void verrouillerSession();
    };
    marquerRef.current = () => marquer(true);
    verrouillerRef.current = verrouiller;
    marquer(true);

    const verifier = () => {
      if (enCours) return;
      const derniereActivite = lireActivite();
      const maintenant = Date.now();
      if (doitVerrouiller({ derniereActivite, maintenant, delaiMinutes })) {
        verrouiller();
        return;
      }
      const restant = derniereActivite + delaiMinutes * 60_000 - maintenant;
      if (restant <= PREAVIS_MS) setPreavis(true);
    };

    const surActivite = () => marquer();
    for (const e of EVENEMENTS) window.addEventListener(e, surActivite, { passive: true });
    const surVisibilite = () => document.visibilityState === 'visible' && verifier();
    document.addEventListener('visibilitychange', surVisibilite);
    // Un autre onglet a prolongé la session : fermer le préavis ici aussi.
    const surStockage = (e: StorageEvent) => e.key === CLE_ACTIVITE && verifier();
    window.addEventListener('storage', surStockage);
    const minuterie = setInterval(verifier, INTERVALLE_VERIFICATION_MS);
    return () => {
      for (const e of EVENEMENTS) window.removeEventListener(e, surActivite);
      document.removeEventListener('visibilitychange', surVisibilite);
      window.removeEventListener('storage', surStockage);
      clearInterval(minuterie);
    };
  }, [statut, delaiMinutes]);

  if (verrouille) {
    // Écran opaque immédiat : rien ne reste lisible pendant la purge (quelques secondes) et le rechargement.
    return (
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="titre-verrouillage"
        className="bg-background fixed inset-0 z-[200] flex flex-col items-center justify-center gap-3 p-6 text-center"
      >
        <LockIcon aria-hidden className="text-muted-foreground size-10" />
        <p id="titre-verrouillage" className="text-lg font-semibold">
          Session verrouillée pour cause d’inactivité
        </p>
        <p className="text-muted-foreground max-w-prose text-sm">
          Fermeture sécurisée en cours… Vous devrez vous reconnecter (connexion Internet nécessaire).
        </p>
      </div>
    );
  }

  return (
    <AlertDialog open={preavis} onOpenChange={(ouvert) => !ouvert && marquerRef.current()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Votre session va bientôt se verrouiller</AlertDialogTitle>
          <AlertDialogDescription>
            Sans activité de votre part, la session se verrouillera dans moins de deux minutes pour protéger
            les données. Les saisies non synchronisées sont conservées.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogAction variant="outline" onClick={() => verrouillerRef.current()}>
            Verrouiller maintenant
          </AlertDialogAction>
          <AlertDialogCancel variant="default" autoFocus onClick={() => marquerRef.current()}>
            Rester connecté·e
          </AlertDialogCancel>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
