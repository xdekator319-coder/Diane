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
  ErreurApi: class extends Error {
    constructor(
      readonly code: string,
      message?: string,
    ) {
      super(message ?? code);
    }
  },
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

import { ErreurApi } from '@/lib/api';

import {
  fusionnerPreDossier,
  refuserPreDossier,
  validerPreDossier,
  validerPreDossierAvecCompte,
} from './actions';
import { ErreurValidationPreDossier } from './regles';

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

describe('validerPreDossier (sans compte lié)', () => {
  it('écriture directe, sans appel à l’API', async () => {
    await validerPreDossier(dossier(null), 'int1', 'acc1');
    const maj = ops.find((o) => o.type === 'maj')!;
    expect(maj.donnees.statut).toBe('actif');
    expect(maj.donnees).not.toHaveProperty(['coordonnees.courriel']);
    expect(appel).not.toHaveBeenCalled();
  });
});

describe('validerPreDossierAvecCompte (R-01)', () => {
  const retrait = { ok: true, retire: true, rendezVousAnnules: 2, piecesMasquees: 3 };

  it('retrait, puis validation, puis compte neuf à l’adresse de la fiche', async () => {
    appel
      .mockResolvedValueOnce(retrait)
      .mockResolvedValueOnce({ uid: 'n1', existant: false, compteRemplace: false, courrielEnvoye: true });
    const r = await validerPreDossierAvecCompte(dossier('b1'), 'int1', 'acc1', { ouvrirPortail: true });
    expect(appel.mock.calls.map((c) => c[1])).toEqual(['/portail/acces/retrait', '/portail/acces']);
    expect(appel.mock.calls[1]?.[2]).toMatchObject({
      corps: { dossierId: 'p1', courriel: 'ancien@exemple.test', envoyerInvitation: true },
    });
    // La validation n'est écrite qu'après le retrait, et sa confirmation est attendue.
    expect(valider).toHaveBeenCalledWith(expect.anything(), { messageErreur: false });
    expect(ops.find((o) => o.type === 'maj')?.donnees.statut).toBe('actif');
    expect(r).toEqual({
      numero: 'P-1',
      compteRetire: true,
      rendezVousAnnules: 2,
      piecesMasquees: 3,
      acces: { etat: 'cree', courriel: 'ancien@exemple.test', courrielEnvoye: true },
    });
  });

  it('échec du retrait : rien n’est écrit', async () => {
    appel.mockRejectedValueOnce(new Error('réseau'));
    const e = await validerPreDossierAvecCompte(dossier('b1'), 'int1', 'acc1', {
      ouvrirPortail: true,
    }).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(ErreurValidationPreDossier);
    expect((e as ErreurValidationPreDossier).etape).toBe('retrait');
    expect(valider).not.toHaveBeenCalled();
  });

  it('échec de la validation après le retrait : nouvel essai qui cumule le premier retrait', async () => {
    appel.mockResolvedValueOnce(retrait);
    valider.mockRejectedValueOnce(new Error('permission-denied'));
    const e = (await validerPreDossierAvecCompte(dossier('b1'), 'int1', 'acc1', {
      ouvrirPortail: false,
    }).catch((x: unknown) => x)) as ErreurValidationPreDossier;
    expect(e.etape).toBe('validation');
    expect(e.retrait).toEqual(retrait);
    // Second essai : le retrait (idempotent) ne retire plus rien, le bilan garde le premier.
    appel.mockResolvedValueOnce({ ok: true, retire: false, rendezVousAnnules: 0, piecesMasquees: 0 });
    const r = await validerPreDossierAvecCompte(dossier('b1'), 'int1', 'acc1', {
      ouvrirPortail: false,
      retraitPrecedent: e.retrait,
    });
    expect(r).toMatchObject({
      compteRetire: true,
      rendezVousAnnules: 2,
      piecesMasquees: 3,
      acces: { etat: 'non_demande' },
    });
    expect(appel).toHaveBeenCalledTimes(2);
  });

  it('échec de l’ouverture du portail : validation acquise, échec signalé', async () => {
    appel
      .mockResolvedValueOnce(retrait)
      .mockRejectedValueOnce(new ErreurApi('conflit', 'Compte du personnel.'));
    const r = await validerPreDossierAvecCompte(dossier('b1'), 'int1', 'acc1', { ouvrirPortail: true });
    expect(r.acces).toEqual({ etat: 'echec', message: 'Compte du personnel.' });
  });

  it('fiche sans courriel : pas d’ouverture du portail', async () => {
    appel.mockResolvedValueOnce(retrait);
    const d = { ...dossier('b1'), coordonnees: { telephones: [] } } as unknown as AvecId<Dossier>;
    const r = await validerPreDossierAvecCompte(d, 'int1', 'acc1', { ouvrirPortail: true });
    expect(r.acces).toEqual({ etat: 'sans_courriel' });
    expect(appel).toHaveBeenCalledTimes(1);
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

describe('fusionnerPreDossier (R-03, R-04)', () => {
  it('rappelle tant que l’API répond « non terminé » et cumule les compteurs', async () => {
    appel
      .mockResolvedValueOnce({
        documentsDeplaces: 3,
        termine: false,
        rendezVousAnnules: 0,
        compteSupprime: false,
      })
      .mockResolvedValueOnce({
        documentsDeplaces: 1,
        termine: true,
        rendezVousAnnules: 2,
        compteSupprime: true,
      });
    const progression: number[] = [];
    const r = await fusionnerPreDossier('p1', { id: 'd1', numero: 'D-1' }, (n) => progression.push(n));
    expect(r).toEqual({ numero: 'D-1', pieces: 4, compteSupprime: true, rendezVousAnnules: 2 });
    expect(progression).toEqual([3, 4]);
    for (const c of appel.mock.calls) {
      expect((c[2] as { corps: Record<string, unknown> }).corps).toEqual({
        preDossierId: 'p1',
        dossierCibleId: 'd1',
      });
    }
  });

  it('sans compte du portail : compteSupprime faux', async () => {
    appel.mockResolvedValueOnce({
      documentsDeplaces: 0,
      termine: true,
      rendezVousAnnules: 0,
      compteSupprime: false,
    });
    const r = await fusionnerPreDossier('p1', { id: 'd1', numero: 'D-1' });
    expect(r.compteSupprime).toBe(false);
  });
});
