import { describe, expect, it } from 'vitest';

import { comparerUrgenceDecroissante, syntheseBesoins, urgenceGlobale, urgenceMax } from './urgence';

describe('urgenceGlobale', () => {
  it('null si aucun domaine évalué', () => {
    expect(urgenceGlobale({})).toBeNull();
    expect(urgenceGlobale({ logement: undefined })).toBeNull();
  });
  it('niveau maximal', () => {
    expect(urgenceGlobale({ logement: 'faible', alimentation: 'modere' })).toBe('modere');
    expect(urgenceGlobale({ logement: 'critique', alimentation: 'faible' })).toBe('critique');
    expect(urgenceGlobale({ emploi_formation: 'faible' })).toBe('faible');
  });
  it('deux « élevé » ou plus → au moins « élevé »', () => {
    expect(urgenceGlobale({ logement: 'eleve', alimentation: 'eleve', finances_droits: 'faible' })).toBe(
      'eleve',
    );
    expect(urgenceGlobale({ logement: 'eleve', alimentation: 'eleve', finances_droits: 'critique' })).toBe(
      'critique',
    );
  });
});

describe('utilitaires', () => {
  it('urgenceMax et tri décroissant', () => {
    expect(urgenceMax('faible', 'eleve')).toBe('eleve');
    expect(
      ['faible', null, 'critique', 'modere'].sort((a, b) =>
        comparerUrgenceDecroissante(a as never, b as never),
      ),
    ).toEqual(['critique', 'modere', 'faible', null]);
  });
});

describe('syntheseBesoins', () => {
  const texte = syntheseBesoins({
    domaines: {
      logement: {
        niveau: 'critique',
        besoins: ['Hébergement d’urgence ce soir'],
        commentaire: 'Expulsion le 30.',
      },
      alimentation: { niveau: 'modere', besoins: ['Dépannage alimentaire'] },
      finances_droits: { niveau: 'eleve', besoins: ['Demande d’aide sociale', 'Impôts 2025'] },
      emploi_formation: { niveau: 'faible', besoins: [] },
      sante_psychosocial: { niveau: 'faible', besoins: [] },
    },
  });

  it('indique l’urgence globale et la prise en charge prioritaire', () => {
    expect(texte).toContain('Urgence globale : Critique');
    expect(texte).toContain('Prise en charge prioritaire recommandée (logement)');
  });

  it('classe les domaines par criticité décroissante', () => {
    const iLogement = texte.indexOf('1. Logement — Critique');
    const iFinances = texte.indexOf('2. Finances et droits — Élevé');
    const iAlim = texte.indexOf('3. Alimentation — Modéré');
    expect(iLogement).toBeGreaterThan(-1);
    expect(iFinances).toBeGreaterThan(iLogement);
    expect(iAlim).toBeGreaterThan(iFinances);
  });

  it('liste les besoins, les commentaires et les domaines sans besoin', () => {
    expect(texte).toContain('   - Hébergement d’urgence ce soir');
    expect(texte).toContain('   Commentaire : Expulsion le 30.');
    expect(texte).toContain('Domaines sans besoin signalé : Emploi et formation, Santé et psychosocial.');
  });

  it('évaluation vide', () => {
    expect(syntheseBesoins({ domaines: {} })).toBe('Aucun domaine évalué.');
  });
});
