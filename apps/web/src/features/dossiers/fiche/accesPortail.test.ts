import { describe, expect, it } from 'vitest';

import { ErreurApi } from '@/lib/api';

import {
  bilanAccesPortail,
  courrielAccesPortail,
  messageErreurAccesPortail,
  statutPermetAccesPortail,
} from './accesPortail';

describe('accès au portail (N-15, N-01)', () => {
  it('seuls les dossiers actifs ou en attente', () => {
    expect(statutPermetAccesPortail('actif')).toBe(true);
    expect(statutPermetAccesPortail('en_attente')).toBe(true);
    for (const s of ['pre_dossier', 'clos', 'archive', 'refuse'] as const) {
      expect(statutPermetAccesPortail(s)).toBe(false);
    }
  });

  it('adresse : celle de la fiche, ou rien si elle est absente ou invalide', () => {
    expect(courrielAccesPortail('alex@exemple.test')).toBe('alex@exemple.test');
    expect(courrielAccesPortail(null)).toBeNull();
    expect(courrielAccesPortail('pas une adresse')).toBeNull();
  });

  it('422 : explique que l’adresse ne correspond plus à la fiche', () => {
    expect(messageErreurAccesPortail(new ErreurApi('donnees_incoherentes'))).toMatch(
      /ne correspond plus à celle de la fiche/,
    );
  });

  it('409 : reprend le message du serveur', () => {
    const e = new ErreurApi(
      'conflit',
      'Le portail ne peut être ouvert que pour un dossier actif ou en attente.',
    );
    expect(messageErreurAccesPortail(e)).toBe(e.message);
  });

  it('erreur inconnue : message de repli', () => {
    expect(messageErreurAccesPortail(new Error('x'))).toMatch(/n’a pas pu être créé/);
  });

  it('compte existant : annonce le remplacement du mot de passe et l’envoi du lien', () => {
    const t = bilanAccesPortail({ existant: true, courrielEnvoye: true }, 'alex@exemple.test');
    expect(t).toMatch(/mot de passe a été remplacé/);
    expect(t).toMatch(/sessions ouvertes ont été fermées/);
    expect(t).toMatch(/lien pour définir un nouveau mot de passe a été envoyé/);
  });

  it('nouveau compte : lien envoyé, ou rien d’envoyé', () => {
    expect(bilanAccesPortail({ existant: false, courrielEnvoye: true }, 'a@exemple.test')).toMatch(
      /lien pour définir le mot de passe a été envoyé à a@exemple.test/,
    );
    expect(bilanAccesPortail({ existant: false, courrielEnvoye: false }, 'a@exemple.test')).toMatch(
      /Aucun lien n’a été envoyé/,
    );
  });
});
