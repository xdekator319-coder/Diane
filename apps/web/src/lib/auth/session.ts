'use client';

/**
 * Actions de session : connexion (avec second facteur TOTP), activation du 2FA, réinitialisation du
 * mot de passe, déconnexion (avec purge du cache local). API vérifiée contre firebase 13.4
 * (`@firebase/auth` : getMultiFactorResolver, TotpMultiFactorGenerator, multiFactor).
 */
import { reponseConnexionSchema } from '@diane/shared';
import {
  getMultiFactorResolver,
  multiFactor,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  TotpMultiFactorGenerator,
  type MultiFactorError,
  type MultiFactorResolver,
  type TotpSecret,
  type User,
} from 'firebase/auth';
import { clearIndexedDbPersistence, terminate } from 'firebase/firestore';
import { useSyncExternalStore } from 'react';

import { appelApi } from '@/lib/api';
import { definirActeurJournal } from '@/lib/audit';
import { codeErreur } from '@/lib/auth/erreurs';
import { CHEMINS, lienConnexion, planVerrouillage, type MotifConnexion } from '@/lib/auth/redirections';
import { obtenirAuth, obtenirFirestore, oublierFirestore } from '@/lib/firebase';
import { aDesEcrituresEnAttente } from '@/lib/hors-ligne/ecritures';
import { compterFileTeleversement, purgerFileTeleversement } from '@/lib/hors-ligne/file-televersement';
import { oublierDossiersHorsLigne } from '@/lib/hors-ligne/prechargement';

// ---------------------------------------------------------------------------
// Résolveur du second facteur (conservé en mémoire entre /connexion et /connexion/second-facteur)
// ---------------------------------------------------------------------------

let resolveur: MultiFactorResolver | null = null;
const abonnesResolveur = new Set<() => void>();

function definirResolveur(r: MultiFactorResolver | null): void {
  resolveur = r;
  for (const a of abonnesResolveur) a();
}

/** Résolveur MFA en attente (perdu si la page est rechargée : il faut alors se reconnecter). */
export function resolveurEnAttente(): MultiFactorResolver | null {
  return resolveur;
}

/** Hook : vrai si une connexion attend son second facteur. */
export function useSecondFacteurEnAttente(): boolean {
  return useSyncExternalStore(
    (rappel) => {
      abonnesResolveur.add(rappel);
      return () => abonnesResolveur.delete(rappel);
    },
    () => resolveur !== null,
    () => false,
  );
}

/** Abandonne une connexion en attente de second facteur. */
export function abandonnerSecondFacteur(): void {
  definirResolveur(null);
}

// ---------------------------------------------------------------------------
// Connexion
// ---------------------------------------------------------------------------

let connexionRecente = false;

/** Lu une seule fois par l'AuthProvider pour journaliser la connexion (POST /api/session/connexion). */
export function consommerConnexionRecente(): boolean {
  const v = connexionRecente;
  connexionRecente = false;
  return v;
}

/** Journalise la connexion côté serveur et met à jour `derniereConnexion` (au mieux, sans bloquer). */
export function signalerConnexion(): void {
  appelApi('POST', '/session/connexion', { corps: {}, schema: reponseConnexionSchema }).catch(
    (e: unknown) => {
      console.warn('[session] Journalisation de la connexion impossible', e);
    },
  );
}

export type ResultatConnexion = 'connecte' | 'second_facteur';

/**
 * Connexion courriel + mot de passe.
 * - `connecte` : session ouverte (l'AuthProvider prend le relais) ;
 * - `second_facteur` : un facteur TOTP est inscrit → aller sur `/connexion/second-facteur/`.
 * @throws erreur Firebase (à traduire avec `messageErreurAuth`).
 */
export async function connecter(courriel: string, motDePasse: string): Promise<ResultatConnexion> {
  const auth = obtenirAuth();
  definirResolveur(null);
  try {
    await signInWithEmailAndPassword(auth, courriel.trim(), motDePasse);
    connexionRecente = true;
    return 'connecte';
  } catch (e) {
    if (codeErreur(e) === 'auth/multi-factor-auth-required') {
      const r = getMultiFactorResolver(auth, e as MultiFactorError);
      if (!r.hints.some((h) => h.factorId === TotpMultiFactorGenerator.FACTOR_ID)) {
        // Seul le TOTP est pris en charge (pas de SMS : payant et non retenu).
        throw Object.assign(new Error('Facteur non pris en charge'), {
          code: 'auth/unsupported-first-factor',
        });
      }
      definirResolveur(r);
      return 'second_facteur';
    }
    throw e;
  }
}

