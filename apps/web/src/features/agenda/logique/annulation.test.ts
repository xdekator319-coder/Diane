import type { StatutRendezVous } from '@diane/shared';
import { describe, expect, it } from 'vitest';

import { creneauALiberer, rendezVousAAnnuler } from './annulation';

const h = (ms: number) => ({ seconds: Math.floor(ms / 1000), nanoseconds: 0 });
const rdv = (id: string, statut: StatutRendezVous, debutMs: number) => ({ id, statut, debut: h(debutMs) });

describe('rendezVousAAnnuler', () => {
  const maintenant = new Date(1_000_000_000_000);
  const t = maintenant.getTime();

  it('ne garde que les rendez-vous à venir, planifiés ou confirmés, par ordre de début', () => {
    const liste = [
      rdv('futur-2', 'confirme', t + 7_200_000),
      rdv('passe', 'planifie', t - 3_600_000),
      rdv('futur-1', 'planifie', t + 3_600_000),
      rdv('annule', 'annule', t + 3_600_000),
      rdv('realise', 'realise', t + 3_600_000),
      rdv('manque', 'manque', t + 3_600_000),
    ];
    expect(rendezVousAAnnuler(liste, maintenant).map((r) => r.id)).toEqual(['futur-1', 'futur-2']);
  });

  it('liste vide : rien à annuler', () => {
    expect(rendezVousAAnnuler([], maintenant)).toEqual([]);
  });
});

describe('creneauALiberer (Q-21)', () => {
  it('libère seulement un créneau encore réservé pour ce rendez-vous', () => {
    expect(creneauALiberer({ id: 'c1', statut: 'reserve', rendezVousId: 'r1' }, 'r1')).toBe('c1');
    expect(creneauALiberer({ id: 'c1', statut: 'reserve', rendezVousId: 'r2' }, 'r1')).toBeNull();
    expect(creneauALiberer({ id: 'c1', statut: 'libre' }, 'r1')).toBeNull();
    expect(creneauALiberer(null, 'r1')).toBeNull();
  });
});
