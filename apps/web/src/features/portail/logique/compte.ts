'use client';

/**
 * Changement du mot de passe de la personne : ré-authentification (mot de passe actuel, puis code de
 * l'application d'authentification si la validation en deux étapes est activée), puis mise à jour.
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

export type Reauthentification = { etape: 'ok' } | { etape: 'code'; resolveur: MultiFactorResolver };

export async function reauthentifier(utilisateur: User, motDePasse: string): Promise<Reauthentification> {
  if (!utilisateur.email) throw Object.assign(new Error('Courriel absent'), { code: 'auth/invalid-email' });
  try {
    await reauthenticateWithCredential(
      utilisateur,
      EmailAuthProvider.credential(utilisateur.email, motDePasse),
    );
    return { etape: 'ok' };
  } catch (e) {
    if (codeErreur(e) !== 'auth/multi-factor-auth-required') throw e;
    const resolveur = getMultiFactorResolver(obtenirAuth(), e as MultiFactorError);
    if (!resolveur.hints.some((h) => h.factorId === TotpMultiFactorGenerator.FACTOR_ID)) {
      throw Object.assign(new Error('Facteur non pris en charge'), { code: 'auth/unsupported-first-factor' });
    }
    return { etape: 'code', resolveur };
  }
}

export async function validerCode(resolveur: MultiFactorResolver, code: string): Promise<void> {
  const indice = resolveur.hints.find((h) => h.factorId === TotpMultiFactorGenerator.FACTOR_ID);
  if (!indice) throw Object.assign(new Error('Aucun TOTP'), { code: 'auth/multi-factor-info-not-found' });
  await resolveur.resolveSignIn(TotpMultiFactorGenerator.assertionForSignIn(indice.uid, code.trim()));
}

export function changerMotDePasse(utilisateur: User, nouveau: string): Promise<void> {
  return updatePassword(utilisateur, nouveau);
}

const MESSAGES: Record<string, string> = {
  'auth/invalid-credential': 'Votre mot de passe actuel n’est pas le bon. Vérifiez-le et réessayez.',
  'auth/wrong-password': 'Votre mot de passe actuel n’est pas le bon. Vérifiez-le et réessayez.',
  'auth/invalid-login-credentials': 'Votre mot de passe actuel n’est pas le bon. Vérifiez-le et réessayez.',
  'auth/invalid-verification-code':
    'Ce code n’est pas le bon ou a expiré. Saisissez le nouveau code affiché.',
  'auth/weak-password': 'Ce mot de passe est trop facile à deviner. Choisissez-en un plus long.',
  'auth/password-does-not-meet-requirements': 'Ce mot de passe ne respecte pas les règles demandées.',
};

export function messageErreurCompte(e: unknown): string {
  return MESSAGES[codeErreur(e)] ?? messageErreurAuth(e);
}
