import { describe, expect, it } from 'vitest';

import { genererSerie, MAX_CRENEAUX_SERIE, type ParametresSerie } from './serie';

const TZ = 'America/Toronto';

const base: ParametresSerie = {
  dateDebut: '2026-12-07', // lundi
  semaines: 2,
  jours: [1, 3], // lundi, mercredi
  heureDebut: '09:00',
  heureFin: '11:00',
  dureeMin: 45,
  pauseMin: 15,
};

describe('genererSerie', () => {
  it('génère les créneaux des jours choisis sur N semaines', () => {
    const r = genererSerie(base, TZ);
    if (!r.ok) throw new Error(r.erreur);
    // 2 semaines × 2 jours × 2 créneaux (9 h – 9 h 45, 10 h – 10 h 45).
    expect(r.creneaux).toHaveLength(8);
    expect(r.creneaux.map((c) => c.date)).toEqual([
      '2026-12-07',
      '2026-12-07',
      '2026-12-09',
      '2026-12-09',
      '2026-12-14',
      '2026-12-14',
      '2026-12-16',
      '2026-12-16',
    ]);
    expect(r.creneaux[1]).toMatchObject({ heureDebut: '10:00', heureFin: '10:45' });
    expect(r.creneaux[0]!.debut.toISOString()).toBe('2026-12-07T14:00:00.000Z');
  });

  it('respecte le fuseau même à cheval sur le changement d’heure', () => {
    const r = genererSerie(
      { ...base, dateDebut: '2026-03-02', semaines: 2, jours: [1], heureFin: '09:45', pauseMin: 0 },
      TZ,
    );
    if (!r.ok) throw new Error(r.erreur);
    expect(r.creneaux.map((c) => c.debut.toISOString())).toEqual([
      '2026-03-02T14:00:00.000Z', // EST
      '2026-03-09T13:00:00.000Z', // EDT
    ]);
  });

  it('commence au jour de début même en milieu de semaine', () => {
    const r = genererSerie({ ...base, dateDebut: '2026-12-09', semaines: 1 }, TZ);
    if (!r.ok) throw new Error(r.erreur);
    expect(new Set(r.creneaux.map((c) => c.date))).toEqual(new Set(['2026-12-09', '2026-12-14']));
  });

  it('refuse les paramètres invalides', () => {
    expect(genererSerie({ ...base, jours: [] }, TZ).ok).toBe(false);
    expect(genererSerie({ ...base, heureFin: '08:00' }, TZ).ok).toBe(false);
    expect(genererSerie({ ...base, dureeMin: 180 }, TZ).ok).toBe(false);
    expect(genererSerie({ ...base, semaines: 0 }, TZ).ok).toBe(false);
    expect(genererSerie({ ...base, dateDebut: '2026-02-30' }, TZ).ok).toBe(false);
  });

  it('plafonne la taille d’une série', () => {
    const r = genererSerie(
      {
        ...base,
        semaines: 26,
        jours: [1, 2, 3, 4, 5],
        heureDebut: '08:00',
        heureFin: '18:00',
        dureeMin: 30,
        pauseMin: 0,
      },
      TZ,
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.erreur).toContain(String(MAX_CRENEAUX_SERIE));
  });
});
