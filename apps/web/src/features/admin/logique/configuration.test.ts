import { DEFAUT_CONFIG_PORTAIL, DEFAUT_CONFIG_SECURITE } from '@diane/shared';
import { describe, expect, it } from 'vitest';

import {
  analyserListeEntiers,
  analyserQuota,
  ariEffective,
  basculeSensible,
  changementsSensiblesSecurite,
  corpsPortailBascule,
  corpsConfigAri,
  corpsPortailComplet,
  disponibiliteFournisseurs,
  etatAcceptationAri,
  moduleBasculable,
  organismeEffectif,
  paragraphes,
  portailEffectif,
  securiteEffective,
  verifierVersionConsentement,
  versionSuivante,
} from './configuration';

describe('lecture tolérante des configurations', () => {
  it('applique les valeurs par défaut du contrat', () => {
    expect(portailEffectif(null)).toEqual(DEFAUT_CONFIG_PORTAIL);
    expect(securiteEffective(undefined)).toEqual(DEFAUT_CONFIG_SECURITE);
    expect(ariEffective({}).actif).toBe(false);
    expect(organismeEffectif({ nom: 'Maison Diane', id: 'organisme' }).nom).toBe('Maison Diane');
  });

  it('fusionne un document partiel module par module', () => {
    const p = portailEffectif({
      modules: { autoInscription: { actif: true }, messagerie: { actif: false } },
    });
    expect(p.modules.autoInscription).toEqual({ actif: true, domaines: [], quotaMensuel: null });
    expect(p.modules.messagerie.actif).toBe(false);
    expect(p.modules.priseRdv.actif).toBe(true);
  });

  it('ignore un document invalide', () => {
    expect(securiteEffective({ verrouillageInactiviteMin: -3 })).toEqual(DEFAUT_CONFIG_SECURITE);
  });
});

describe('portail', () => {
  const actuelle = portailEffectif(null);

  it('superadmin : configuration complète', () => {
    const c = corpsPortailComplet(
      actuelle,
      { autoInscription: true },
      { domaines: ['logement'], quotaMensuel: 20 },
    );
    expect(c.modules.autoInscription).toEqual({ actif: true, domaines: ['logement'], quotaMensuel: 20 });
    expect(c.modules.priseRdv).toEqual({ actif: true });
    expect(actuelle.modules.autoInscription.actif).toBe(false);
  });

  it('admin délégué : seulement les drapeaux actif', () => {
    expect(corpsPortailBascule({ messagerie: false })).toEqual({ modules: { messagerie: { actif: false } } });
  });

  it('auto-inscription : bascule réservée au super administrateur (N-13)', () => {
    expect(moduleBasculable('autoInscription', true)).toBe(true);
    expect(moduleBasculable('autoInscription', false)).toBe(false);
    expect(moduleBasculable('messagerie', false)).toBe(true);
  });

  it('confirme l’ouverture de l’auto-inscription', () => {
    expect(basculeSensible('autoInscription', true)).toBe(true);
    expect(basculeSensible('autoInscription', false)).toBe(false);
    expect(basculeSensible('messagerie', true)).toBe(false);
  });

  it('analyse le quota mensuel', () => {
    expect(analyserQuota('')).toEqual({ valeur: null, erreur: null });
    expect(analyserQuota(' 40 ')).toEqual({ valeur: 40, erreur: null });
    expect(analyserQuota('-1').erreur).not.toBeNull();
    expect(analyserQuota('200000').erreur).not.toBeNull();
  });
});

describe('sécurité', () => {
  const bornes = { min: 1, max: 336, maxElements: 5, unite: 'heures' };

  it('analyse une liste d’entiers', () => {
    expect(analyserListeEntiers('24, 48', bornes)).toEqual({ valeurs: [48, 24], erreur: null });
    expect(analyserListeEntiers('48;48 2', bornes)).toEqual({ valeurs: [48, 2], erreur: null });
    expect(analyserListeEntiers('', bornes)).toEqual({ valeurs: [], erreur: null });
    expect(analyserListeEntiers('48, x', bornes).erreur).toMatch(/entiers/);
    expect(analyserListeEntiers('0', bornes).erreur).toMatch(/entre 1 et 336/);
    expect(analyserListeEntiers('1,2,3,4,5,6', bornes).erreur).toMatch(/Au plus 5/);
  });

  it('repère les changements sensibles', () => {
    const avant = securiteEffective(null);
    expect(changementsSensiblesSecurite(avant, { ...avant, mfaObligatoire: false }).desactivationMfa).toBe(
      true,
    );
    expect(
      changementsSensiblesSecurite(avant, { ...avant, conservationAnnees: 2 }).reductionConservation,
    ).toBe(true);
    expect(changementsSensiblesSecurite({ ...avant, partageEquipeBase: false }, avant).ouverturePartage).toBe(
      true,
    );
    expect(changementsSensiblesSecurite(avant, avant)).toEqual({
      desactivationMfa: false,
      ouverturePartage: false,
      reductionConservation: false,
    });
  });
});

