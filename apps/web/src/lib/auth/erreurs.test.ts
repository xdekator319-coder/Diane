import { describe, expect, it } from 'vitest';

import { codeErreur, messageErreurAuth } from './erreurs';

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
