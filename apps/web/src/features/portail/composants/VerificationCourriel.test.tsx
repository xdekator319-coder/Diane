/**
 * Rappel de vérification du courriel sur l'accueil du portail (S-01, S-27) :
 * envoi unique à l'arrivée, renvoi à la demande, rien pour une adresse déjà confirmée.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const envoyer = vi.fn((..._args: unknown[]) => Promise.resolve());
const renouveler = vi.fn((_force?: boolean) => Promise.resolve('jeton'));
type FauxCompte = {
  uid: string;
  emailVerified: boolean;
  getIdTokenResult: () => Promise<{ claims: Record<string, unknown> }>;
  getIdToken: (force?: boolean) => Promise<string>;
  reload: () => Promise<void>;
};
function compte(uid: string, emailVerified: boolean, jetonAJour = emailVerified): FauxCompte {
  return {
    uid,
    emailVerified,
    getIdTokenResult: () => Promise.resolve({ claims: { email_verified: jetonAJour } }),
    getIdToken: (force) => renouveler(force),
    reload: () => Promise.resolve(),
  };
}
let utilisateur: FauxCompte | null = null;

vi.mock('@/lib/auth', () => ({
  CHEMINS: { portail: '/portail/' },
  envoyerVerificationCourriel: (...args: unknown[]) => envoyer(...args),
  useAuth: () => ({ utilisateurFirebase: utilisateur }),
}));

import { useCourrielConfirme, VerificationCourriel } from './VerificationCourriel';

/** Écran qui attend la confirmation (pré-demande, réservation). */
function Attente() {
  return <p>{useCourrielConfirme() ? 'envoi possible' : 'envoi bloqué'}</p>;
}

describe('VerificationCourriel', () => {
  beforeEach(() => {
    envoyer.mockClear();
    renouveler.mockClear();
    envoyer.mockImplementation(() => Promise.resolve());
    sessionStorage.clear();
  });

  it("n'affiche rien et n'envoie rien quand l'adresse est confirmée", () => {
    utilisateur = compte('u1', true);
    const { container } = render(<VerificationCourriel />);
    expect(container).toBeEmptyDOMElement();
    expect(envoyer).not.toHaveBeenCalled();
    expect(renouveler).not.toHaveBeenCalled();
  });

  it("renouvelle le jeton quand il porte encore l'ancien état", async () => {
    utilisateur = compte('u1b', true, false);
    render(<VerificationCourriel />);
    await waitFor(() => expect(renouveler).toHaveBeenCalledWith(true));
    expect(envoyer).not.toHaveBeenCalled();
  });

  it("se masque au retour sur l'onglet une fois l'adresse confirmée ailleurs", async () => {
    const c = compte('u1c', false);
    c.reload = () => {
      c.emailVerified = true;
      return Promise.resolve();
    };
    utilisateur = c;
    const { container } = render(<VerificationCourriel />);
    await waitFor(() => expect(envoyer).toHaveBeenCalledTimes(1));
    fireEvent(document, new Event('visibilitychange'));
    await waitFor(() => expect(container).toBeEmptyDOMElement());
    expect(renouveler).toHaveBeenCalledWith(true);
  });

  it('envoie le courriel une seule fois par session et revient vers le portail', async () => {
    utilisateur = compte('u2', false);
    const premier = render(<VerificationCourriel />);
    await waitFor(() => expect(envoyer).toHaveBeenCalledTimes(1));
    expect(envoyer).toHaveBeenCalledWith(utilisateur, '/portail/');
    expect(screen.getByText('Confirmez votre adresse courriel')).toBeInTheDocument();
    premier.unmount();

    render(<VerificationCourriel />);
    expect(screen.getByText('Confirmez votre adresse courriel')).toBeInTheDocument();
    expect(envoyer).toHaveBeenCalledTimes(1);
  });

  it('permet de redemander le courriel et signale un échec', async () => {
    utilisateur = compte('u3', false);
    render(<VerificationCourriel />);
    await waitFor(() => expect(envoyer).toHaveBeenCalledTimes(1));

    envoyer.mockImplementationOnce(() => Promise.reject(new Error('auth/too-many-requests')));
    fireEvent.click(screen.getByRole('button', { name: 'Renvoyer le courriel' }));
    expect(await screen.findByText(/Envoi impossible pour le moment/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Renvoyer le courriel' }));
    expect(await screen.findByText('Courriel envoyé.')).toBeInTheDocument();
    expect(envoyer).toHaveBeenCalledTimes(3);
  });

  it('N-03 : la confirmation constatée débloque les autres écrans de la page', async () => {
    const c = compte('u4', false);
    c.reload = () => {
      c.emailVerified = true;
      return Promise.resolve();
    };
    utilisateur = c;
    render(
      <>
        <VerificationCourriel message="Vous devrez confirmer votre adresse avant d’envoyer." />
        <Attente />
      </>,
    );
    expect(screen.getByText('envoi bloqué')).toBeInTheDocument();
    expect(screen.getByText('Vous devrez confirmer votre adresse avant d’envoyer.')).toBeInTheDocument();
    await waitFor(() => expect(envoyer).toHaveBeenCalledTimes(1));
    fireEvent(document, new Event('visibilitychange'));
    expect(await screen.findByText('envoi possible')).toBeInTheDocument();
  });
});
