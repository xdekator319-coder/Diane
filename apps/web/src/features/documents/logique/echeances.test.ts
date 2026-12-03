import { describe, expect, it } from 'vitest';

import {
  comparerEcheances,
  etatEcheance,
  fenetreAlerte,
  joursEntre,
  libelleEcheance,
  piecesEnAlerte,
} from './echeances';

describe('joursEntre', () => {
  it('compte les jours civils, y compris au passage d’une année bissextile', () => {
    expect(joursEntre('2028-02-28', '2028-03-01')).toBe(2);
    expect(joursEntre('2026-12-31', '2027-01-01')).toBe(1);
    expect(joursEntre('2026-12-03', '2026-12-01')).toBe(-2);
  });
  it('refuse une date invalide', () => {
    expect(joursEntre('2026-02-30', '2026-03-01')).toBeNull();
    expect(joursEntre('03/12/2026', '2026-12-03')).toBeNull();
  });
});

describe('etatEcheance', () => {
  const auj = '2026-12-03';
  it('sans date : aucune', () => {
    expect(etatEcheance(undefined, auj)).toEqual({ type: 'aucune' });
    expect(etatEcheance('pas-une-date', auj)).toEqual({ type: 'aucune' });
  });
  it('le jour même est encore valide (expire aujourd’hui)', () => {
    expect(etatEcheance(auj, auj, 30)).toEqual({ type: 'bientot', jours: 0 });
  });
  it('expirée la veille', () => {
    expect(etatEcheance('2026-12-02', auj, 30)).toEqual({ type: 'expiree', jours: 1 });
  });
  it('respecte la fenêtre d’alerte', () => {
    expect(etatEcheance('2027-01-02', auj, 30)).toEqual({ type: 'bientot', jours: 30 });
    expect(etatEcheance('2027-01-03', auj, 30)).toEqual({ type: 'valide', jours: 31 });
  });
});

describe('fenetreAlerte', () => {
  it('prend le plus grand seuil configuré', () => {
    expect(fenetreAlerte([7, 30])).toBe(30);
    expect(fenetreAlerte([60])).toBe(60);
  });
  it('se replie sur 30 jours', () => {
    expect(fenetreAlerte(undefined)).toBe(30);
    expect(fenetreAlerte([])).toBe(30);
    expect(fenetreAlerte([0, -3])).toBe(30);
  });
});

describe('libelleEcheance', () => {
  it('formule les libellés en français', () => {
    expect(libelleEcheance({ type: 'bientot', jours: 0 })).toBe('Expire aujourd’hui');
    expect(libelleEcheance({ type: 'bientot', jours: 1 })).toBe('Expire demain');
    expect(libelleEcheance({ type: 'bientot', jours: 12 })).toBe('Expire dans 12 jours');
    expect(libelleEcheance({ type: 'expiree', jours: 1 })).toBe('Expirée depuis 1 jour');
    expect(libelleEcheance({ type: 'expiree', jours: 40 })).toBe('Expirée depuis 40 jours');
    expect(libelleEcheance({ type: 'valide', jours: 90 })).toBeNull();
    expect(libelleEcheance({ type: 'aucune' })).toBeNull();
  });
});

describe('tri par échéance', () => {
  it('place les dates les plus proches d’abord et les pièces sans date à la fin', () => {
    const pieces = [
      { id: 'a' },
      { id: 'b', dateExpiration: '2027-05-01' },
      { id: 'c', dateExpiration: '2026-11-01' },
      { id: 'd' },
      { id: 'e', dateExpiration: '2027-01-15' },
    ];
    expect([...pieces].sort(comparerEcheances).map((p) => p.id)).toEqual(['c', 'e', 'b', 'a', 'd']);
  });
});

describe('piecesEnAlerte', () => {
  it('retient les pièces expirées ou proches, hors pièces demandées ou refusées', () => {
    const pieces = [
      { id: 'expiree', statut: 'valide', dateExpiration: '2026-10-01' },
      { id: 'proche', statut: 'depose', dateExpiration: '2026-12-20' },
      { id: 'lointaine', statut: 'valide', dateExpiration: '2027-12-20' },
      { id: 'demandee', statut: 'demande', dateExpiration: '2026-11-01' },
      { id: 'refusee', statut: 'refuse', dateExpiration: '2026-11-01' },
      { id: 'sans-date', statut: 'valide' },
    ];
    const alertes = piecesEnAlerte(pieces, '2026-12-03', 30);
    expect(alertes.map((a) => [a.document.id, a.etat.type])).toEqual([
      ['expiree', 'expiree'],
      ['proche', 'bientot'],
    ]);
  });
});
