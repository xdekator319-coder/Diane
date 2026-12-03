import { describe, expect, it } from 'vitest';

import {
  ajouterJours,
  ajouterMois,
  analyserHeure,
  dateCivileDansFuseau,
  debutJour,
  debutSemaine,
  decalageMinutes,
  formaterDateCivile,
  formaterHeureFuseau,
  formaterPlageHoraire,
  fuseauEffectif,
  heureDansFuseau,
  heureDepuisMinutes,
  instantCivil,
  jourSemaine,
} from './fuseau';

const TORONTO = 'America/Toronto';
const PARIS = 'Europe/Paris';

describe('fuseau horaire', () => {
  it('convertit une heure civile de Toronto en instant UTC (hiver et été)', () => {
    expect(instantCivil('2026-12-03', '14:05', TORONTO).toISOString()).toBe('2026-12-03T19:05:00.000Z');
    expect(instantCivil('2026-07-01', '09:00', TORONTO).toISOString()).toBe('2026-07-01T13:00:00.000Z');
  });

  it('est indépendant du fuseau de l’appareil (Paris vs Toronto)', () => {
    const t = instantCivil('2026-12-03', '09:00', PARIS);
    expect(t.toISOString()).toBe('2026-12-03T08:00:00.000Z');
    expect(heureDansFuseau(t, TORONTO)).toBe('03:00');
  });

  it('gère le passage à l’heure d’été (heure inexistante décalée vers l’avant)', () => {
    // 8 mars 2026 : 2 h → 3 h à Toronto.
    expect(instantCivil('2026-03-08', '01:30', TORONTO).toISOString()).toBe('2026-03-08T06:30:00.000Z');
    expect(instantCivil('2026-03-08', '03:00', TORONTO).toISOString()).toBe('2026-03-08T07:00:00.000Z');
    expect(instantCivil('2026-03-08', '03:30', TORONTO).toISOString()).toBe('2026-03-08T07:30:00.000Z');
    expect(heureDansFuseau(instantCivil('2026-03-08', '02:30', TORONTO), TORONTO)).toBe('03:30');
  });

  it('gère le retour à l’heure normale (heure ambiguë = première occurrence)', () => {
    // 1er novembre 2026 : 2 h → 1 h à Toronto.
    expect(instantCivil('2026-11-01', '01:30', TORONTO).toISOString()).toBe('2026-11-01T05:30:00.000Z');
    expect(instantCivil('2026-11-01', '03:00', TORONTO).toISOString()).toBe('2026-11-01T08:00:00.000Z');
    expect(instantCivil('2026-11-01', '12:00', TORONTO).toISOString()).toBe('2026-11-01T17:00:00.000Z');
  });

  it('calcule le décalage UTC', () => {
    expect(decalageMinutes(new Date('2026-01-15T12:00:00Z'), TORONTO)).toBe(-300);
    expect(decalageMinutes(new Date('2026-07-15T12:00:00Z'), TORONTO)).toBe(-240);
  });

  it('donne la date civile de l’organisme, même si l’instant est un autre jour en UTC', () => {
    const t = new Date('2026-12-04T03:30:00Z'); // 22 h 30 le 3 à Toronto
    expect(dateCivileDansFuseau(t, TORONTO)).toBe('2026-12-03');
    expect(formaterHeureFuseau(t, TORONTO)).toBe('22 h 30');
  });

  it('calcule le minuit civil et la durée des jours de changement d’heure', () => {
    const debut = debutJour('2026-03-08', TORONTO).getTime();
    const fin = debutJour('2026-03-09', TORONTO).getTime();
    expect((fin - debut) / 3_600_000).toBe(23);
  });

  it('retombe sur America/Toronto si le fuseau est invalide', () => {
    expect(fuseauEffectif('Pas/UnFuseau')).toBe(TORONTO);
    expect(fuseauEffectif(undefined)).toBe(TORONTO);
    expect(fuseauEffectif(PARIS)).toBe(PARIS);
  });
});

describe('dates civiles', () => {
  it('ajoute des jours et des mois (bornés à la fin du mois)', () => {
    expect(ajouterJours('2026-12-31', 1)).toBe('2027-01-01');
    expect(ajouterJours('2026-03-01', -1)).toBe('2026-02-28');
    expect(ajouterMois('2026-01-31', 1)).toBe('2026-02-28');
    expect(ajouterMois('2028-01-31', 1)).toBe('2028-02-29');
    expect(ajouterMois('2026-12-15', -12)).toBe('2025-12-15');
  });

  it('calcule le jour ISO et le lundi de la semaine', () => {
    expect(jourSemaine('2026-12-03')).toBe(4); // jeudi
    expect(jourSemaine('2026-12-06')).toBe(7); // dimanche
    expect(debutSemaine('2026-12-06')).toBe('2026-11-30');
    expect(debutSemaine('2026-11-30')).toBe('2026-11-30');
  });

  it('analyse et formate les heures', () => {
    expect(analyserHeure('09:30')).toBe(570);
    expect(analyserHeure('24:00')).toBeNull();
    expect(analyserHeure('9:30')).toBeNull();
    expect(heureDepuisMinutes(570)).toBe('09:30');
  });

  it('formate en français', () => {
    expect(formaterDateCivile('2026-12-03', 'complet')).toBe('jeudi 3 décembre 2026');
    expect(formaterDateCivile('2026-12-03', 'mois')).toBe('décembre 2026');
  });

  it('formate une plage horaire', () => {
    const d = instantCivil('2026-12-03', '14:00', TORONTO);
    const f = instantCivil('2026-12-03', '15:30', TORONTO);
    expect(formaterPlageHoraire(d, f, TORONTO)).toBe('14 h 00 – 15 h 30');
  });
});
