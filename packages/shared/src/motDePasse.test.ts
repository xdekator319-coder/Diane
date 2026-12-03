import { describe, expect, it } from 'vitest';

import { requeteInscriptionSchema } from './api';
import {
  criteresMotDePasse,
  LONGUEUR_MIN_MOT_DE_PASSE,
  messageMotDePasse,
  motDePasseConforme,
  motDePasseSchema,
} from './motDePasse';

describe('politique de mot de passe (alignée sur Firebase Authentication)', () => {
  it('12 caractères minimum, une majuscule, une minuscule, un chiffre', () => {
    expect(LONGUEUR_MIN_MOT_DE_PASSE).toBe(12);
    expect(motDePasseConforme('UnMotDePasse2026')).toBe(true);
    expect(motDePasseConforme('Court1Aa')).toBe(false);
    expect(motDePasseConforme('sansmajuscule2026')).toBe(false);
    expect(motDePasseConforme('SANSMINUSCULE2026')).toBe(false);
    expect(motDePasseConforme('SansChiffreDuTout')).toBe(false);
    expect(motDePasseConforme(`Aa1${'x'.repeat(126)}`)).toBe(false);
  });

  it('détaille les critères et le premier message d’erreur', () => {
    expect(criteresMotDePasse('abc')).toEqual({
      longueur: false,
      majuscule: false,
      minuscule: true,
      chiffre: false,
    });
    expect(messageMotDePasse('')).toMatch(/Choisissez/);
    expect(messageMotDePasse('Aa1')).toMatch(/12 caractères/);
    expect(messageMotDePasse('aaaaaaaaaaaa1')).toMatch(/majuscule/);
    expect(messageMotDePasse('UnMotDePasse2026')).toBeNull();
  });

  it('compte les caractères Unicode (jamais plus permissif que Firebase)', () => {
    expect(motDePasseConforme('Éléphant2026')).toBe(true);
    expect(motDePasseConforme('Aa1😀😀😀😀😀😀😀😀')).toBe(false);
  });

  it('schéma zod et inscription du portail utilisent la même politique', () => {
    expect(motDePasseSchema.safeParse('UnMotDePasse2026').success).toBe(true);
    expect(motDePasseSchema.safeParse('motdepasse10').success).toBe(false);
    const inscription = (motDePasse: string) =>
      requeteInscriptionSchema.safeParse({
        courriel: 'personne@exemple.org',
        motDePasse,
        prenom: 'Prénom',
        nom: 'Nom',
        accepteConditions: true,
      }).success;
    expect(inscription('UnMotDePasse2026')).toBe(true);
    // Ancienne règle de l'API (10 caractères, lettres + chiffres) : désormais refusée.
    expect(inscription('motdepasse10')).toBe(false);
  });
});
