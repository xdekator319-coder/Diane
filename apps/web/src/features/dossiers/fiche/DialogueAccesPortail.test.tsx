/**
 * N-15, R-03 : l'adresse envoyée est celle de la fiche (non modifiable) ; un refus 422 est expliqué.
 */
import type { DossierAvecId } from '@diane/shared';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const appel = vi.fn();
vi.mock('@/lib/api', () => {
  class ErreurApi extends Error {
    constructor(
      readonly code: string,
      message?: string,
    ) {
      super(message ?? code);
    }
  }
  return {
    appelApi: (...a: unknown[]) => appel(...a),
    ErreurApi,
    messageErreurApi: (code: string) => code,
  };
});
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { ErreurApi } from '@/lib/api';

import { DialogueAccesPortail } from './DialogueAccesPortail';

const dossier = (statut: string, courriel: string | null) =>
  ({ id: 'd1', statut, coordonnees: { courriel, telephones: [] } }) as unknown as DossierAvecId;

beforeEach(() => {
  appel.mockReset();
  // La case à cocher (Radix) mesure sa taille : absent de jsdom.
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});

describe('DialogueAccesPortail', () => {
  it('adresse de la fiche en lecture seule, envoyée telle quelle', async () => {
    appel.mockResolvedValue({ uid: 'u1', existant: false, compteRemplace: true, courrielEnvoye: true });
    render(
      <DialogueAccesPortail
        dossier={dossier('actif', 'alex@exemple.test')}
        ouvert
        surChangementOuvert={() => {}}
      />,
    );
    const champ = screen.getByLabelText(/Courriel de la personne/);
    expect(champ).toHaveAttribute('readonly');
    expect(champ).toHaveValue('alex@exemple.test');
    expect(screen.getByText(/est supprimé et remplacé par un compte neuf/)).toBeInTheDocument();
    expect(screen.queryByText(/mot de passe sera remplacé|sessions/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Créer l’accès' }));
    expect(
      await screen.findByText(/supprimé et remplacé par un compte neuf, lié au dossier/),
    ).toBeInTheDocument();
    expect(appel).toHaveBeenCalledWith(
      'POST',
      '/portail/acces',
      expect.objectContaining({
        corps: { dossierId: 'd1', courriel: 'alex@exemple.test', envoyerInvitation: true },
      }),
    );
  });

  it('422 : message explicite', async () => {
    appel.mockRejectedValue(new ErreurApi('donnees_incoherentes'));
    render(
      <DialogueAccesPortail
        dossier={dossier('actif', 'alex@exemple.test')}
        ouvert
        surChangementOuvert={() => {}}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Créer l’accès' }));
    expect(await screen.findByText(/ne correspond plus à celle de la fiche/)).toHaveAttribute(
      'role',
      'alert',
    );
  });

  it('409 : raison donnée par le serveur', async () => {
    appel.mockRejectedValue(
      new ErreurApi('conflit', 'Un pré-dossier en attente est lié au compte existant à cette adresse.'),
    );
    render(
      <DialogueAccesPortail
        dossier={dossier('actif', 'alex@exemple.test')}
        ouvert
        surChangementOuvert={() => {}}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Créer l’accès' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/pré-dossier en attente/);
  });

  it('fiche sans adresse ou dossier fermé : aucun envoi possible', () => {
    const { unmount } = render(
      <DialogueAccesPortail dossier={dossier('actif', null)} ouvert surChangementOuvert={() => {}} />,
    );
    expect(screen.getByText(/n’a pas d’adresse courriel valide/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Créer l’accès' })).toBeNull();
    unmount();
    render(
      <DialogueAccesPortail
        dossier={dossier('clos', 'alex@exemple.test')}
        ouvert
        surChangementOuvert={() => {}}
      />,
    );
    expect(screen.getByText(/dossier actif ou en attente/)).toBeInTheDocument();
  });
});
