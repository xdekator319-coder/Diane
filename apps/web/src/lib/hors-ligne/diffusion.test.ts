import { describe, expect, it, vi } from 'vitest';

import {
  CANAL_FILE_TELEVERSEMENT,
  creerDiffusionFile,
  type CanalDiffusion,
  type FabriqueCanal,
} from './diffusion';

/** BroadcastChannel simulé : diffuse aux autres instances du même nom (jamais à l'émetteur). */
function fabriqueSimulee() {
  const instances: CanalSimule[] = [];
  const envoyes: unknown[] = [];
  class CanalSimule implements CanalDiffusion {
    onmessage: ((evenement: MessageEvent) => void) | null = null;
    ferme = false;
    constructor(readonly nom: string) {
      instances.push(this);
    }
    postMessage(message: unknown) {
      if (this.ferme) throw new Error('canal fermé');
      envoyes.push(message);
      for (const autre of instances) {
        if (autre !== this && !autre.ferme && autre.nom === this.nom) {
          autre.onmessage?.({ data: structuredClone(message) } as MessageEvent);
        }
      }
    }
    close() {
      this.ferme = true;
    }
  }
  return { Fabrique: CanalSimule as FabriqueCanal, instances, envoyes };
}

describe('creerDiffusionFile', () => {
  it('prévient les autres onglets, pas l’émetteur', () => {
    const { Fabrique, instances } = fabriqueSimulee();
    const ongletA = vi.fn();
    const ongletB = vi.fn();
    const a = creerDiffusionFile(ongletA, Fabrique);
    creerDiffusionFile(ongletB, Fabrique);
    expect(instances.map((i) => (i as unknown as { nom: string }).nom)).toEqual([
      CANAL_FILE_TELEVERSEMENT,
      CANAL_FILE_TELEVERSEMENT,
    ]);
    a.signaler();
    expect(ongletB).toHaveBeenCalledTimes(1);
    expect(ongletA).not.toHaveBeenCalled();
  });

  it('n’envoie qu’un message minimal, sans donnée', () => {
    const { Fabrique, envoyes } = fabriqueSimulee();
    creerDiffusionFile(() => undefined, Fabrique).signaler();
    expect(envoyes).toEqual([{ type: 'file-modifiee' }]);
  });

  it('ignore les messages inconnus', () => {
    const { Fabrique, instances } = fabriqueSimulee();
    const rappel = vi.fn();
    creerDiffusionFile(rappel, Fabrique);
    instances[0]?.onmessage?.({ data: 'file-modifiee' } as MessageEvent);
    instances[0]?.onmessage?.({ data: { type: 'autre' } } as MessageEvent);
    instances[0]?.onmessage?.({ data: null } as MessageEvent);
    expect(rappel).not.toHaveBeenCalled();
  });

  it('ne reçoit ni n’émet plus après fermeture', () => {
    const { Fabrique, envoyes } = fabriqueSimulee();
    const rappelB = vi.fn();
    const a = creerDiffusionFile(() => undefined, Fabrique);
    const b = creerDiffusionFile(rappelB, Fabrique);
    b.fermer();
    a.signaler();
    expect(rappelB).not.toHaveBeenCalled();
    a.fermer();
    expect(a.active).toBe(false);
    expect(() => a.signaler()).not.toThrow();
    expect(envoyes).toHaveLength(1);
  });

  it('se replie silencieusement sans BroadcastChannel', () => {
    const d = creerDiffusionFile(() => undefined, null);
    expect(d.active).toBe(false);
    expect(() => {
      d.signaler();
      d.fermer();
    }).not.toThrow();
  });

  it('se replie silencieusement si le constructeur échoue', () => {
    const Cassee = class {
      constructor() {
        throw new Error('indisponible');
      }
    } as unknown as FabriqueCanal;
    const d = creerDiffusionFile(() => undefined, Cassee);
    expect(d.active).toBe(false);
    expect(() => d.signaler()).not.toThrow();
  });
});
