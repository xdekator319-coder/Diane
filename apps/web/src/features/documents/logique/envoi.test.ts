import { describe, expect, it } from 'vitest';

import { ErreurApi } from '@/lib/api';

import { differerEnvoi } from './envoi';

describe('differerEnvoi (N-11)', () => {
  it.each(['hors_ligne', 'reseau', 'service_indisponible', 'trop_de_requetes', 'introuvable'] as const)(
    '%s : confié à la file',
    (code) => expect(differerEnvoi(new ErreurApi(code))).toBe(true),
  );

  it.each(['conflit', 'quota_depasse', 'acces_refuse', 'fichier_trop_volumineux'] as const)(
    '%s : remonté tout de suite',
    (code) => expect(differerEnvoi(new ErreurApi(code))).toBe(false),
  );

  it('erreur inconnue : remontée', () => {
    expect(differerEnvoi(new Error('x'))).toBe(false);
  });
});
