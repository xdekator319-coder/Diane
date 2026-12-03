'use client';

import { MailCheck } from 'lucide-react';
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { CHEMINS, envoyerVerificationCourriel, useAuth } from '@/lib/auth';

const CLE_ENVOI = 'diane.verificationCourrielEnvoyee';

// Comptes dont la confirmation a été constatée pendant la visite (après `reload()`). L'objet `User` de
// Firebase est modifié sur place : sans ce signal partagé, les écrans qui attendent la confirmation
// (pré-demande, réservation) ne se mettraient pas à jour.
const confirmes = new Set<string>();
const abonnes = new Set<() => void>();

function signalerConfirmation(uid: string) {
  confirmes.add(uid);
  for (const f of abonnes) f();
}

function abonner(f: () => void) {
  abonnes.add(f);
  return () => {
    abonnes.delete(f);
  };
}

/** Vrai quand l'adresse courriel du compte connecté est confirmée (ou vient de l'être). */
export function useCourrielConfirme(): boolean {
  const { utilisateurFirebase } = useAuth();
  const uid = utilisateurFirebase?.uid ?? null;
  const signale = useSyncExternalStore(
    abonner,
    () => uid !== null && confirmes.has(uid),
    () => false,
  );
  return !!utilisateurFirebase && (utilisateurFirebase.emailVerified || signale);
}

/**
 * Rappel de vérification de l'adresse courriel d'un compte du portail créé par auto-inscription.
 * Un courriel de confirmation est envoyé une fois par session de navigation ; la personne peut le redemander.
 * Tant que l'adresse n'est pas confirmée, le compte ne peut ni déposer de pré-demande ni réserver en ligne.
 */
export function VerificationCourriel({ message }: { message?: ReactNode } = {}) {
  const { utilisateurFirebase } = useAuth();
  const [etat, definirEtat] = useState<'repos' | 'envoi' | 'envoye' | 'erreur'>('repos');
  const confirme = useCourrielConfirme();
  const tente = useRef(false);

  const aVerifier = !!utilisateurFirebase && !confirme;

  // Adresse confirmée : le jeton en cours peut encore porter l'ancien état (jusqu'à une heure). On le
  // renouvelle pour que l'API voie tout de suite la confirmation.
  useEffect(() => {
    if (!utilisateurFirebase?.emailVerified) return;
    utilisateurFirebase
      .getIdTokenResult()
      .then((r) => (r.claims.email_verified === true ? undefined : utilisateurFirebase.getIdToken(true)))
      .catch(() => undefined);
  }, [utilisateurFirebase]);

  // Retour sur l'onglet après avoir ouvert le lien ailleurs : on relit l'état du compte.
  useEffect(() => {
    if (!aVerifier || !utilisateurFirebase) return;
    const relire = () => {
      if (document.visibilityState !== 'visible') return;
      utilisateurFirebase
        .reload()
        .then(async () => {
          if (!utilisateurFirebase.emailVerified) return;
          await utilisateurFirebase.getIdToken(true);
          signalerConfirmation(utilisateurFirebase.uid);
        })
        .catch(() => undefined);
    };
    document.addEventListener('visibilitychange', relire);
    return () => document.removeEventListener('visibilitychange', relire);
  }, [aVerifier, utilisateurFirebase]);

  const envoyer = async () => {
    if (!utilisateurFirebase) return;
    definirEtat('envoi');
    try {
      await envoyerVerificationCourriel(utilisateurFirebase, CHEMINS.portail);
      definirEtat('envoye');
    } catch {
      // Trop de demandes rapprochées, ou réseau absent : la personne pourra réessayer.
      definirEtat('erreur');
    }
  };

  useEffect(() => {
    if (!aVerifier || tente.current) return;
    tente.current = true;
    try {
      if (window.sessionStorage.getItem(CLE_ENVOI) === utilisateurFirebase?.uid) return;
      window.sessionStorage.setItem(CLE_ENVOI, utilisateurFirebase?.uid ?? '');
    } catch {
      // Stockage de session indisponible : on envoie quand même une fois pour cette page.
    }
    if (!utilisateurFirebase) return;
    // Envoi unique à l'arrivée sur le portail ; l'état n'est mis à jour qu'à l'issue de l'envoi.
    envoyerVerificationCourriel(utilisateurFirebase, CHEMINS.portail).then(
      () => definirEtat('envoye'),
      () => definirEtat('erreur'),
    );
  }, [aVerifier, utilisateurFirebase]);

  if (!aVerifier) return null;

  return (
    <Alert>
      <MailCheck aria-hidden="true" />
      <AlertTitle>Confirmez votre adresse courriel</AlertTitle>
      <AlertDescription>
        <p>
          Nous vous avons envoyé un courriel avec un lien de confirmation. Ouvrez-le pour protéger votre
          compte, puis revenez sur cette page.
        </p>
        {message && <p className="mt-2">{message}</p>}
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <Button type="button" variant="outline" disabled={etat === 'envoi'} onClick={() => void envoyer()}>
            Renvoyer le courriel
          </Button>
          <span role="status" className="text-sm">
            {etat === 'envoye' && 'Courriel envoyé.'}
            {etat === 'erreur' && 'Envoi impossible pour le moment. Réessayez dans quelques minutes.'}
          </span>
        </div>
      </AlertDescription>
    </Alert>
  );
}
