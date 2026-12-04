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
const appelApi = vi.fn((..._a: unknown[]): Promise<unknown> => Promise.resolve({ ok: true }));
vi.mock('@/lib/api', () => ({ appelApi: (...a: unknown[]) => appelApi(...a) }));

import { definirActeurJournal, journalisationPermise, journaliser, requeteJournalPortail } from './audit';

afterEach(() => {
  definirActeurJournal(null);
  setDoc.mockClear();
  appelApi.mockReset();
  appelApi.mockImplementation(() => Promise.resolve({ ok: true }));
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

describe('journalisation d’un compte auto-inscrit (POST /api/portail/journal)', () => {
  const autoInscrit = { uid: 'b1', role: 'beneficiaire' as const, dossierId: 'pd1', autoInscrit: true };

  it('passe par l’API, sans écriture Firestore ni ajout au lot', () => {
    definirActeurJournal(autoInscrit);
    const lot = { set: vi.fn() };
    const id = journaliser(
      { action: 'creation', cible: { type: 'document', id: 'doc1', dossierId: 'pd1' }, details: 'Pièce' },
      lot as never,
    );
    expect(id).toBeNull();
    expect(lot.set).not.toHaveBeenCalled();
    expect(setDoc).not.toHaveBeenCalled();
    expect(appelApi).toHaveBeenCalledTimes(1);
    expect(appelApi.mock.calls[0]?.[0]).toBe('POST');
    expect(appelApi.mock.calls[0]?.[1]).toBe('/portail/journal');
    expect((appelApi.mock.calls[0]?.[2] as { corps: unknown }).corps).toEqual({
      action: 'creation',
      cibleType: 'document',
      cibleId: 'doc1',
      details: 'Pièce',
    });
  });

  it('couples du portail : mot de passe, export, demandes de droits', () => {
    expect(
      requeteJournalPortail({
        action: 'modification',
        cible: { type: 'utilisateur', id: 'b1' },
        details: 'x',
      }),
    ).toEqual({ action: 'modification', cibleType: 'utilisateur', details: 'x' });
    expect(requeteJournalPortail({ action: 'export', cible: { type: 'droits', dossierId: 'pd1' } })).toEqual({
      action: 'export',
      cibleType: 'droits',
    });
    expect(
      requeteJournalPortail({ action: 'modification', cible: { type: 'consentement', dossierId: 'pd1' } }),
    ).toEqual({ action: 'modification', cibleType: 'consentement' });
    // Couples non admis par la route : rien n'est envoyé.
    expect(
      requeteJournalPortail({ action: 'creation', cible: { type: 'message', dossierId: 'pd1' } }),
    ).toBeNull();
    expect(requeteJournalPortail({ action: 'export', cible: { type: 'utilisateur', id: 'b1' } })).toBeNull();
  });

  it('un échec ou un 429 de l’API n’est ni bloquant ni affiché', async () => {
    const error = vi.spyOn(console, 'error');
    appelApi.mockImplementation(() => Promise.reject(Object.assign(new Error('429'), { statut: 429 })));
    definirActeurJournal(autoInscrit);
    expect(() =>
      journaliser({ action: 'modification', cible: { type: 'utilisateur', id: 'b1' } }),
    ).not.toThrow();
    await Promise.resolve();
    await Promise.resolve();
    expect(error).not.toHaveBeenCalled();
  });

  it('sans dossier lié : seule une entrée sur le compte part (les autres cibles exigent le dossier)', () => {
    definirActeurJournal({ ...autoInscrit, dossierId: null });
    journaliser({ action: 'export', cible: { type: 'droits' } });
    expect(appelApi).not.toHaveBeenCalled();
    journaliser({ action: 'modification', cible: { type: 'utilisateur', id: 'b1' } });
    expect(appelApi).toHaveBeenCalledTimes(1);
    expect(setDoc).not.toHaveBeenCalled();
  });

  it('bénéficiaire non auto-inscrit : écriture directe, aucun appel à l’API', () => {
    definirActeurJournal({ uid: 'b2', role: 'beneficiaire', dossierId: 'd1', autoInscrit: false });
    journaliser({ action: 'modification', cible: { type: 'utilisateur', id: 'b2' } });
    expect(setDoc).toHaveBeenCalledTimes(1);
    expect(appelApi).not.toHaveBeenCalled();
  });
});
