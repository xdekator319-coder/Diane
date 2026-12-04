/**
 * R-01, T-01 : validation d'un pré-dossier lié à un compte — explications, plus aucune ouverture du portail
 * (avertissement sur l'adresse saisie en ligne, aussi sans compte lié), erreurs d'étape affichées dans le
 * dialogue et nouvel essai avec le retrait déjà obtenu.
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
  it('sans compte lié, hors portail : validation directe, sans case ni avertissement', () => {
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
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByText(/Adresse courriel à confirmer/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Valider l’ouverture' }));
    expect(screen.getByRole('alert')).toHaveTextContent(/Choisissez la personne référente/);
    choisirReferent();
    fireEvent.click(screen.getByRole('button', { name: 'Valider l’ouverture' }));
    expect(onValider).toHaveBeenCalledWith('int1');
    expect(onFermer).toHaveBeenCalled();
  });

  it('venu du portail sans compte lié : avertissement sur l’adresse, validation directe', () => {
    const onValider = vi.fn();
    render(
      <DialogueValidation
        numero="P-1"
        venuDuPortail
        courrielFiche="alex@exemple.test"
        onFermer={vi.fn()}
        onValider={onValider}
        onValiderAvecCompte={vi.fn()}
      />,
    );
    const note = screen.getByRole('note');
    expect(note).toHaveTextContent(/Adresse courriel à confirmer avec la personne/);
    expect(note).toHaveTextContent(/saisie en ligne par l’auteur de la demande/);
    expect(note).toHaveTextContent(/validation n’ouvre pas le portail/);
    expect(note).toHaveTextContent(/« Créer l’accès au portail »/);
    expect(screen.queryByRole('checkbox')).toBeNull();
    const bouton = screen.getByRole('button', { name: 'Valider l’ouverture' });
    expect(bouton).toHaveAttribute('aria-describedby', note.id);
    choisirReferent();
    fireEvent.click(bouton);
    expect(onValider).toHaveBeenCalledWith('int1');
  });

  it('compte lié : suppression du compte expliquée, aucune case d’ouverture du portail', async () => {
    const onValiderAvecCompte = vi.fn().mockResolvedValue(undefined);
    render(
      <DialogueValidation
        numero="P-1"
        compteLie
        venuDuPortail
        courrielFiche="Alex@Exemple.test"
        onFermer={vi.fn()}
        onValider={vi.fn()}
        onValiderAvecCompte={onValiderAvecCompte}
      />,
    );
    expect(screen.getByText(/rien ne garantit/)).toHaveTextContent(/compte sera supprimé\./);
    expect(screen.getByText('alex@exemple.test')).toBeInTheDocument();
    expect(screen.getByText(/réservations faites en ligne/)).toBeInTheDocument();
    expect(screen.getByText(/marquées « provenance non vérifiée »/)).toBeInTheDocument();
    expect(screen.getByText(/consentement saisi en ligne sera remis à « absent »/)).toBeInTheDocument();
    expect(screen.getByRole('note')).toHaveTextContent(/validation n’ouvre pas le portail/);
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByLabelText(/Ouvrir l’accès au portail/)).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();
    choisirReferent();
    fireEvent.click(screen.getByRole('button', { name: 'Supprimer le compte et valider' }));
    await vi.waitFor(() => expect(onValiderAvecCompte).toHaveBeenCalledWith('int1', null));
  });

  it('compte lié, fiche sans courriel : avertissement sans adresse', () => {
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
    expect(screen.getByRole('note')).toHaveTextContent(/« Créer l’accès au portail »/);
  });

  it('échec de la validation après le retrait : message, puis nouvel essai avec le retrait obtenu', async () => {
    const retrait = {
      ok: true as const,
      retire: true,
      rendezVousAnnules: 1,
      piecesMasquees: 0,
      consentementNeutralise: true,
    };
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
    await vi.waitFor(() => expect(onValiderAvecCompte).toHaveBeenLastCalledWith('int1', retrait));
    // Le parent ferme le dialogue en cas de succès ; le dialogue ne se ferme pas de lui-même.
    expect(onFermer).not.toHaveBeenCalled();
  });
});
