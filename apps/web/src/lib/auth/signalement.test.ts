/**
 * T-02 : avant de fermer une session refusée pour adresse discordante ou non vérifiée, un seul `GET /api/moi`
 * avec le jeton courant (au mieux, délai court), puis la déconnexion — même si l'API échoue ou ne répond pas.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

const appelApi = vi.fn((..._a: unknown[]): Promise<unknown> => Promise.resolve({}));
const deconnecter = vi.fn((..._a: unknown[]) => Promise.resolve());
vi.mock('@/lib/api', () => ({ appelApi: (...a: unknown[]) => appelApi(...a) }));
vi.mock('@/lib/auth/session', () => ({ deconnecter: (...a: unknown[]) => deconnecter(...a) }));

import { fermerSessionAdresseDiscordante, signalerAnomalieSession } from './signalement';

afterEach(() => {
  appelApi.mockReset();
  appelApi.mockImplementation(() => Promise.resolve({}));
  deconnecter.mockClear();
  vi.useRealTimers();
});

describe('signalement T-02', () => {
  it('appelle GET /moi une fois, authentifié, puis déconnecte avec le motif « adresse modifiée »', async () => {
    await fermerSessionAdresseDiscordante();
    expect(appelApi).toHaveBeenCalledTimes(1);
    const [methode, chemin, options] = appelApi.mock.calls[0]!;
    expect(methode).toBe('GET');
    expect(chemin).toBe('/moi');
    // Appel authentifié (option par défaut de `appelApi`), annulable au délai.
    expect((options as { authentifie?: boolean }).authentifie).toBeUndefined();
    expect((options as { signal?: AbortSignal }).signal).toBeInstanceOf(AbortSignal);
    expect(deconnecter).toHaveBeenCalledTimes(1);
    expect(deconnecter).toHaveBeenCalledWith({ motif: 'adresse-modifiee' });
    expect(appelApi.mock.invocationCallOrder[0]!).toBeLessThan(deconnecter.mock.invocationCallOrder[0]!);
  });

  it('erreur de l’API (403, réseau…) : ignorée, la déconnexion a lieu', async () => {
    appelApi.mockImplementation(() => Promise.reject(new Error('403')));
    await expect(fermerSessionAdresseDiscordante()).resolves.toBeUndefined();
    expect(deconnecter).toHaveBeenCalledTimes(1);
  });

  it('API sans réponse : rend la main au délai et annule l’appel', async () => {
    vi.useFakeTimers();
    let signal: AbortSignal | undefined;
    appelApi.mockImplementation((...a: unknown[]) => {
      signal = (a[2] as { signal: AbortSignal }).signal;
      return new Promise(() => undefined);
    });
    const fin = signalerAnomalieSession(500);
    await vi.advanceTimersByTimeAsync(500);
    await expect(fin).resolves.toBeUndefined();
    expect(signal?.aborted).toBe(true);
  });
});
