/**
 * Actions sur un pré-dossier : forme des écritures (validation, refus) et cumul des appels de fusion.
 * Firestore, l'API et l'agenda sont simulés : on vérifie ce qui est mis dans le lot.
 */
import type { AvecId, Dossier } from '@diane/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const ops: { type: string; ref: string; donnees: Record<string, unknown> }[] = [];
const valider = vi.fn((_lot: unknown, _o?: unknown) => Promise.resolve());
const appel = vi.fn();
const charger = vi.fn();
const annuler = vi.fn();

vi.mock('firebase/firestore', () => ({
  arrayUnion: (...v: unknown[]) => ({ arrayUnion: v }),
  serverTimestamp: () => 'HEURE',
}));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock('@/components/commun', () => ({ lienFicheDossier: (id: string) => `/dossiers/${id}` }));
vi.mock('@/lib/audit', () => ({
  journaliser: (e: { details?: string }) => ops.push({ type: 'audit', ref: 'audit', donnees: e }),
}));
vi.mock('@/lib/api', () => ({
  appelApi: (...a: unknown[]) => appel(...a),
  ErreurApi: class extends Error {},
}));
vi.mock('@/features/agenda', () => ({
  chargerAnnulationsDossier: (...a: unknown[]) => charger(...a),
  annulerRendezVousDansLot: (...a: unknown[]) => annuler(...a),
}));
vi.mock('@/lib/firestore', () => ({
  nouveauLot: () => ({}),
  champsModification: (uid: string) => ({ modifieLe: 'HEURE', modifiePar: uid }),
  refs: {
    dossier: (id: string) => `dossiers/${id}`,
    notifications: () => 'notifications',
  },
  modifierDocument: (ref: string, donnees: Record<string, unknown>) =>
    ops.push({ type: 'maj', ref, donnees }),
  creerDocument: (ref: string, donnees: Record<string, unknown>) => ops.push({ type: 'creer', ref, donnees }),
  validerLot: (lot: unknown, o?: unknown) => valider(lot, o),
  traduireErreurFirestore: () => ({ code: 'acces_refuse', message: 'refus' }),
}));

import { fusionnerPreDossier, refuserPreDossier, validerPreDossier } from './actions';

const dossier = (beneficiaireUid: string | null) =>
  ({
    id: 'p1',
    numero: 'P-1',
    beneficiaireUid,
    coordonnees: { courriel: 'ancien@exemple.test', telephones: [] },
  }) as unknown as AvecId<Dossier>;

beforeEach(() => {
  ops.length = 0;
  valider.mockClear();
  appel.mockReset();
  charger.mockReset();
  annuler.mockReset();
});

describe('validerPreDossier (N-02)', () => {
  it('sans compte lié : aucune écriture du courriel', async () => {
    await validerPreDossier(dossier(null), 'int1', 'acc1', { courrielFiche: 'x@exemple.test' });
    const maj = ops.find((o) => o.type === 'maj')!;
    expect(maj.donnees).not.toHaveProperty(['coordonnees.courriel']);
    expect(maj.donnees.statut).toBe('actif');
  });

  it('compte lié : corrige le courriel de la fiche dans la même écriture', async () => {
    await validerPreDossier(dossier('b1'), 'int1', 'acc1', { courrielFiche: 'alex@exemple.test' });
    const maj = ops.find((o) => o.type === 'maj')!;
    expect(maj.donnees['coordonnees.courriel']).toBe('alex@exemple.test');
    // Refus des règles géré par l'action (message explicite), pas par le toast générique.
    expect(valider).toHaveBeenCalledWith(expect.anything(), { messageErreur: false });
  });

  it('compte lié, fiche déjà conforme : statut seul', async () => {
    await validerPreDossier(dossier('b1'), 'int1', 'acc1', { courrielFiche: null });
    const maj = ops.find((o) => o.type === 'maj')!;
    expect(maj.donnees).not.toHaveProperty(['coordonnees.courriel']);
  });
});

describe('refuserPreDossier', () => {
  it('annule les rendez-vous à venir dans le même lot', async () => {
    const annulations = [{ rdv: { id: 'r1' }, creneauId: 'c1' }];
    charger.mockResolvedValue(annulations);
    const r = await refuserPreDossier(dossier('b1'), 'doublon', '', 'acc1');
    expect(r).toEqual({ rendezVousAnnules: 1, rendezVousNonVerifies: false });
    expect(charger).toHaveBeenCalledWith('p1');
    expect(annuler).toHaveBeenCalledWith(expect.anything(), annulations, 'acc1');
    expect(ops.find((o) => o.type === 'maj')?.donnees.statut).toBe('refuse');
    expect(String(ops.find((o) => o.type === 'audit')?.donnees.details)).toMatch(
      /1 rendez-vous à venir annulé/,
    );
    expect(valider).toHaveBeenCalledTimes(1);
  });

  it('rendez-vous illisibles : refus enregistré seul, signalé', async () => {
    charger.mockRejectedValue(Object.assign(new Error('refus'), { code: 'permission-denied' }));
    const r = await refuserPreDossier(dossier(null), 'autre', 'x', 'acc1');
    expect(r).toEqual({ rendezVousAnnules: 0, rendezVousNonVerifies: true });
    expect(annuler).toHaveBeenCalledWith(expect.anything(), [], 'acc1');
    expect(valider).toHaveBeenCalledTimes(1);
  });
});

describe('fusionnerPreDossier', () => {
  it('rappelle tant que l’API répond « non terminé » et cumule les compteurs', async () => {
    appel
      .mockResolvedValueOnce({
        documentsDeplaces: 3,
        termine: false,
        rendezVousAnnules: 0,
        rendezVousRepris: 0,
      })
      .mockResolvedValueOnce({
        documentsDeplaces: 1,
        termine: true,
        compteRattache: false,
        rendezVousAnnules: 2,
        rendezVousRepris: 0,
      });
    const progression: number[] = [];
    const r = await fusionnerPreDossier('p1', { id: 'd1', numero: 'D-1' }, (n) => progression.push(n));
    expect(r).toEqual({
      numero: 'D-1',
      pieces: 4,
      compteRattache: false,
      rendezVousAnnules: 2,
      rendezVousRepris: 0,
    });
    expect(progression).toEqual([3, 4]);
    // N-02 : plus aucune attestation « identité vérifiée en personne ».
    for (const c of appel.mock.calls) {
      expect((c[2] as { corps: Record<string, unknown> }).corps).toEqual({
        preDossierId: 'p1',
        dossierCibleId: 'd1',
      });
    }
  });

  it('sans compte du portail : compteRattache absent', async () => {
    appel.mockResolvedValueOnce({
      documentsDeplaces: 0,
      termine: true,
      rendezVousAnnules: 0,
      rendezVousRepris: 0,
    });
    const r = await fusionnerPreDossier('p1', { id: 'd1', numero: 'D-1' });
    expect(r.compteRattache).toBeUndefined();
  });
});
