import { describe, expect, it, vi } from 'vitest';

const appel = vi.fn();
vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  appelApi: (...a: unknown[]) => appel(...a),
}));

import { ErreurApi } from '@/lib/api';

import {
  bilanAccesPortail,
  bilanRetraitAccesPortail,
  courrielAccesPortail,
  messageErreurAccesPortail,
  messageErreurRetraitAcces,
  retirerAccesPortail,
  statutPermetAccesPortail,
} from './accesPortail';

describe('accès au portail (N-15, R-03, R-07, R-08)', () => {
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

  it('409 et 503 : message explicite du serveur, sinon repli', () => {
    const personnel = new ErreurApi('conflit', 'Cette adresse appartient à un compte du personnel.', 409);
    expect(messageErreurAccesPortail(personnel)).toBe(personnel.message);
    expect(messageErreurAccesPortail(new ErreurApi('conflit'))).toMatch(/ne peut pas être créé/);
    expect(messageErreurAccesPortail(new ErreurApi('service_indisponible'))).toMatch(
      /aucun compte n’a été ouvert/,
    );
    const suppression = new ErreurApi('service_indisponible', 'Le compte existant n’a pas pu être supprimé.');
    expect(messageErreurAccesPortail(suppression)).toBe(suppression.message);
  });

  it('compte remplacé (R-03) : supprimé et remplacé par un compte neuf, plus de « mot de passe remplacé »', () => {
    const t = bilanAccesPortail(
      { existant: false, compteRemplace: true, courrielEnvoye: true },
      'alex@exemple.test',
    );
    expect(t).toMatch(/supprimé et remplacé par un compte neuf/);
    expect(t).toMatch(/lien pour définir le mot de passe a été envoyé à alex@exemple.test/);
    expect(t).not.toMatch(/mot de passe a été remplacé|sessions/);
  });

  it('dossier déjà lié à ce compte : invitation renvoyée', () => {
    expect(bilanAccesPortail({ existant: true, courrielEnvoye: true }, 'a@exemple.test')).toMatch(
      /invitation a été renvoyée/,
    );
  });

  it('nouveau compte : lien envoyé, ou rien d’envoyé', () => {
    expect(bilanAccesPortail({ existant: false, courrielEnvoye: true }, 'a@exemple.test')).toMatch(
      /lien pour définir le mot de passe a été envoyé à a@exemple.test/,
    );
    expect(bilanAccesPortail({ existant: false, courrielEnvoye: false }, 'a@exemple.test')).toMatch(
      /Aucun lien n’a été envoyé/,
    );
  });

  it('retrait de l’accès (R-08) : appel de la route, bilan et erreurs', async () => {
    appel.mockResolvedValueOnce({ ok: true, retire: true, rendezVousAnnules: 0 });
    const r = await retirerAccesPortail('d1');
    expect(appel).toHaveBeenCalledWith(
      'POST',
      '/portail/acces/retrait',
      expect.objectContaining({ corps: { dossierId: 'd1' } }),
    );
    expect(bilanRetraitAccesPortail(r)).toMatch(
      /compte a été supprimé, la personne ne peut plus se connecter/,
    );
    expect(
      bilanRetraitAccesPortail({ ok: true, retire: false, rendezVousAnnules: 0, piecesMasquees: 0 }),
    ).toMatch(/rien n’a été modifié/);
    expect(messageErreurRetraitAcces(new ErreurApi('acces_refuse', 'Refusé.'))).toBe('Refusé.');
    expect(messageErreurRetraitAcces(new Error('x'))).toMatch(/n’a pas pu être retiré/);
  });
});
