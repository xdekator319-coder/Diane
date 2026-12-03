/**
 * N-07 : un bénéficiaire sans dossier lié ne tente aucune entrée d'audit (refusée par les règles), sans bruit.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

const setDoc = vi.fn((..._a: unknown[]) => Promise.resolve());
vi.mock('firebase/firestore', () => ({
  doc: () => ({ id: 'a1', withConverter: () => ({ id: 'a1' }) }),
  serverTimestamp: () => 'HEURE',
  setDoc: (...a: unknown[]) => setDoc(...a),
}));
vi.mock('@/lib/firestore/refs', () => ({ refs: { audit: () => 'audit' } }));
vi.mock('@/lib/hors-ligne/ecritures', () => ({ suivreEcriture: (p: Promise<void>) => p }));

import { definirActeurJournal, journalisationPermise, journaliser } from './audit';

afterEach(() => {
  definirActeurJournal(null);
  setDoc.mockClear();
  vi.restoreAllMocks();
});

describe('journalisation (N-07)', () => {
  it('bénéficiaire sans dossier : rien n’est écrit, rien n’est affiché', () => {
    const warn = vi.spyOn(console, 'warn');
    const error = vi.spyOn(console, 'error');
    definirActeurJournal({ uid: 'b1', role: 'beneficiaire', dossierId: null });
    expect(journaliser({ action: 'modification', cible: { type: 'utilisateur', id: 'b1' } })).toBeNull();
    const lot = { set: vi.fn() };
    expect(
      journaliser({ action: 'modification', cible: { type: 'utilisateur', id: 'b1' } }, lot as never),
    ).toBeNull();
    expect(lot.set).not.toHaveBeenCalled();
    expect(setDoc).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });

  it('bénéficiaire avec dossier, personnel : journalisé', () => {
    definirActeurJournal({ uid: 'b1', role: 'beneficiaire', dossierId: 'd1' });
    expect(journaliser({ action: 'creation', cible: { type: 'message', dossierId: 'd1' } })).toBe('a1');
    expect(setDoc).toHaveBeenCalledTimes(1);
    expect(journalisationPermise({ uid: 'i1', role: 'intervenant' })).toBe(true);
    expect(journalisationPermise({ uid: 'b2', role: 'beneficiaire' })).toBe(false);
  });
});