/**
 * Valide le code TOTP de l'application d'authentification et termine la connexion.
 * @throws `auth/invalid-verification-code`, `auth/invalid-multi-factor-session`…
 */
export async function verifierSecondFacteur(code: string): Promise<void> {
  const r = resolveur;
  if (!r) throw Object.assign(new Error('Session expirée'), { code: 'auth/invalid-multi-factor-session' });
  const indice = r.hints.find((h) => h.factorId === TotpMultiFactorGenerator.FACTOR_ID);
  if (!indice) throw Object.assign(new Error('Aucun TOTP'), { code: 'auth/multi-factor-info-not-found' });
  const assertion = TotpMultiFactorGenerator.assertionForSignIn(indice.uid, code.trim());
  await r.resolveSignIn(assertion);
  connexionRecente = true;
  definirResolveur(null);
}

/**
 * Demande de réinitialisation du mot de passe. Ne lève JAMAIS d'erreur liée à l'existence du compte :
 * l'interface affiche toujours le même message neutre. Seules les erreurs réseau sont signalées.
 */
export async function demanderReinitialisation(courriel: string): Promise<'ok' | 'reseau'> {
  try {
    await sendPasswordResetEmail(obtenirAuth(), courriel.trim(), {
      url: `${window.location.origin}${CHEMINS.connexion}`,
    });
  } catch (e) {
    if (codeErreur(e) === 'auth/network-request-failed') return 'reseau';
    // Autres erreurs (compte inconnu, débit…) : volontairement silencieuses.
  }
  return 'ok';
}

// ---------------------------------------------------------------------------
// Activation du 2FA TOTP
// ---------------------------------------------------------------------------

/** Vrai si l'utilisateur a un facteur TOTP inscrit. */
export function aUnFacteurTotp(utilisateur: User): boolean {
  return multiFactor(utilisateur).enrolledFactors.some(
    (f) => f.factorId === TotpMultiFactorGenerator.FACTOR_ID,
  );
}

/** Identifiants des facteurs TOTP inscrits (capturés avant un remplacement). */
export function facteursTotp(utilisateur: User): string[] {
  return multiFactor(utilisateur)
    .enrolledFactors.filter((f) => f.factorId === TotpMultiFactorGenerator.FACTOR_ID)
    .map((f) => f.uid);
}

/**
 * Retire des facteurs (remplacement : l'ANCIEN facteur, une fois le nouveau inscrit — le compte n'est
 * jamais sans facteur). Exige une connexion récente. Firebase peut révoquer la session courante
 * (`auth/user-token-expired`) : l'appelant déconnecte alors proprement.
 */
export async function retirerFacteurs(utilisateur: User, uids: readonly string[]): Promise<void> {
  for (const uid of uids) await multiFactor(utilisateur).unenroll(uid);
}

/** Prépare l'inscription : secret TOTP + URL `otpauth://` (à afficher en QR code et en clair). */
export async function preparerInscriptionTotp(
  utilisateur: User,
  emetteur: string,
): Promise<{ secret: TotpSecret; urlOtpauth: string }> {
  const session = await multiFactor(utilisateur).getSession();
  const secret = await TotpMultiFactorGenerator.generateSecret(session);
  const urlOtpauth = secret.generateQrCodeUrl(utilisateur.email ?? undefined, emetteur);
  return { secret, urlOtpauth };
}

/**
 * Termine l'inscription avec le premier code, puis rafraîchit le jeton.
 * Renvoie `true` si la session courante est désormais validée par le second facteur
 * (`firebase.sign_in_second_factor === 'totp'`) ; `false` → il faut se reconnecter.
 */
export async function finaliserInscriptionTotp(
  utilisateur: User,
  secret: TotpSecret,
  code: string,
): Promise<boolean> {
  const assertion = TotpMultiFactorGenerator.assertionForEnrollment(secret, code.trim());
  await multiFactor(utilisateur).enroll(assertion, 'Application d’authentification');
  const jeton = await utilisateur.getIdTokenResult(true);
  return jeton.claims.firebase?.sign_in_second_factor === TotpMultiFactorGenerator.FACTOR_ID;
}

/** Renvoie le courriel de vérification de l'adresse (préalable à l'inscription du 2FA). */
export async function envoyerVerificationCourriel(
  utilisateur: User,
  retour: string = CHEMINS.activer2fa,
): Promise<void> {
  await sendEmailVerification(utilisateur, { url: `${window.location.origin}${retour}` });
}

// ---------------------------------------------------------------------------
// Déconnexion
// ---------------------------------------------------------------------------

const CANAL_SESSION = 'diane-session';

