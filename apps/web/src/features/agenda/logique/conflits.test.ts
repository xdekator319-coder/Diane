import { describe, expect, it } from 'vitest';

import { chevauche, detecterConflits, filtrerSansConflit, sansConflit, type Occupation } from './conflits';

const h = (heure: number) => Date.UTC(2026, 11, 3, heure);

const occ = (id: string, debut: number, fin: number, extra: Partial<Occupation> = {}): Occupation => ({
  id,
  nature: 'rendezVous',
  debut,
  fin,
  intervenantIds: [],
  salleId: null,
  annulee: false,
  ...extra,
});

describe('chevauchements', () => {
  it('bout à bout ne chevauche pas ; inclusion et recouvrement oui', () => {
    expect(chevauche({ debut: h(9), fin: h(10) }, { debut: h(10), fin: h(11) })).toBe(false);
    expect(chevauche({ debut: h(9), fin: h(12) }, { debut: h(10), fin: h(11) })).toBe(true);
    expect(chevauche({ debut: h(9), fin: h(11) }, { debut: h(10), fin: h(12) })).toBe(true);
  });
});

describe('detecterConflits', () => {
  const existants = [
    occ('r1', h(9), h(10), { salleId: 's1', intervenantIds: ['u1'] }),
    occ('r2', h(9), h(10), { salleId: 's2', intervenantIds: ['u2', 'u3'] }),
    occ('r3', h(9), h(10), { salleId: 's1', annulee: true, intervenantIds: ['u1'] }),
    occ('c1', h(11), h(12), { nature: 'creneau', salleId: 's1', intervenantIds: ['u1'] }),
  ];

  it('signale la salle occupée et l’intervenant·e déjà pris·e', () => {
    const c = detecterConflits({ debut: h(9), fin: h(10), salleId: 's1', intervenantIds: ['u3'] }, existants);
    expect(c.salle.map((o) => o.id)).toEqual(['r1']);
    expect(c.intervenants).toEqual([{ occupation: existants[1], uids: ['u3'] }]);
  });

  it('ignore les occupations annulées et le document lui-même (modification)', () => {
    const c = detecterConflits(
      { id: 'r1', debut: h(9), fin: h(10), salleId: 's1', intervenantIds: ['u1'] },
      existants,
    );
    expect(sansConflit(c)).toBe(true);
  });

  it('tient compte des créneaux publiés', () => {
    const c = detecterConflits(
      { debut: h(11), fin: h(13), salleId: null, intervenantIds: ['u1'] },
      existants,
    );
    expect(c.intervenants.map((x) => x.occupation.id)).toEqual(['c1']);
    expect(c.salle).toEqual([]);
  });

  it('pas de conflit de salle sans salle', () => {
    const c = detecterConflits({ debut: h(9), fin: h(10), salleId: null, intervenantIds: [] }, existants);
    expect(sansConflit(c)).toBe(true);
  });
});

describe('filtrerSansConflit (séries)', () => {
  it('rejette les propositions en conflit, y compris entre elles', () => {
    const props = [
      { debut: h(9), fin: h(10), salleId: null, intervenantIds: ['u1'] }, // conflit avec r1
      { debut: h(10), fin: h(11), salleId: null, intervenantIds: ['u1'] }, // libre
      { debut: h(10), fin: h(11), salleId: null, intervenantIds: ['u1'] }, // doublon du précédent
    ];
    const r = filtrerSansConflit(props, [occ('r1', h(9), h(10), { intervenantIds: ['u1'] })]);
    expect(r.acceptees).toEqual([props[1]]);
    expect(r.rejetees).toEqual([props[0], props[2]]);
  });
});
