/**
 * N-09 : recueil et retrait du consentement — la pièce et le résumé sont écrits dans le MÊME lot, et le
 * résumé « valide » cite la pièce créée (`pieceId`). Firestore est simulé : on inspecte le lot.
 */
import type { ConsentementResume } from '@diane/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const lot = { ops: [] as { type: string; ref: string; donnees: Record<string, unknown>; id?: string }[] };
const valider = vi.fn((_lot: unknown, _o?: unknown) => Promise.resolve());

vi.mock('firebase/firestore', () => ({
  arrayRemove: vi.fn(),
  arrayUnion: vi.fn(),
  deleteField: vi.fn(),
  doc: () => ({ id: 'k-genere' }),
  serverTimestamp: () => 'HEURE',
}));
vi.mock('@/lib/audit', () => ({ journaliser: vi.fn() }));
vi.mock('@/lib/firestore', () => ({
  nouveauLot: () => lot,
  champsCreation: (uid: string) => ({ creePar: uid }),
  champsModification: (uid: string) => ({ modifiePar: uid }),
  refs: {
    dossier: (id: string) => `dossiers/${id}`,
    documents: (id: string) => `dossiers/${id}/documents`,
    consentements: (id: string) => `dossiers/${id}/consentements`,
    consentement: (id: string, k: string) => `dossiers/${id}/consentements/${k}`,
  },
  creerDocument: (ref: string, donnees: Record<string, unknown>, o: { lot: typeof lot; id?: string }) => {
    const id = o.id ?? 'auto';
    o.lot.ops.push({ type: 'creer', ref, donnees, id });
    return { id, confirmation: Promise.resolve() };
  },
  modifierDocument: (ref: string, donnees: Record<string, unknown>, o: { lot: typeof lot }) => {
    o.lot.ops.push({ type: 'maj', ref, donnees });
    return { id: ref, confirmation: Promise.resolve() };
  },
  validerLot: (l: unknown, o?: unknown) => valider(l, o),
}));

import { enregistrerConsentement, nouvelIdConsentement, revoquerConsentement } from './donnees';

const dossier = { id: 'd1', numero: 'D-1' } as Parameters<typeof enregistrerConsentement>[0]['dossier'];

beforeEach(() => {
  lot.ops.length = 0;
  valider.mockClear();
});

describe('consentement (N-09)', () => {
  it('crée la pièce sous l’identifiant cité par le résumé, dans le même lot', () => {
    const pieceId = nouvelIdConsentement('d1');
    expect(pieceId).toBe('k-genere');
    const resume: ConsentementResume = {
      statut: 'valide',
      partageEquipe: true,
      partagePartenaires: false,
      expireLe: '2027-12-03',
      pieceId,
    };
    enregistrerConsentement({
      dossier,
      uid: 'u1',
      consentementId: pieceId,
      consentement: {
        versionTexte: '1.0',
        finalites: 'Texte',
        partageEquipe: true,
        partagePartenaires: false,
        mode: 'verbal_consigne',
        signataire: 'Alex Exemple',
        date: { seconds: 1, nanoseconds: 0 },
        valideJusquau: '2027-12-03',
      },
      resume,
      avecDocument: false,
    });
    const piece = lot.ops.find((o) => o.ref === 'dossiers/d1/consentements')!;
    expect(piece.id).toBe(pieceId);
    expect(piece.donnees.valideJusquau).toBe(resume.expireLe);
    expect(piece.donnees.partageEquipe).toBe(resume.partageEquipe);
    expect(lot.ops.find((o) => o.ref === 'dossiers/d1')?.donnees.consentement).toEqual(resume);
    expect(valider).toHaveBeenCalledTimes(1);
  });

  it('révocation : réécrit le résumé dans le même lot', () => {
    const resume: ConsentementResume = { statut: 'retire', partageEquipe: false, partagePartenaires: false };
    revoquerConsentement({ dossier, uid: 'u1', consentementId: 'k1', resume });
    expect(lot.ops.map((o) => o.ref)).toEqual(['dossiers/d1/consentements/k1', 'dossiers/d1']);
    expect(lot.ops[1]!.donnees.consentement).toEqual(resume);
    expect(valider).toHaveBeenCalledTimes(1);
  });
});
