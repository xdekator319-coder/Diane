/**
 * Test d'exemple : les règles provisoires refusent tout.
 * À remplacer/compléter par les tests de la matrice docs/ARCHITECTURE.md §3.2.
 */
import { assertFails, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { afterAll, beforeAll, describe, it } from 'vitest';

import { creerEnvironnement, SOUS_EMULATEUR } from './outils';

describe.skipIf(!SOUS_EMULATEUR)('règles provisoires (tout refusé)', () => {
  let env: RulesTestEnvironment;

  beforeAll(async () => {
    env = await creerEnvironnement();
  });

  afterAll(async () => {
    await env?.cleanup();
  });

  it('refuse la lecture à un utilisateur non connecté', async () => {
    const db = env.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(db, 'config/portail')));
  });

  it('refuse l’écriture à un utilisateur connecté', async () => {
    const db = env.authenticatedContext('uid-test', { role: 'superadmin' }).firestore();
    await assertFails(setDoc(doc(db, 'dossiers/d1'), { numero: 'D-250101-ABCD' }));
  });
});
