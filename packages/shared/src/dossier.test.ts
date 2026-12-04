import { describe, expect, it } from 'vitest';

import { ALPHABET_NUMERO_DOSSIER } from './constantes';
import {
  adressePortailConfirmee,
  analyserDateCivile,
  calculerAge,
  dateCivile,
  dateConservation,
  estCompteAutoInscrit,
  genererNumeroDossier,
  nomComplet,
  REGEX_NUMERO_DOSSIER,
  sensibiliteDocument,
} from './dossier';

describe('genererNumeroDossier', () => {
  it('format D-AAMMJJ-XXXX', () => {
    const n = genererNumeroDossier(new Date(2026, 0, 5), () => 0);
    expect(n).toBe('D-260105-AAAA');
    expect(genererNumeroDossier(new Date(2026, 11, 31), () => 0.9999)).toBe('D-261231-9999');
  });
  it('alphabet sans caractères ambigus', () => {
    for (const c of '0O1IL') expect(ALPHABET_NUMERO_DOSSIER).not.toContain(c);
    for (let i = 0; i < 200; i++) expect(genererNumeroDossier()).toMatch(REGEX_NUMERO_DOSSIER);
  });
});

describe('dates', () => {
  it('dateCivile / analyserDateCivile', () => {
    expect(dateCivile(new Date(2026, 1, 3))).toBe('2026-02-03');
    expect(analyserDateCivile('2026-02-30')).toBeNull();
    expect(analyserDateCivile('2026-02-28')?.getDate()).toBe(28);
  });
  it('dateConservation', () => {
    expect(dateConservation('2026-03-15', 5)).toBe('2031-03-15');
    expect(dateConservation('2024-02-29', 1)).toBe('2025-02-28');
    expect(dateConservation(new Date(2026, 0, 31), 2)).toBe('2028-01-31');
    expect(() => dateConservation('n/a', 5)).toThrow();
  });
  it('calculerAge', () => {
    const ref = new Date(2026, 5, 15);
    expect(calculerAge('1990-06-15', ref)).toBe(36);
    expect(calculerAge('1990-06-16', ref)).toBe(35);
    expect(calculerAge(undefined, ref)).toBeNull();
    expect(calculerAge('2030-01-01', ref)).toBeNull();
  });
});

describe('divers', () => {
  it('sensibilité dérivée de la catégorie', () => {
    expect(sensibiliteDocument('identite')).toBe('administratif');
    expect(sensibiliteDocument('domicile')).toBe('administratif');
    expect(sensibiliteDocument('consentement')).toBe('administratif');
    expect(sensibiliteDocument('ressources')).toBe('sensible');
    expect(sensibiliteDocument('sante')).toBe('sensible');
    expect(sensibiliteDocument('decision_administrative')).toBe('sensible');
    expect(sensibiliteDocument('autre')).toBe('sensible');
  });
  it('nomComplet', () => {
    expect(nomComplet({ nom: 'Côté', prenom: 'Marie' })).toBe('Marie Côté');
    expect(nomComplet({ nom: 'Côté', prenom: 'Marie', nomUsage: 'Gagnon' })).toBe('Marie Côté (Gagnon)');
  });
});

describe('adressePortailConfirmee (T-01)', () => {
  it('ne concerne pas les dossiers saisis par le personnel', () => {
    expect(adressePortailConfirmee('accueil', 'a@exemple.test', null)).toBe(true);
    expect(adressePortailConfirmee('intervenant', null, undefined)).toBe(true);
  });

  it('exige une confirmation pour un dossier venu du portail', () => {
    expect(adressePortailConfirmee('portail', 'a@exemple.test', null)).toBe(false);
    expect(adressePortailConfirmee('portail', 'a@exemple.test', {})).toBe(false);
    expect(adressePortailConfirmee('portail', null, { courriel: 'a@exemple.test' })).toBe(false);
  });

  it('la confirmation vaut pour l’adresse actuelle de la fiche, sans casse ni espaces', () => {
    expect(adressePortailConfirmee('portail', ' A@Exemple.test ', { courriel: 'a@exemple.test' })).toBe(true);
    expect(adressePortailConfirmee('portail', 'b@exemple.test', { courriel: 'a@exemple.test' })).toBe(false);
  });
});

describe('estCompteAutoInscrit', () => {
  it('reconnaît seulement un profil créé par l’inscription en ligne', () => {
    expect(estCompteAutoInscrit({ origine: 'auto_inscription' })).toBe(true);
    expect(estCompteAutoInscrit({})).toBe(false);
    expect(estCompteAutoInscrit({ origine: 'autre' })).toBe(false);
    expect(estCompteAutoInscrit(null)).toBe(false);
    expect(estCompteAutoInscrit(undefined)).toBe(false);
  });
});
