/**
 * Messagerie d'un compte auto-inscrit (pré-dossier) : lecture des messages de l'équipe, aucune zone de
 * saisie (les règles refusent l'écriture), coordonnées de l'organisme à la place.
 */
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const proprietesFil = vi.fn((_p: Record<string, unknown>) => undefined);
let portail: Record<string, unknown> = {};

vi.mock('@/features/messagerie', () => ({
  FilMessages: (p: Record<string, unknown>) => {
    proprietesFil(p);
    return <div data-testid="fil" />;
  },
}));
vi.mock('@/features/ari/branchements/ActionAriMessage', () => ({ ActionAriMessagePortail: () => null }));
vi.mock('../hooks', () => ({ usePortail: () => portail }));

import { EspaceMessages, TEXTE_MESSAGERIE_EN_ATTENTE } from './MessagesPortailPage';

const organisme = { nom: 'Organisme test', telephone: '418 555-0100', courriel: 'accueil@exemple.org' };

function etat(autoInscrit: boolean) {
  return {
    dossierId: 'pd1',
    dossier: { chargement: false, donnees: { id: 'pd1', statut: autoInscrit ? 'pre_dossier' : 'actif' } },
    modules: { messagerie: { actif: true } },
    peut: () => true,
    autoInscrit,
    organisme,
  };
}

describe('EspaceMessages', () => {
  beforeEach(() => proprietesFil.mockClear());

  it('compte auto-inscrit : fil en lecture seule et coordonnées de l’organisme', () => {
    portail = etat(true);
    render(<EspaceMessages />);
    expect(screen.getByTestId('fil')).toBeInTheDocument();
    expect(proprietesFil).toHaveBeenCalled();
    expect(proprietesFil.mock.calls.every(([p]) => p.peutEcrire === false)).toBe(true);
    expect(screen.getByText(TEXTE_MESSAGERIE_EN_ATTENTE)).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Coordonnées de Organisme test' })).toBeInTheDocument();
    expect(screen.getByText('418 555-0100')).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });

  it('compte définitif : la saisie reste proposée', () => {
    portail = etat(false);
    render(<EspaceMessages />);
    expect(proprietesFil.mock.calls.at(-1)?.[0].peutEcrire).toBe(true);
    expect(screen.queryByText(TEXTE_MESSAGERIE_EN_ATTENTE)).not.toBeInTheDocument();
  });
});
