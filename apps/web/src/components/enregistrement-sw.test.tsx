/**
 * Mise à jour du service worker : activation immédiate d'une version déjà en attente à l'ouverture de la page,
 * choix laissé à l'utilisateur quand elle arrive en cours d'utilisation.
 */
import { render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Ecouteur = (evenement: { wasWaitingBeforeRegister?: boolean }) => void;
const ecouteurs = new Map<string, Ecouteur[]>();
const messageSkipWaiting = vi.fn();
const register = vi.fn(() => Promise.resolve());
const toast = vi.fn();

vi.mock('workbox-window', () => ({
  Workbox: class {
    addEventListener(type: string, ecouteur: Ecouteur) {
      ecouteurs.set(type, [...(ecouteurs.get(type) ?? []), ecouteur]);
    }
    messageSkipWaiting = messageSkipWaiting;
    register = register;
  },
}));
vi.mock('sonner', () => ({ toast: (...args: unknown[]) => toast(...args) }));

import { EnregistrementServiceWorker } from './enregistrement-sw';

const emettre = (type: string, evenement: { wasWaitingBeforeRegister?: boolean } = {}) =>
  (ecouteurs.get(type) ?? []).forEach((e) => e(evenement));

describe('EnregistrementServiceWorker', () => {
  beforeEach(() => {
    ecouteurs.clear();
    messageSkipWaiting.mockClear();
    register.mockClear();
    toast.mockClear();
    sessionStorage.clear();
    vi.stubEnv('NODE_ENV', 'production');
    Object.defineProperty(navigator, 'serviceWorker', { value: {}, configurable: true });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    Reflect.deleteProperty(navigator, 'serviceWorker');
  });

  it("active tout de suite une version déjà en attente à l'ouverture", () => {
    render(<EnregistrementServiceWorker />);
    expect(register).toHaveBeenCalledTimes(1);
    emettre('waiting', { wasWaitingBeforeRegister: true });
    expect(messageSkipWaiting).toHaveBeenCalledTimes(1);
    expect(toast).not.toHaveBeenCalled();
  });

  it("laisse le choix quand la version arrive en cours d'utilisation", () => {
    render(<EnregistrementServiceWorker />);
    emettre('waiting', {});
    expect(messageSkipWaiting).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledTimes(1);
    const options = toast.mock.calls[0]?.[1] as { action: { onClick: () => void } };
    options.action.onClick();
    expect(messageSkipWaiting).toHaveBeenCalledTimes(1);
  });

  it("ne relance pas l'activation automatique en boucle dans le même onglet", () => {
    render(<EnregistrementServiceWorker />);
    emettre('waiting', { wasWaitingBeforeRegister: true });
    emettre('waiting', { wasWaitingBeforeRegister: true });
    expect(messageSkipWaiting).toHaveBeenCalledTimes(1);
    expect(toast).toHaveBeenCalledTimes(1);
  });

  it('ne fait rien hors production', () => {
    vi.stubEnv('NODE_ENV', 'test');
    render(<EnregistrementServiceWorker />);
    expect(register).not.toHaveBeenCalled();
  });
});
