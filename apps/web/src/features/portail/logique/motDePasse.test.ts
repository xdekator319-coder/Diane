import { requeteInscriptionSchema } from '@diane/shared';
import { describe, expect, it } from 'vitest';

import { evaluerMotDePasse, messageMotDePasse } from './motDePasse';

describe('politique de mot de passe', () => {
  it('exige 12 caractères, majuscule, minuscule et chiffre', () => {
    expect(evaluerMotDePasse('').niveau).toBe(0);
    expect(evaluerMotDePasse('abc').valide).toBe(false);
    expect(evaluerMotDePasse('abcdefghijk1').criteres.majuscule).toBe(false);
    expect(evaluerMotDePasse('ABCDEFGHIJK1').criteres.minuscule).toBe(false);
    expect(evaluerMotDePasse('Abcdefghijkl').criteres.chiffre).toBe(false);
    expect(evaluerMotDePasse('Abcdefghijk1').valide).toBe(true);
  });

  it('gradue la robustesse', () => {
    expect(evaluerMotDePasse('a').niveau).toBe(1);
    expect(evaluerMotDePasse('Abcdefgh1').niveau).toBe(2);
    expect(evaluerMotDePasse('Abcdefghijk1').niveau).toBe(3);
    expect(evaluerMotDePasse('Abcdefghijk1!').niveau).toBe(4);
    expect(evaluerMotDePasse('Abcdefghijklmno1').niveau).toBe(4);
  });

  it('reconnaît les lettres accentuées', () => {
    expect(evaluerMotDePasse('Éléphantrose9').valide).toBe(true);
  });

  it('donne un message pour le premier critère manquant', () => {
    expect(messageMotDePasse('')).toMatch(/Choisissez/);
    expect(messageMotDePasse('Abc1')).toMatch(/12 caractères/);
    expect(messageMotDePasse('abcdefghijk1')).toMatch(/majuscule/);
    expect(messageMotDePasse('Abcdefghijk1')).toBeNull();
  });

  it('un mot de passe valide ici est accepté par le schéma de l’API', () => {
    const r = requeteInscriptionSchema.safeParse({
      courriel: 'personne@exemple.org',
      motDePasse: 'Abcdefghijk1',
      prenom: 'A',
      nom: 'B',
      accepteConditions: true,
    });
    expect(r.success).toBe(true);
  });
});
