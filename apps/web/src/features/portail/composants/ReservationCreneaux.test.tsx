/**
 * N-12, N-03 : les créneaux ne sont écoutés que pour un dossier « actif », ou un pré-dossier dont
 * l'adresse courriel est confirmée ; un refus de lecture n'est pas présenté comme une panne.
 */
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

type EtatDossier = { donnees: { statut: string } | null; chargement: boolean };
let portail: { dossierId: string | null; dossier: EtatDossier };
let utilisateur: { uid: string; emailVerified: boolean } | null;
const creneaux = vi.fn((_actif: boolean) => ({
  donnees: [] as unknown[],
  chargement: false,
  erreur: null as unknown,
  accesRefuse: false,
}));

vi.mock('../hooks', () => ({
  usePortail: () => portail,
  useCreneauxLibres: (actif: boolean) => creneaux(actif),
}));
vi.mock('@/lib/auth', () => ({
  CHEMINS: { portail: '/portail/' },
  envoyerVerificationCourriel: () => Promise.resolve(),
  useAuth: () => ({
    utilisateurFirebase: utilisateur && {
      ...utilisateur,
      getIdTokenResult: () => Promise.resolve({ claims: {} }),
      getIdToken: () => Promise.resolve(''),
      reload: () => Promise.resolve(),
    },
  }),
}));
vi.mock('@/lib/api', () => ({ appelApi: vi.fn(), ErreurApi: class extends Error {} }));
vi.mock('sonner', () => ({ toast: { success: vi.fn() } }));

import { ReservationCreneaux } from './ReservationCreneaux';

beforeEach(() => {
  creneaux.mockClear();
  sessionStorage.clear();
  utilisateur = { uid: 'u1', emailVerified: true };
});

describe('ReservationCreneaux', () => {
  it('sans dossier : aucune écoute des créneaux', () => {
    portail = { dossierId: null, dossier: { donnees: null, chargement: false } };
    render(<ReservationCreneaux referentId={null} />);
    expect(creneaux).not.toHaveBeenCalled();
    expect(screen.getByText('Réservation en ligne indisponible pour votre dossier')).toBeInTheDocument();
  });

  it('dossier clos : aucune écoute des créneaux', () => {
    portail = { dossierId: 'd1', dossier: { donnees: { statut: 'clos' }, chargement: false } };
    render(<ReservationCreneaux referentId={null} />);
    expect(creneaux).not.toHaveBeenCalled();
  });

  it('pré-dossier, adresse non confirmée : invitation à confirmer, aucune écoute', () => {
    utilisateur = { uid: 'u2', emailVerified: false };
    portail = { dossierId: 'd1', dossier: { donnees: { statut: 'pre_dossier' }, chargement: false } };
    render(<ReservationCreneaux referentId={null} />);
    expect(creneaux).not.toHaveBeenCalled();
    expect(screen.getByText('Confirmez votre adresse courriel')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Renvoyer le courriel' })).toBeInTheDocument();
  });

  it('pré-dossier non confirmé, rappel déjà affiché plus haut : message court', () => {
    utilisateur = { uid: 'u3', emailVerified: false };
    portail = { dossierId: 'd1', dossier: { donnees: { statut: 'pre_dossier' }, chargement: false } };
    render(<ReservationCreneaux referentId={null} rappelCourrielAilleurs />);
    expect(screen.getByText('Confirmez d’abord votre adresse courriel')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Renvoyer le courriel' })).toBeNull();
  });

  it('pré-dossier confirmé : écoute des créneaux', () => {
    portail = { dossierId: 'd1', dossier: { donnees: { statut: 'pre_dossier' }, chargement: false } };
    render(<ReservationCreneaux referentId={null} />);
    expect(creneaux).toHaveBeenCalledWith(true);
  });

  it('lecture refusée par les règles : indisponible, pas une panne de connexion', () => {
    portail = { dossierId: 'd1', dossier: { donnees: { statut: 'actif' }, chargement: false } };
    creneaux.mockReturnValueOnce({
      donnees: [],
      chargement: false,
      erreur: { code: 'acces_refuse' },
      accesRefuse: true,
    });
    render(<ReservationCreneaux referentId={null} />);
    expect(screen.getByText('Réservation en ligne indisponible pour votre dossier')).toBeInTheDocument();
    expect(screen.queryByText(/n’ont pas pu être affichées/)).toBeNull();
  });
});
