'use client';

/**
 * Changement du mot de passe avec ré-authentification (mot de passe actuel, puis code TOTP si le
 * second facteur est inscrit). API vérifiée contre firebase 13 (`reauthenticateWithCredential`,
 * `getMultiFactorResolver`, `TotpMultiFactorGenerator`, `updatePassword`).
 */
import {
  EmailAuthProvider,
  getMultiFactorResolver,
  reauthenticateWithCredential,
  TotpMultiFactorGenerator,
  updatePassword,
  type MultiFactorError,
  type MultiFactorResolver,
  type User,
} from 'firebase/auth';

import { codeErreur, messageErreurAuth } from '@/lib/auth';
import { obtenirAuth } from '@/lib/firebase';

export type ResultatReauthentification =
  { etape: 'ok' } | { etape: 'second_facteur'; resolveur: MultiFactorResolver };

/** Ré-authentifie avec le mot de passe actuel. Si un facteur TOTP est inscrit, renvoie le résolveur à compléter. */
export async function reauthentifier(
  utilisateur: User,
  motDePasse: string,
): Promise<ResultatReauthentification> {
  if (!utilisateur.email) throw Object.assign(new Error('Courriel absent'), { code: 'auth/invalid-email' });
  try {
    await reauthenticateWithCredential(
      utilisateur,
      EmailAuthProvider.credential(utilisateur.email, motDePasse),
    );
    return { etape: 'ok' };
  } catch (e) {
    if (codeErreur(e) === 'auth/multi-factor-auth-required') {
      const resolveur = getMultiFactorResolver(obtenirAuth(), e as MultiFactorError);
      if (!resolveur.hints.some((h) => h.factorId === TotpMultiFactorGenerator.FACTOR_ID)) {
        throw Object.assign(new Error('Facteur non pris en charge'), {
          code: 'auth/unsupported-first-factor',
        });
      }
      return { etape: 'second_facteur', resolveur };
    }
    throw e;
  }
}

/** Termine la ré-authentification avec le code de l'application d'authentification. */
export async function completerSecondFacteur(resolveur: MultiFactorResolver, code: string): Promise<void> {
  const indice = resolveur.hints.find((h) => h.factorId === TotpMultiFactorGenerator.FACTOR_ID);
  if (!indice) throw Object.assign(new Error('Aucun TOTP'), { code: 'auth/multi-factor-info-not-found' });
  await resolveur.resolveSignIn(TotpMultiFactorGenerator.assertionForSignIn(indice.uid, code.trim()));
}

export async function definirNouveauMotDePasse(utilisateur: User, nouveau: string): Promise<void> {
  await updatePassword(utilisateur, nouveau);
}

const MESSAGES_SPECIFIQUES: Record<string, string> = {
  'auth/invalid-credential': 'Le mot de passe actuel est incorrect.',
  'auth/wrong-password': 'Le mot de passe actuel est incorrect.',
  'auth/invalid-login-credentials': 'Le mot de passe actuel est incorrect.',
  'auth/weak-password': 'Ce mot de passe est trop faible : respectez la politique de mot de passe.',
  'auth/password-does-not-meet-requirements':
    'Ce mot de passe ne respecte pas la politique de mot de passe de l’organisme.',
};

/** Message français d'une erreur du changement de mot de passe. */
export function messageErreurMotDePasse(e: unknown): string {
  return MESSAGES_SPECIFIQUES[codeErreur(e)] ?? messageErreurAuth(e);
}
