/**
 * « Ma demande » une fois la demande déposée (cet écran, un autre onglet ou un autre appareil) : retour à
 * l'accueil du portail, qui affiche l'état de la demande ; jamais « Accès refusé ».
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const remplacer = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: remplacer, push: vi.fn() }) }));
vi.mock('../hooks', () => ({
  usePortail: () => ({
    uid: 'u1',
    profil: { prenom: 'A', nom: 'B', courriel: 'a@exemple.org', dossierId: 'pd1' },
    dossierId: 'pd1',
    // Module refermé depuis : ne change rien pour une demande déjà déposée.
    modules: { autoInscription: { actif: false, domaines: [] }, depotPieces: { actif: true } },
    organisme: { nom: 'Organisme test' },
  }),
}));

import PreDemandePage from './PreDemandePage';

describe('PreDemandePage', () => {
  it('demande déjà déposée : état annoncé et retour à l’accueil, sans « Accès refusé »', () => {
    render(<PreDemandePage />);
    expect(screen.getByRole('status')).toHaveTextContent('Votre demande est déjà envoyée');
    expect(screen.getByRole('link', { name: 'Retourner à mon espace' })).toHaveAttribute(
      'href',
      expect.stringMatching(/^\/portail\/?$/),
    );
    expect(screen.queryByText(/accès refusé/i)).not.toBeInTheDocument();
    expect(remplacer).toHaveBeenCalledWith('/portail/');
  });
});
