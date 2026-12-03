import { describe, expect, it } from 'vitest';

import { etatAccesReservation } from './accesReservation';

const base = { dossierId: 'd1', chargement: false, courrielConfirme: true } as const;

describe('etatAccesReservation (N-12, N-03)', () => {
  it('sans dossier : indisponible, même pendant le chargement', () => {
    expect(etatAccesReservation({ ...base, dossierId: null, statut: undefined, chargement: true })).toBe(
      'indisponible',
    );
  });

  it('dossier en cours de lecture : attente', () => {
    expect(etatAccesReservation({ ...base, statut: undefined, chargement: true })).toBe('chargement');
  });

  it('dossier illisible (refus, absent) : indisponible', () => {
    expect(etatAccesReservation({ ...base, statut: null })).toBe('indisponible');
  });

  it('dossier actif : ouverte, quel que soit l’état du courriel', () => {
    expect(etatAccesReservation({ ...base, statut: 'actif', courrielConfirme: false })).toBe('ouverte');
  });

  it('pré-dossier : ouverte seulement avec une adresse confirmée', () => {
    expect(etatAccesReservation({ ...base, statut: 'pre_dossier' })).toBe('ouverte');
    expect(etatAccesReservation({ ...base, statut: 'pre_dossier', courrielConfirme: false })).toBe(
      'courriel_a_confirmer',
    );
  });

  it.each(['en_attente', 'clos', 'archive', 'refuse'] as const)('statut %s : indisponible', (statut) => {
    expect(etatAccesReservation({ ...base, statut })).toBe('indisponible');
  });
});
