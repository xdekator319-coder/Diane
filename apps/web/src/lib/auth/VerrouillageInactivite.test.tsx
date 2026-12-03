/**
 * Verrouillage pour inactivité : préavis modal (Q-42) et verrouillage hors ligne avec purge (S-14).
 */
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const verrouillerSession = vi.fn(() => Promise.resolve());
vi.mock('@/lib/auth/session', () => ({ verrouillerSession: () => verrouillerSession() }));
vi.mock('@/lib/auth/AuthProvider', () => ({
  useAuth: () => ({ statut: 'pret', config: { securite: { verrouillageInactiviteMin: 5 } } }),
}));

import { VerrouillageInactivite } from './VerrouillageInactivite';

function enLigne(valeur: boolean) {
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => valeur });
}

describe('VerrouillageInactivite', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    verrouillerSession.mockClear();
  });
  afterEach(() => {
    vi.useRealTimers();
    enLigne(true);
  });

  it('affiche un préavis modal focalisé sur « Rester connecté·e » deux minutes avant', async () => {
    render(<VerrouillageInactivite />);
    await act(() => vi.advanceTimersByTimeAsync(3 * 60_000 + 15_000));
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Rester connecté·e' })).toHaveFocus();
    expect(verrouillerSession).not.toHaveBeenCalled();
  });

  it('verrouille aussi hors ligne : interface masquée et purge demandée', async () => {
    enLigne(false);
    const { container } = render(
      <>
        <p>Contenu du dossier</p>
        <VerrouillageInactivite />
      </>,
    );
    await act(() => vi.advanceTimersByTimeAsync(5 * 60_000 + 15_000));
    expect(verrouillerSession).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/Session verrouillée/)).toBeInTheDocument();
    expect(container.ownerDocument.querySelector('[role="alertdialog"][aria-modal="true"]')).not.toBeNull();
  });

  it('l’activité repousse le verrouillage', async () => {
    render(<VerrouillageInactivite />);
    await act(() => vi.advanceTimersByTimeAsync(4 * 60_000));
    act(() => {
      window.dispatchEvent(new Event('keydown'));
    });
    await act(() => vi.advanceTimersByTimeAsync(2 * 60_000));
    expect(verrouillerSession).not.toHaveBeenCalled();
  });
});
