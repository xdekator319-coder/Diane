import { describe, expect, it } from 'vitest';

import {
  bornesPeriode,
  dateApresTouche,
  deplacerReference,
  disposerSegments,
  grilleMois,
  grouperParJour,
  joursPeriode,
  periodeVue,
  plageAffichee,
  segmenterParJour,
  titrePeriode,
  type Segment,
} from './calendrier';
import { instantCivil } from './fuseau';

const TZ = 'America/Toronto';

describe('périodes des vues', () => {
  it('jour, semaine (lundi → dimanche), liste (mois civil)', () => {
    expect(periodeVue('jour', '2026-12-03')).toEqual({ debut: '2026-12-03', finExclue: '2026-12-04' });
    expect(periodeVue('semaine', '2026-12-03')).toEqual({ debut: '2026-11-30', finExclue: '2026-12-07' });
    expect(periodeVue('liste', '2026-12-03')).toEqual({ debut: '2026-12-01', finExclue: '2027-01-01' });
  });

  it('mois : semaines complètes englobant le mois', () => {
    // Décembre 2026 : du mardi 1er au jeudi 31.
    expect(periodeVue('mois', '2026-12-15')).toEqual({ debut: '2026-11-30', finExclue: '2027-01-04' });
    const grille = grilleMois('2026-12-15');
    expect(grille).toHaveLength(5);
    expect(grille.every((s) => s.length === 7)).toBe(true);
    expect(grille[0]![0]).toBe('2026-11-30');
    expect(grille[4]![6]).toBe('2027-01-03');
  });

  it('février 2027 commençant un lundi : 4 semaines exactement', () => {
    expect(grilleMois('2027-02-10')).toHaveLength(4);
  });

  it('bornes absolues dans le fuseau de l’organisme', () => {
    const b = bornesPeriode(periodeVue('jour', '2026-12-03'), TZ);
    expect(b.debut.toISOString()).toBe('2026-12-03T05:00:00.000Z');
    expect(b.fin.toISOString()).toBe('2026-12-04T05:00:00.000Z');
  });

  it('navigation', () => {
    expect(deplacerReference('jour', '2026-12-31', 1)).toBe('2027-01-01');
    expect(deplacerReference('semaine', '2026-12-03', -1)).toBe('2026-11-26');
    expect(deplacerReference('mois', '2026-03-31', -1)).toBe('2026-02-28');
  });

  it('titres en français', () => {
    expect(titrePeriode('mois', '2026-12-03')).toBe('Décembre 2026');
    expect(titrePeriode('semaine', '2026-12-03')).toBe('Semaine du 30 novembre 2026 au 6 décembre 2026');
    expect(titrePeriode('jour', '2026-12-03')).toBe('jeudi 3 décembre 2026');
  });

  it('liste des jours', () => {
    expect(joursPeriode({ debut: '2026-12-30', finExclue: '2027-01-02' })).toEqual([
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
    ]);
  });

  it('navigation clavier dans la grille du mois', () => {
    expect(dateApresTouche('2026-12-03', 'ArrowRight')).toBe('2026-12-04');
    expect(dateApresTouche('2026-12-03', 'ArrowUp')).toBe('2026-11-26');
    expect(dateApresTouche('2026-12-03', 'Home')).toBe('2026-11-30');
    expect(dateApresTouche('2026-12-03', 'End')).toBe('2026-12-06');
    expect(dateApresTouche('2026-12-03', 'PageDown')).toBe('2027-01-03');
    expect(dateApresTouche('2026-12-03', 'a')).toBeNull();
  });
});

describe('segments et disposition', () => {
  const jours = ['2026-12-03', '2026-12-04'];

  it('découpe un rendez-vous de nuit sur deux jours (heure de Toronto)', () => {
    const segs = segmenterParJour(
      [
        {
          id: 'a',
          debut: instantCivil('2026-12-03', '22:00', TZ),
          fin: instantCivil('2026-12-04', '01:00', TZ),
        },
      ],
      jours,
      TZ,
    );
    expect(segs.get('2026-12-03')).toEqual([
      { id: 'a', date: '2026-12-03', debutMin: 1320, finMin: 1440, suiteVeille: false, suiteLendemain: true },
    ]);
    expect(segs.get('2026-12-04')).toEqual([
      { id: 'a', date: '2026-12-04', debutMin: 0, finMin: 60, suiteVeille: true, suiteLendemain: false },
    ]);
  });

  it('ignore les rendez-vous hors période', () => {
    const segs = segmenterParJour(
      [
        {
          id: 'b',
          debut: instantCivil('2026-12-05', '10:00', TZ),
          fin: instantCivil('2026-12-05', '11:00', TZ),
        },
      ],
      jours,
      TZ,
    );
    expect([...segs.values()].flat()).toHaveLength(0);
  });

  const seg = (id: string, debutMin: number, finMin: number): Segment => ({
    id,
    date: '2026-12-03',
    debutMin,
    finMin,
    suiteVeille: false,
    suiteLendemain: false,
  });

  it('place côte à côte les rendez-vous qui se chevauchent', () => {
    const d = disposerSegments([
      seg('a', 540, 600),
      seg('b', 570, 630),
      seg('c', 600, 660),
      seg('d', 720, 780),
    ]);
    const par = Object.fromEntries(d.map((x) => [x.id, x]));
    expect(par.a).toEqual({ id: 'a', colonne: 0, colonnes: 2 });
    expect(par.b).toEqual({ id: 'b', colonne: 1, colonnes: 2 });
    // c commence quand a finit : réutilise la colonne 0.
    expect(par.c).toEqual({ id: 'c', colonne: 0, colonnes: 2 });
    expect(par.d).toEqual({ id: 'd', colonne: 0, colonnes: 1 });
  });

  it('trois rendez-vous simultanés : trois colonnes', () => {
    const d = disposerSegments([seg('a', 540, 600), seg('b', 540, 600), seg('c', 540, 600)]);
    expect(d.map((x) => x.colonne).sort()).toEqual([0, 1, 2]);
    expect(d.every((x) => x.colonnes === 3)).toBe(true);
  });

  it('plage affichée élargie aux rendez-vous matinaux ou tardifs', () => {
    expect(plageAffichee([])).toEqual({ debutH: 7, finH: 20 });
    expect(plageAffichee([seg('a', 330, 400), seg('b', 1260, 1290)])).toEqual({ debutH: 5, finH: 22 });
  });

  it('groupe par jour de début', () => {
    const g = grouperParJour(
      [
        { id: '2', debut: instantCivil('2026-12-03', '15:00', TZ) },
        { id: '1', debut: instantCivil('2026-12-03', '09:00', TZ) },
        { id: '3', debut: new Date('2026-12-04T04:00:00Z') }, // 23 h le 3 à Toronto
      ],
      TZ,
    );
    expect(g.get('2026-12-03')!.map((e) => e.id)).toEqual(['1', '2', '3']);
  });
});
