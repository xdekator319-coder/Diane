/**
 * R-06 : sur un pré-dossier, la personne ne crée plus la fiche de la pièce ; le fichier part directement par
 * `PUT /api/fichiers/…` avec le titre et la catégorie en en-têtes, et l'API crée la fiche (plafonnée).
 */
import { ENTETE_PIECE_CATEGORIE, ENTETE_PIECE_NOM, PLAFOND_PIECES_PRE_DOSSIER } from '@diane/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const televerser = vi.fn();
const creer = vi.fn((_ref: unknown, _d: unknown, _o?: unknown) => ({ id: 'fiche1' }));
const valider = vi.fn((_lot: unknown, _o?: unknown) => Promise.resolve());

vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  televerserFichier: (...a: unknown[]) => televerser(...a),
}));
vi.mock('firebase/firestore', () => ({ doc: () => ({ id: 'neuf1' }) }));
vi.mock('@/lib/audit', () => ({ journaliser: vi.fn() }));
vi.mock('@/lib/hors-ligne', () => ({ estEnLigne: () => true }));
vi.mock('@/lib/firestore', () => ({
  refs: { documents: (id: string) => `dossiers/${id}/documents` },
  nouveauLot: () => ({}),
  champsCreation: (uid: string) => ({ creePar: uid }),
  creerDocument: (ref: unknown, d: unknown, o?: unknown) => creer(ref, d, o),
  validerLot: (lot: unknown, o?: unknown) => valider(lot, o),
}));

import { ErreurApi } from '@/lib/api';

import { deposerNouvellePiece, entetesNouvellePiece } from './depot';
import { messageErreurPortail } from './erreurs';

const fichier = new File(['x'], 'bail.pdf', { type: 'application/pdf' });
const piece = (statutDossier: 'pre_dossier' | 'actif' | null) => ({
  uid: 'b1',
  dossierId: 'p1',
  statutDossier,
  categorie: 'domicile' as const,
  nom: '  Bail 2026 / été ',
  fichier,
});

beforeEach(() => {
  televerser.mockReset();
  creer.mockClear();
  valider.mockClear();
});

describe('deposerNouvellePiece', () => {
  it('pré-dossier : aucune fiche créée côté client, PUT direct avec les en-têtes de la pièce', async () => {
    televerser.mockResolvedValue({});
    const id = await deposerNouvellePiece(piece('pre_dossier'));
    expect(id).toBe('neuf1');
    expect(creer).not.toHaveBeenCalled();
    expect(valider).not.toHaveBeenCalled();
    expect(televerser).toHaveBeenCalledWith('p1', 'neuf1', fichier, 'bail.pdf', undefined, {
      [ENTETE_PIECE_NOM]: encodeURIComponent('Bail 2026 / été'),
      [ENTETE_PIECE_CATEGORIE]: 'domicile',
    });
  });

  it('dossier actif : flux inchangé (fiche créée et confirmée, puis fichier)', async () => {
    televerser.mockResolvedValue({});
    const id = await deposerNouvellePiece(piece('actif'));
    expect(id).toBe('fiche1');
    expect(creer).toHaveBeenCalledTimes(1);
    expect(valider).toHaveBeenCalledWith(expect.anything(), { messageErreur: false });
    expect(televerser).toHaveBeenCalledWith('p1', 'fiche1', fichier, 'bail.pdf');
  });

  it('statut inconnu : rien n’est envoyé', async () => {
    await expect(deposerNouvellePiece(piece(null))).rejects.toBeInstanceOf(ErreurApi);
    expect(televerser).not.toHaveBeenCalled();
    expect(creer).not.toHaveBeenCalled();
  });

  it('pré-dossier : 429, 404 et 400 traduits pour la personne', async () => {
    const cas: [ErreurApi, RegExp][] = [
      [new ErreurApi('quota_depasse', 'x', 429), new RegExp(`${PLAFOND_PIECES_PRE_DOSSIER} au total`)],
      [new ErreurApi('introuvable', 'x', 404), /n’accepte plus de nouveaux documents en ligne/],
      [new ErreurApi('requete_invalide', 'x', 400), /n’a pas été accepté/],
    ];
    for (const [erreur, attendu] of cas) {
      televerser.mockRejectedValueOnce(erreur);
      const e = await deposerNouvellePiece(piece('pre_dossier')).catch((x: unknown) => x);
      expect(messageErreurPortail(e, 'envoi_fichier')).toMatch(attendu);
    }
  });

  it('pré-dossier : une autre erreur reste inchangée (message du contexte)', async () => {
    televerser.mockRejectedValueOnce(new ErreurApi('fichier_trop_volumineux', 'x', 413));
    const e = await deposerNouvellePiece(piece('pre_dossier')).catch((x: unknown) => x);
    expect(messageErreurPortail(e, 'envoi_fichier')).toMatch(/trop lourd/);
  });
});

describe('entetesNouvellePiece', () => {
  it('titre vide : « Document » ; catégorie inconnue : refus', () => {
    expect(entetesNouvellePiece('   ', 'identite')?.[ENTETE_PIECE_NOM]).toBe('Document');
    expect(entetesNouvellePiece('x', 'inconnue' as never)).toBeNull();
  });
});
