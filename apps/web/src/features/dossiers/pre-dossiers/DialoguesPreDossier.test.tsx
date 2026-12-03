/**
 * R-01 : validation d'un pré-dossier lié à un compte — explications, case « Ouvrir l'accès au portail »
 * cochée par défaut, erreurs d'étape affichées dans le dialogue et nouvel essai avec le retrait déjà obtenu.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/components/commun', () => ({
  SelecteurMembreEquipe: ({ id, onChange }: { id: string; onChange: (v: string | null) => void }) => (
    <select id={id} aria-label="Personne référente" onChange={(e) => onChange(e.target.value || null)}>
      <option value="">—</option>
      <option value="int1">Intervenant</option>
    </select>
  ),
}));

import { DialogueValidation } from './DialoguesPreDossier';
import { ErreurValidationPreDossier } from './regles';

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});

const choisirReferent = () =>
  fireEvent.change(screen.getByLabelText('Personne référente'), { target: { value: 'int1' } });

describe('DialogueValidation', () => {
  it('sans compte lié : validation directe, sans case du portail', () => {
    const onValider = vi.fn();
    const onFermer = vi.fn();
    render(
      <DialogueValidation
        numero="P-1"
        courrielFiche="alex@exemple.test"
        onFermer={onFermer}
        onValider={onValider}
        onValiderAvecCompte={vi.fn()}
      />,
    );
    expect(screen.queryByLabelText(/Ouvrir l’accès au portail/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Valider l’ouverture' }));
    expect(screen.getByRole('alert')).toHaveTextContent(/Choisissez la personne référente/);
    choisirReferent();
    fireEvent.click(screen.getByRole('button', { name: 'Valider l’ouverture' }));
    expect(onValider).toHaveBeenCalledWith('int1');
    expect(onFermer).toHaveBeenCalled();
  });

  it('compte lié : explique la suppression du compte, case cochée par défaut, plus de saisie d’adresse', async () => {
    const onValiderAvecCompte = vi.fn().mockResolvedValue(undefined);
    render(
      <DialogueValidation
        numero="P-1"
        compteLie
        courrielFiche="Alex@Exemple.test"
        onFermer={vi.fn()}
        onValider={vi.fn()}
        onValiderAvecCompte={onValiderAvecCompte}
      />,
    );
    expect(screen.getByText(/rien ne garantit/)).toHaveTextContent(/compte sera supprimé et remplacé/);
    expect(screen.getByText('alex@exemple.test')).toBeInTheDocument();
    expect(screen.getByText(/réservations faites en ligne/)).toBeInTheDocument();
    expect(screen.getByText(/consentement saisi en ligne est à confirmer/)).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByText(/confirmé avec la personne/)).toBeNull();
    expect(screen.getByRole('checkbox', { name: /Ouvrir l’accès au portail/ })).toBeChecked();
    choisirReferent();
    fireEvent.click(screen.getByRole('button', { name: 'Supprimer le compte et valider' }));
    await vi.waitFor(() =>
      expect(onValiderAvecCompte).toHaveBeenCalledWith('int1', {
        ouvrirPortail: true,
        retraitPrecedent: null,
      }),
    );
  });

  it('case décochée : pas d’ouverture du portail', async () => {
    const onValiderAvecCompte = vi.fn().mockResolvedValue(undefined);
    render(
      <DialogueValidation
        numero="P-1"
        compteLie
        courrielFiche="alex@exemple.test"
        onFermer={vi.fn()}
        onValider={vi.fn()}
        onValiderAvecCompte={onValiderAvecCompte}
      />,
    );
    choisirReferent();
    fireEvent.click(screen.getByRole('checkbox', { name: /Ouvrir l’accès au portail/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Supprimer le compte et valider' }));
    await vi.waitFor(() =>
      expect(onValiderAvecCompte).toHaveBeenCalledWith('int1', {
        ouvrirPortail: false,
        retraitPrecedent: null,
      }),
    );
  });

  it('fiche sans courriel : pas de case, renvoi vers la fiche', () => {
    render(
      <DialogueValidation
        numero="P-1"
        compteLie
        courrielFiche={null}
        onFermer={vi.fn()}
        onValider={vi.fn()}
        onValiderAvecCompte={vi.fn()}
      />,
    );
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.getByText(/« Créer l’accès au portail »/)).toBeInTheDocument();
  });

  it('échec de la validation après le retrait : message, puis nouvel essai avec le retrait obtenu', async () => {
    const retrait = { ok: true as const, retire: true, rendezVousAnnules: 1, piecesMasquees: 0 };
    const onValiderAvecCompte = vi
      .fn()
      .mockRejectedValueOnce(new ErreurValidationPreDossier('validation', new Error('refus'), retrait))
      .mockResolvedValueOnce(undefined);
    const onFermer = vi.fn();
    render(
      <DialogueValidation
        numero="P-1"
        compteLie
        courrielFiche="alex@exemple.test"
        onFermer={onFermer}
        onValider={vi.fn()}
        onValiderAvecCompte={onValiderAvecCompte}
      />,
    );
    choisirReferent();
    fireEvent.click(screen.getByRole('button', { name: 'Supprimer le compte et valider' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/le retrait ne sera pas refait/);
    fireEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    await vi.waitFor(() =>
      expect(onValiderAvecCompte).toHaveBeenLastCalledWith('int1', {
        ouvrirPortail: true,
        retraitPrecedent: retrait,
      }),
    );
    // Le parent ferme le dialogue en cas de succès ; le dialogue ne se ferme pas de lui-même.
    expect(onFermer).not.toHaveBeenCalled();
  });
});
