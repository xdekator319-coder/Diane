import { describe, expect, it } from 'vitest';

import { etatRappels, statutsPointage } from './rappels';

const debut = new Date('2026-12-05T15:00:00Z');

describe('etatRappels', () => {
  it('envoyé, prévu, non envoyé', () => {
    const r = etatRappels({
      heuresConfig: [48, 24],
      envoyes: [48],
      debut,
      statut: 'planifie',
      maintenant: new Date('2026-12-04T10:00:00Z'), // 29 h avant
    });
    expect(r.map((x) => [x.heures, x.etat])).toEqual([
      [48, 'envoye'],
      [24, 'a_venir'],
    ]);
    const tard = etatRappels({
      heuresConfig: [48, 24],
      envoyes: [],
      debut,
      creeLe: new Date('2026-11-01T00:00:00Z'),
      statut: 'confirme',
      maintenant: new Date('2026-12-05T10:00:00Z'),
    });
    expect(tard.every((x) => x.etat === 'non_envoye')).toBe(true);
  });

  it('sans objet si annulé ou créé après l’échéance', () => {
    expect(
      etatRappels({ heuresConfig: [24], envoyes: [], debut, statut: 'annule', maintenant: debut })[0]!.etat,
    ).toBe('sans_objet');
    expect(
      etatRappels({
        heuresConfig: [48],
        envoyes: [],
        debut,
        creeLe: new Date('2026-12-04T15:00:00Z'),
        statut: 'planifie',
        maintenant: new Date('2026-12-05T00:00:00Z'),
      })[0]!.etat,
    ).toBe('sans_objet');
  });

  it('affiche aussi un rappel envoyé selon une ancienne configuration', () => {
    const r = etatRappels({
      heuresConfig: [24],
      envoyes: [72],
      debut,
      statut: 'planifie',
      maintenant: debut,
    });
    expect(r.map((x) => x.heures)).toEqual([72, 24]);
    expect(r[0]!.libelle).toBe('Rappel 72 h avant : envoyé');
  });
});

describe('statutsPointage', () => {
  it('réalisé et manqué seulement une fois le rendez-vous commencé', () => {
    const avant = new Date('2026-12-05T14:00:00Z');
    expect(statutsPointage('planifie', debut, avant)).toEqual(['confirme', 'annule']);
    expect(statutsPointage('confirme', debut, new Date('2026-12-05T16:00:00Z'))).toEqual([
      'realise',
      'manque',
      'annule',
      'planifie',
    ]);
  });
});
