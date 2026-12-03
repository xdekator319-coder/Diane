import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/audit', () => ({ journaliser: vi.fn() }));
vi.mock('@/lib/firebase', () => ({ obtenirAuth: vi.fn() }));

import { premiereConsultation } from './consultations';

function memoire(): Pick<Storage, 'getItem' | 'setItem'> {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) };
}

describe('premiereConsultation (Q-34)', () => {
  it('une seule entrée par session et par dossier', () => {
    const s = memoire();
    expect(premiereConsultation(s, 'u1|t1', 'd1')).toBe(true);
    expect(premiereConsultation(s, 'u1|t1', 'd1')).toBe(false);
    expect(premiereConsultation(s, 'u1|t1', 'd2')).toBe(true);
  });
  it('une nouvelle connexion rejournalise', () => {
    const s = memoire();
    premiereConsultation(s, 'u1|t1', 'd1');
    expect(premiereConsultation(s, 'u1|t2', 'd1')).toBe(true);
    expect(premiereConsultation(s, 'u2|t2', 'd1')).toBe(true);
  });
  it('mémoire illisible : journalise', () => {
    const s = memoire();
    s.setItem('diane.consultations', '{pas du json');
    expect(premiereConsultation(s, 'u1|t1', 'd1')).toBe(true);
  });
});