describe('organisme', () => {
  const enregistre = { mentionsConsentement: 'Texte A', versionConsentement: '1.0' };

  it('impose une nouvelle version quand le texte change', () => {
    expect(
      verifierVersionConsentement(enregistre, {
        mentionsConsentement: 'Texte B',
        versionConsentement: '1.0',
      }),
    ).toMatch(/nouveau numéro de version/);
    expect(
      verifierVersionConsentement(enregistre, {
        mentionsConsentement: 'Texte B',
        versionConsentement: '1.1',
      }),
    ).toBeNull();
    expect(
      verifierVersionConsentement(enregistre, {
        mentionsConsentement: ' Texte A ',
        versionConsentement: '1.0',
      }),
    ).toBeNull();
    expect(
      verifierVersionConsentement(enregistre, {
        mentionsConsentement: 'Texte A',
        versionConsentement: '2.0',
      }),
    ).toBeNull();
  });

  it('suggère la version suivante', () => {
    expect(versionSuivante('1.0')).toBe('1.1');
    expect(versionSuivante('2')).toBe('3');
    expect(versionSuivante('2026-a')).toBe('2026-a-2');
    expect(versionSuivante('')).toBe('1.0');
  });

  it('découpe le texte en paragraphes', () => {
    expect(paragraphes('Titre\n\n1. Un\nsuite\n\n\n2. Deux')).toEqual(['Titre', '1. Un\nsuite', '2. Deux']);
  });
});

describe('ari', () => {
  it('déduit la disponibilité des fournisseurs', () => {
    expect(disponibiliteFournisseurs(['workers-ai', 'aucun'])).toEqual({
      'workers-ai': 'disponible',
      gemini: 'indisponible',
      anthropic: 'indisponible',
      aucun: 'disponible',
    });
    expect(disponibiliteFournisseurs(undefined)).toEqual({
      'workers-ai': 'inconnue',
      gemini: 'inconnue',
      anthropic: 'inconnue',
      aucun: 'disponible',
    });
  });

  it('acceptation du fournisseur externe liée au fournisseur (N-14)', () => {
    const le = { seconds: 1, nanoseconds: 0 };
    const acc = { fournisseur: 'gemini' as const, le, par: 'u1' };
    expect(etatAcceptationAri(undefined, 'workers-ai')).toBe('sans_objet');
    expect(etatAcceptationAri(acc, 'aucun')).toBe('sans_objet');
    expect(etatAcceptationAri(undefined, 'gemini')).toBe('a_accepter');
    expect(etatAcceptationAri(acc, 'gemini')).toBe('acceptee');
    // Acceptation donnée pour un autre fournisseur : caduque.
    expect(etatAcceptationAri(acc, 'anthropic')).toBe('a_accepter');
  });

  it('corps de la requête : jamais d’acceptation fournie, demande explicite seulement', () => {
    const base = ariEffective({
      fournisseur: 'gemini',
      acceptationExterne: { fournisseur: 'gemini', le: { seconds: 1, nanoseconds: 0 }, par: 'u1' },
    });
    expect(base.acceptationExterne?.par).toBe('u1');
    const corps = corpsConfigAri({ ...base, modele: '' }, true);
    expect(corps).not.toHaveProperty('acceptationExterne');
    expect(corps).not.toHaveProperty('fournisseurExterneAccepte');
    expect(corps.accepterFournisseurExterne).toBe(true);
    expect(corps.modele).toBeUndefined();
    expect(corpsConfigAri(base, false).accepterFournisseurExterne).toBe(false);
  });
});
