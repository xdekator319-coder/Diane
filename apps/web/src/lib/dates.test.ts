import { Timestamp } from 'firebase/firestore';
import { describe, expect, it } from 'vitest';

import {
  calculerAge,
  dateCivileAujourdhui,
  estDateCivile,
  formaterDate,
  formaterDateHeure,
  formaterHeure,
  formaterRelatif,
  versDate,
  versDateCivile,
} from './dates';

describe('dates', () => {
  it('reconnaît les dates civiles valides', () => {
    expect(estDateCivile('2026-12-03')).toBe(true);
    expect(estDateCivile('2026-02-30')).toBe(false);
    expect(estDateCivile('03/12/2026')).toBe(false);
    expect(estDateCivile(20261203)).toBe(false);
  });

  it('convertit horodatages, dates civiles et valeurs absentes', () => {
    expect(versDate(null)).toBeNull();
    expect(versDate('n’importe quoi')).toBeNull();
    const civile = versDate('2026-12-03');
    expect(civile?.getFullYear()).toBe(2026);
    expect(civile?.getMonth()).toBe(11);
    expect(civile?.getDate()).toBe(3);
    expect(civile?.getHours()).toBe(0);
    const ts = Timestamp.fromDate(new Date(2026, 11, 3, 14, 5));
    expect(versDate(ts)?.getTime()).toBe(new Date(2026, 11, 3, 14, 5).getTime());
    expect(versDate({ seconds: 0, nanoseconds: 5_000_000 })?.getTime()).toBe(5);
    expect(versDateCivile(new Date(2026, 0, 9, 23, 59))).toBe('2026-01-09');
    expect(dateCivileAujourdhui(new Date(2026, 11, 3, 8))).toBe('2026-12-03');
  });

  it('formate en français canadien et renvoie une chaîne vide si invalide', () => {
    expect(formaterDate('2026-12-03')).toBe('3 décembre 2026');
    expect(formaterDate(undefined)).toBe('');
    expect(formaterHeure(new Date(2026, 11, 3, 14, 5))).toBe('14 h 05');
    expect(formaterDateHeure(new Date(2026, 11, 3, 9, 30))).toBe('3 déc. 2026, 9 h 30');
  });

  it('formate les durées relatives', () => {
    const maintenant = new Date(2026, 11, 3, 12, 0);
    expect(formaterRelatif('2026-12-03', maintenant)).toBe('aujourd’hui');
    expect(formaterRelatif('2026-12-02', maintenant)).toBe('hier');
    expect(formaterRelatif('2026-12-04', maintenant)).toBe('demain');
    expect(formaterRelatif(new Date(2026, 11, 3, 11, 59, 40), maintenant)).toBe('à l’instant');
    expect(formaterRelatif(new Date(2026, 11, 1, 12, 0), maintenant)).toBe('il y a 2 jours');
    expect(formaterRelatif(new Date(2026, 11, 3, 15, 0), maintenant)).toBe('dans 3 heures');
  });

  it('calcule un âge révolu', () => {
    expect(calculerAge('2000-12-04', new Date(2026, 11, 3))).toBe(25);
    expect(calculerAge('2000-12-03', new Date(2026, 11, 3))).toBe(26);
  });
});