/**
 * Écoute les déconnexions faites dans un autre onglet : cet onglet libère Firestore (pour permettre la
 * purge du cache) puis recharge. Appelé une fois par l'AuthProvider.
 */
export function ecouterDeconnexionAutresOnglets(): () => void {
  if (typeof BroadcastChannel === 'undefined') return () => undefined;
  const canal = new BroadcastChannel(CANAL_SESSION);
  canal.onmessage = (evenement: MessageEvent<unknown>) => {
    if (evenement.data !== 'deconnexion') return;
    void (async () => {
      try {
        await terminate(obtenirFirestore());
      } catch {
        /* déjà terminé */
      }
      window.location.replace(CHEMINS.connexion);
    })();
  };
  return () => canal.close();
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

function diffuserDeconnexion(): void {
  if (typeof BroadcastChannel === 'undefined') return;
  const canal = new BroadcastChannel(CANAL_SESSION);
  canal.postMessage('deconnexion');
  canal.close();
}

/** Arrête Firestore puis supprime son cache IndexedDB (les autres onglets le libèrent après le message). */
async function purgerCacheFirestore(): Promise<void> {
  const db = obtenirFirestore();
  try {
    await terminate(db);
  } catch {
    /* déjà terminé */
  }
  oublierFirestore();
  for (let essai = 0; essai < 3; essai++) {
    try {
      await clearIndexedDbPersistence(db);
      break;
    } catch (e) {
      if (essai === 2) console.error('[session] Purge du cache Firestore impossible', e);
      await pause(500 * (essai + 1));
    }
  }
}

/**
 * Déconnexion.
 * - `purger` (défaut) : arrêt de Firestore et suppression du cache local (`clearIndexedDbPersistence`),
 *   de la file de téléversement chiffrée et de la liste des dossiers hors-ligne, puis rechargement.
 *   ⚠ Les écritures non synchronisées sont PERDUES : vérifiez `aDesEcrituresEnAttente()` avant et
 *   demandez confirmation (le menu utilisateur le fait).
 * - `purger: false` (verrouillage pour inactivité) : simple fin de session, le cache est conservé.
 */
export async function deconnecter(options: { purger?: boolean; motif?: MotifConnexion } = {}): Promise<void> {
  const purger = options.purger ?? true;
  definirActeurJournal(null);
  definirResolveur(null);
  try {
    await signOut(obtenirAuth());
  } catch {
    /* session déjà fermée */
  }
  if (purger) {
    diffuserDeconnexion();
    await purgerCacheFirestore();
    await purgerFileTeleversement().catch(() => undefined);
    oublierDossiersHorsLigne();
  }
  window.location.replace(lienConnexion(undefined, options.motif ?? (purger ? 'deconnexion' : undefined)));
}

/**
 * Verrouillage pour inactivité (S-14), en ligne comme hors ligne. L'appelant a déjà masqué l'interface.
 * 1. En ligne, laisse jusqu'à 10 s aux écritures en file pour se synchroniser (le jeton est encore valide).
 * 2. Ferme la session (tous les onglets) et arrête Firestore.
 * 3. Purge le cache Firestore, la liste des dossiers hors ligne et la file de téléversement, SAUF ce qui
 *    contient des saisies non synchronisées (voir `planVerrouillage`) : celles-ci partiront à la prochaine
 *    connexion de la même personne. Limite : ce cache conservé reste lisible sur le disque (non chiffré).
 * 4. Recharge la page sur `/connexion/` : plus rien n'est en mémoire ni affiché.
 */
export async function verrouillerSession(): Promise<void> {
  const enLigne = typeof navigator === 'undefined' || navigator.onLine;
  const ecrituresEnAttente = await aDesEcrituresEnAttente(enLigne ? 10_000 : 500);
  const plan = planVerrouillage({
    ecrituresEnAttente,
    // En cas d'échec de lecture : prudence, la file (chiffrée) est conservée.
    fileNonVide: (await compterFileTeleversement().catch(() => 1)) > 0,
  });
  definirActeurJournal(null);
  definirResolveur(null);
  try {
    await signOut(obtenirAuth());
  } catch {
    /* session déjà fermée */
  }
  diffuserDeconnexion();
  if (plan.purgerCache) {
    await purgerCacheFirestore();
    oublierDossiersHorsLigne();
  } else {
    try {
      await terminate(obtenirFirestore());
    } catch {
      /* déjà terminé */
    }
    oublierFirestore();
  }
  if (plan.purgerFile) await purgerFileTeleversement().catch(() => undefined);
  window.location.replace(lienConnexion(undefined, 'inactivite'));
}
