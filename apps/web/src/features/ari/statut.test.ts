/** Pré-contrôle du statut d'Ari : aucune requête quand Ari est coupée ou la session non prête. */
import { DEFAUT_CONFIG_ARI } from '@diane/shared';
import { describe, expect, it } from 'vitest';

import { cleStatutAri } from './statut';

const acteur = { uid: 'u1', role: 'intervenant' };
const actif = { ...DEFAUT_CONFIG_ARI, actif: true };

describe('cleStatutAri', () => {
  it('null sans session prête (déconnecté, 2FA en attente)', () => {
    expect(cleStatutAri(null, actif, true)).toBeNull();
  });

  it('null quand Ari est coupée ou non autorisée (configuration par défaut comprise)', () => {
    expect(cleStatutAri(acteur, DEFAUT_CONFIG_ARI, true)).toBeNull();
    expect(cleStatutAri(acteur, actif, false)).toBeNull();
    expect(cleStatutAri(acteur, { ...actif, fournisseur: 'aucun' }, true)).toBeNull();
  });

  it('clé stable pour un même utilisateur et une même configuration (une seule requête partagée)', () => {
    const a = cleStatutAri(acteur, actif, true);
    expect(a).not.toBeNull();
    expect(cleStatutAri(acteur, { ...actif }, true)).toBe(a);
    expect(cleStatutAri({ uid: 'u2', role: 'intervenant' }, actif, true)).not.toBe(a);
    expect(cleStatutAri(acteur, { ...actif, portailAri: true }, true)).not.toBe(a);
  });
});
