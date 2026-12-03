import { describe, expect, it } from 'vitest';

import {
  cleDoublon,
  distanceLevenshtein,
  jetonRequete,
  jetonsRecherche,
  jetonsTexte,
  normaliser,
} from './texte';

describe('normaliser', () => {
  it('minuscules, sans accents ni ponctuation', () => {
    expect(normaliser('Éloïse  Côté-Laflèche')).toBe('eloise cote lafleche');
    expect(normaliser("  O'Brien, Jr. ")).toBe('o brien jr');
    expect(normaliser('Œuvre Ærø straße')).toBe('oeuvre aero strasse');
    expect(normaliser('ÇA VA ?')).toBe('ca va');
  });
  it('valeurs vides', () => {
    expect(normaliser('')).toBe('');
    expect(normaliser(null)).toBe('');
    expect(normaliser(undefined)).toBe('');
    expect(normaliser(' -- ')).toBe('');
  });
});

describe('cleDoublon', () => {
  it('nom|prénom|date de naissance normalisés', () => {
    expect(cleDoublon({ nom: 'Tremblay', prenom: 'Zoé', dateNaissance: '1990-04-12' })).toBe(
      'tremblay|zoe|1990-04-12',
    );
    expect(cleDoublon({ nom: 'TREMBLAY ', prenom: 'zoe' })).toBe('tremblay|zoe|');
  });
});

describe('jetonsRecherche', () => {
  const jetons = jetonsRecherche({
    numero: 'D-260115-AB3K',
    identite: { nom: 'Côté', prenom: 'Marie-Ève', nomUsage: 'Gagnon', dateNaissance: '1985-02-03' },
    coordonnees: { telephones: [{ numero: '+1 (514) 555-0123' }] },
  });
  it('contient les noms, leurs préfixes et le nom complet', () => {
    for (const j of ['cote', 'co', 'marie', 'eve', 'ma', 'gagnon', 'ga', 'marieevecote', 'cotemarieeve']) {
      expect(jetons).toContain(j);
    }
  });
  it('contient le numéro de dossier, le téléphone et la date de naissance', () => {
    for (const j of [
      'd-260115-ab3k',
      'd260115ab3k',
      'ab3k',
      '15145550123',
      '5145550123',
      '5550123',
      '0123',
      '1985-02-03',
      '19850203',
    ]) {
      expect(jetons).toContain(j);
    }
  });
  it('est trié et sans doublon', () => {
    expect([...jetons].sort()).toEqual(jetons);
    expect(new Set(jetons).size).toBe(jetons.length);
  });
});

describe('jetonsTexte et jetonRequete', () => {
  it('jetonsTexte indexe les mots et leurs préfixes', () => {
    expect(jetonsTexte('Banque alimentaire')).toEqual(
      expect.arrayContaining(['ba', 'banque', 'al', 'alimentaire', 'banquealimentaire']),
    );
  });
  it('jetonRequete choisit le jeton adapté', () => {
    expect(jetonRequete('  Marie Côté-Laflèche ')).toBe('lafleche');
    expect(jetonRequete('514 555-0123')).toBe('5145550123');
    expect(jetonRequete('1985-02-03')).toBe('1985-02-03');
    expect(jetonRequete('d-260115-ab3k')).toBe('d-260115-ab3k');
    expect(jetonRequete('   ')).toBeNull();
  });
});

describe('distanceLevenshtein', () => {
  it('cas usuels', () => {
    expect(distanceLevenshtein('', '')).toBe(0);
    expect(distanceLevenshtein('abc', '')).toBe(3);
    expect(distanceLevenshtein('tremblay', 'tremblay')).toBe(0);
    expect(distanceLevenshtein('tremblay', 'tremblai')).toBe(1);
    expect(distanceLevenshtein('kitten', 'sitting')).toBe(3);
  });
});
