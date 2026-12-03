import { describe, expect, it } from 'vitest';

import { codeErreur, MESSAGE_CONNEXION_REFUSEE, messageErreurAuth, messageErreurConnexion } from './erreurs';

describe('messages d’erreur d’authentification', () => {
  it('ne révèle pas l’existence d’un compte', () => {
    const inconnu = messageErreurAuth({ code: 'auth/user-not-found' });
    expect(inconnu).toBe(messageErreurAuth({ code: 'auth/wrong-password' }));
    expect(inconnu).toBe(messageErreurAuth({ code: 'auth/invalid-credential' }));
  });

  it('traduit et se replie sur un message générique', () => {
    expect(messageErreurAuth({ code: 'auth/too-many-requests' })).toMatch(/tentatives/);
    expect(messageErreurAuth(new Error('boom'))).toBe('La connexion a échoué. Réessayez.');
    expect(codeErreur('texte')).toBe('');
  });
});

describe('messageErreurConnexion (S-26)', () => {
  it('même message pour compte inconnu, mot de passe erroné et compte désactivé', () => {
    for (const code of [
      'auth/user-not-found',
      'auth/wrong-password',
      'auth/invalid-credential',
      'auth/invalid-login-credentials',
      'auth/user-disabled',
    ]) {
      expect(messageErreurConnexion({ code })).toBe(MESSAGE_CONNEXION_REFUSEE);
    }
  });
  it('garde les autres messages (réseau, débit)', () => {
    expect(messageErreurConnexion({ code: 'auth/network-request-failed' })).toMatch(/Internet/);
  });
});
