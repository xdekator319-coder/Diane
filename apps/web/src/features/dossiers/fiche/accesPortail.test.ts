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
  confirmerAdressePortail,
  corpsConfirmationAdresse,
  courrielAccesPortail,
  erreursConfirmationAdresse,
  etatAdressePortail,
  messageErreurAccesPortail,
  messageErreurConfirmationAdresse,
  messageErreurRetraitAcces,
  retirerAccesPortail,
  statutPermetAccesPortail,
  texteAdresseConfirmee,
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
      bilanRetraitAccesPortail({
        ok: true,
        retire: false,
        rendezVousAnnules: 0,
        piecesMasquees: 0,
        consentementNeutralise: false,
      }),
    ).toMatch(/rien n’a été modifié/);
    expect(messageErreurRetraitAcces(new ErreurApi('acces_refuse', 'Refusé.'))).toBe('Refusé.');
    expect(messageErreurRetraitAcces(new Error('x'))).toMatch(/n’a pas pu être retiré/);
  });
});

describe('retrait : compte rendu (T-03)', () => {
  const r = { ok: true as const, retire: true, rendezVousAnnules: 0, piecesMasquees: 0 };

  it('mentionne le consentement neutralisé et les pièces marquées', () => {
    const t = bilanRetraitAccesPortail({ ...r, piecesMasquees: 2, consentementNeutralise: true });
    expect(t).toMatch(/2 pièce\(s\) .* « provenance non vérifiée »/);
    expect(t).toMatch(/consentement saisi en ligne a été remis à « absent »/);
    expect(t).toMatch(/recueillez-le auprès de la personne/);
  });

  it('rien de neutralisé : pas de mention', () => {
    const t = bilanRetraitAccesPortail({ ...r, consentementNeutralise: false });
    expect(t).not.toMatch(/consentement|provenance/);
  });
});

describe('adresse d’un dossier venu du portail (T-01)', () => {
  const confirmation = {
    courriel: 'Alex@Exemple.test',
    confirmeLe: new Date(2026, 11, 4),
    moyen: 'en_personne' as const,
  };

  it('autres canaux : rien n’est exigé', () => {
    expect(etatAdressePortail('accueil', 'alex@exemple.test', null)).toEqual({ etat: 'non_requise' });
    expect(etatAdressePortail('intervenant', 'alex@exemple.test', undefined)).toEqual({
      etat: 'non_requise',
    });
  });

  it('portail : à confirmer sans confirmation, confirmée pour la même adresse (sans casse)', () => {
    expect(etatAdressePortail('portail', 'alex@exemple.test', null)).toEqual({
      etat: 'a_confirmer',
      autreAdresse: false,
    });
    expect(etatAdressePortail('portail', 'alex@exemple.test', confirmation)).toEqual({
      etat: 'confirmee',
      confirmation: { confirmeLe: confirmation.confirmeLe, moyen: 'en_personne' },
    });
  });

  it('courriel de la fiche changé depuis : de nouveau à confirmer', () => {
    expect(etatAdressePortail('portail', 'autre@exemple.test', confirmation)).toEqual({
      etat: 'a_confirmer',
      autreAdresse: true,
    });
  });

  it('texte discret de l’adresse confirmée', () => {
    expect(texteAdresseConfirmee(confirmation)).toBe(
      'Adresse confirmée avec la personne le 4 décembre 2026 (en personne).',
    );
    expect(texteAdresseConfirmee({ confirmeLe: null, moyen: 'telephone_connu' })).toBe(
      'Adresse confirmée avec la personne (par téléphone, à un numéro connu par une autre voie).',
    );
  });

  it('saisie : moyen, précision pour « Autre moyen », case cochée', () => {
    expect(erreursConfirmationAdresse({ moyen: null, precision: '', confirme: false })).toEqual({
      moyen: expect.any(String),
      confirme: expect.any(String),
    });
    expect(erreursConfirmationAdresse({ moyen: 'autre', precision: '  ', confirme: true })).toEqual({
      precision: 'Précisez le moyen de confirmation.',
    });
    expect(
      erreursConfirmationAdresse({ moyen: 'autre', precision: 'x'.repeat(301), confirme: true }),
    ).toHaveProperty('precision');
    expect(erreursConfirmationAdresse({ moyen: 'en_personne', precision: '', confirme: true })).toEqual({});
  });

  it('corps de la requête : précision seulement si renseignée', () => {
    expect(corpsConfirmationAdresse('d1', 'a@exemple.test', 'en_personne', '  ')).toEqual({
      dossierId: 'd1',
      courriel: 'a@exemple.test',
      moyen: 'en_personne',
    });
    expect(corpsConfirmationAdresse('d1', 'a@exemple.test', 'autre', ' Visio ')).toEqual({
      dossierId: 'd1',
      courriel: 'a@exemple.test',
      moyen: 'autre',
      precision: 'Visio',
    });
  });

  it('appel de la route de confirmation', async () => {
    appel.mockResolvedValueOnce({ ok: true });
    await confirmerAdressePortail(corpsConfirmationAdresse('d1', 'a@exemple.test', 'en_personne', ''));
    expect(appel).toHaveBeenLastCalledWith(
      'POST',
      '/portail/acces/adresse',
      expect.objectContaining({
        corps: { dossierId: 'd1', courriel: 'a@exemple.test', moyen: 'en_personne' },
      }),
    );
  });

  it('messages d’erreur : 422, 409 du serveur ou repli, hors connexion', () => {
    expect(messageErreurConfirmationAdresse(new ErreurApi('donnees_incoherentes'))).toMatch(
      /modifiée entre-temps : rien n’a été confirmé/,
    );
    const conflit = new ErreurApi('conflit', 'Le dossier est clos.', 409);
    expect(messageErreurConfirmationAdresse(conflit)).toBe('Le dossier est clos.');
    expect(messageErreurConfirmationAdresse(new ErreurApi('conflit'))).toMatch(/actif ou en attente/);
    expect(messageErreurConfirmationAdresse(new ErreurApi('hors_ligne'))).toMatch(/hors-ligne/);
    expect(messageErreurConfirmationAdresse(new Error('x'))).toMatch(/n’a pas pu être confirmée/);
  });

  it('409 de la création sans adresse confirmée : message du serveur relayé', () => {
    const e = new ErreurApi(
      'conflit',
      'L’adresse de ce dossier venu du portail doit d’abord être confirmée avec la personne.',
      409,
    );
    expect(messageErreurAccesPortail(e)).toBe(e.message);
  });
});
