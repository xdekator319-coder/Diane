import { describe, expect, it } from 'vitest';

import {
  cheminProfil,
  cheminRetourSur,
  courrielCompteDiscordant,
  decisionGarde,
  decisionRacine,
  destinationApresConnexion,
  doitVerrouiller,
  groupeDeChemin,
  lienConnexion,
  MOTIFS_CONNEXION,
  modeActivation2fa,
  normaliserChemin,
  planVerrouillage,
  sessionBeneficiaireRefusee,
  statutProfilRefuse,
} from './redirections';

describe('chemins', () => {
  it('normalise avec barre finale et sans requête', () => {
    expect(normaliserChemin('/dossiers')).toBe('/dossiers/');
    expect(normaliserChemin('/dossiers/fiche/?id=1')).toBe('/dossiers/fiche/');
    expect(normaliserChemin('')).toBe('/');
  });

  it('classe les chemins par groupe', () => {
    expect(groupeDeChemin('/')).toBe('public');
    expect(groupeDeChemin('/inscription/')).toBe('public');
    expect(groupeDeChemin('/connexion/second-facteur/')).toBe('connexion');
    expect(groupeDeChemin('/mot-de-passe-oublie')).toBe('connexion');
    expect(groupeDeChemin('/securite/activer-2fa/')).toBe('activation2fa');
    expect(groupeDeChemin('/portail/plan/')).toBe('portail');
    expect(groupeDeChemin('/admin/audit/')).toBe('personnel');
  });
});

describe('cheminRetourSur (redirections ouvertes)', () => {
  it('accepte un chemin interne avec sa requête', () => {
    expect(cheminRetourSur('/dossiers/fiche/?id=abc&onglet=notes')).toBe(
      '/dossiers/fiche/?id=abc&onglet=notes',
    );
    expect(cheminRetourSur(encodeURIComponent('/agenda/'))).toBe('/agenda/');
  });

  it.each([
    ['https://exemple.com/'],
    ['//exemple.com'],
    ['/\\exemple.com'],
    ['javascript:alert(1)'],
    ['/connexion/'],
    ['%E0%A4%A'],
    [''],
    [null],
  ])('refuse %s', (v) => {
    expect(cheminRetourSur(v)).toBeNull();
  });
});

describe('destinationApresConnexion', () => {
  it('redirige selon le rôle par défaut', () => {
    expect(destinationApresConnexion('intervenant')).toBe('/tableau-de-bord/');
    expect(destinationApresConnexion('admin')).toBe('/tableau-de-bord/');
    expect(destinationApresConnexion('benevole')).toBe('/missions/');
    expect(destinationApresConnexion('beneficiaire')).toBe('/portail/');
  });

  it('respecte un retour cohérent avec le rôle uniquement', () => {
    expect(destinationApresConnexion('intervenant', '/dossiers/fiche/?id=1')).toBe('/dossiers/fiche/?id=1');
    expect(destinationApresConnexion('beneficiaire', '/dossiers/')).toBe('/portail/');
    expect(destinationApresConnexion('beneficiaire', '/portail/messages/')).toBe('/portail/messages/');
    expect(destinationApresConnexion('accueil', '/portail/')).toBe('/tableau-de-bord/');
    expect(destinationApresConnexion('intervenant', 'https://pirate.example/')).toBe('/tableau-de-bord/');
    expect(destinationApresConnexion('beneficiaire', '/securite/activer-2fa/')).toBe(
      '/securite/activer-2fa/',
    );
    expect(destinationApresConnexion('benevole', '/securite/activer-2fa/?x=1')).toBe(
      '/securite/activer-2fa/',
    );
  });

  it('construit le lien de connexion avec retour et motif', () => {
    expect(lienConnexion('/agenda/')).toBe('/connexion/?retour=%2Fagenda%2F');
    expect(lienConnexion('/', 'inactivite')).toBe('/connexion/?motif=inactivite');
    expect(lienConnexion()).toBe('/connexion/');
  });
});

describe('decisionGarde', () => {
  const base = { chemin: '/dossiers/fiche/?id=1' };

  it('attend pendant le chargement et la synchronisation des droits', () => {
    expect(decisionGarde({ ...base, statut: 'chargement', role: null, groupe: 'personnel' })).toEqual({
      type: 'attendre',
      motif: 'chargement',
    });
    expect(
      decisionGarde({ ...base, statut: 'synchronisation_droits', role: 'intervenant', groupe: 'personnel' })
        .type,
    ).toBe('attendre');
  });

  it('renvoie à la connexion en conservant la page demandée', () => {
    expect(decisionGarde({ ...base, statut: 'deconnecte', role: null, groupe: 'personnel' })).toEqual({
      type: 'rediriger',
      vers: '/connexion/?retour=%2Fdossiers%2Ffiche%2F%3Fid%3D1',
    });
  });

  it('impose le second facteur et son activation', () => {
    expect(
      decisionGarde({ ...base, statut: 'second_facteur_requis', role: null, groupe: 'personnel' }),
    ).toEqual({
      type: 'rediriger',
      vers: '/connexion/second-facteur/',
    });
    expect(
      decisionGarde({ ...base, statut: 'inscription_2fa_requise', role: null, groupe: 'portail' }),
    ).toEqual({
      type: 'rediriger',
      vers: '/securite/activer-2fa/',
    });
    expect(
      decisionGarde({ ...base, statut: 'inscription_2fa_requise', role: null, groupe: 'activation2fa' }).type,
    ).toBe('autoriser');
  });

  it('ouvre la page 2FA en libre-service à toute personne connectée', () => {
    expect(decisionGarde({ ...base, statut: 'pret', role: 'intervenant', groupe: 'activation2fa' })).toEqual({
      type: 'autoriser',
    });
    expect(decisionGarde({ ...base, statut: 'pret', role: 'beneficiaire', groupe: 'activation2fa' })).toEqual(
      {
        type: 'autoriser',
      },
    );
    expect(decisionGarde({ ...base, statut: 'pret', role: null, groupe: 'activation2fa' })).toEqual({
      type: 'attendre',
      motif: 'chargement',
    });
    expect(decisionGarde({ ...base, statut: 'deconnecte', role: null, groupe: 'activation2fa' })).toEqual({
      type: 'rediriger',
      vers: '/connexion/?retour=%2Fsecurite%2Factiver-2fa%2F',
    });
    expect(
      decisionGarde({ ...base, statut: 'second_facteur_requis', role: null, groupe: 'activation2fa' }),
    ).toEqual({
      type: 'rediriger',
      vers: '/connexion/second-facteur/',
    });
    expect(
      decisionGarde({ ...base, statut: 'compte_inactif', role: 'beneficiaire', groupe: 'activation2fa' }),
    ).toEqual({
      type: 'bloquer',
      motif: 'compte_inactif',
    });
  });

  it('distingue inscription obligatoire, activation facultative et remplacement', () => {
    expect(modeActivation2fa('inscription_2fa_requise', false)).toBe('inscription_obligatoire');
    expect(modeActivation2fa('pret', false)).toBe('activation');
    expect(modeActivation2fa('pret', true)).toBe('remplacement');
    expect(modeActivation2fa('chargement', false)).toBeNull();
    expect(modeActivation2fa('deconnecte', true)).toBeNull();
    expect(cheminProfil('beneficiaire')).toBe('/portail/profil/');
    expect(cheminProfil('intervenant')).toBe('/profil/');
  });

  it('bloque les comptes inactifs ou sans profil', () => {
    expect(
      decisionGarde({ ...base, statut: 'compte_inactif', role: 'intervenant', groupe: 'personnel' }),
    ).toEqual({
      type: 'bloquer',
      motif: 'compte_inactif',
    });
  });

  it('cloisonne personnel et portail', () => {
    expect(decisionGarde({ ...base, statut: 'pret', role: 'intervenant', groupe: 'personnel' }).type).toBe(
      'autoriser',
    );
    expect(decisionGarde({ ...base, statut: 'pret', role: 'beneficiaire', groupe: 'personnel' })).toEqual({
      type: 'rediriger',
      vers: '/portail/',
    });
    expect(decisionGarde({ ...base, statut: 'pret', role: 'benevole', groupe: 'portail' })).toEqual({
      type: 'rediriger',
      vers: '/missions/',
    });
  });

  it('quitte les pages de connexion une fois la session prête (retour sûr uniquement)', () => {
    expect(
      decisionGarde({
        statut: 'pret',
        role: 'intervenant',
        groupe: 'connexion',
        chemin: '/connexion/?retour=%2Fagenda%2F',
      }),
    ).toEqual({ type: 'rediriger', vers: '/agenda/' });
    expect(
      decisionGarde({
        statut: 'pret',
        role: 'intervenant',
        groupe: 'connexion',
        chemin: '/connexion/?retour=//pirate.example',
      }),
    ).toEqual({ type: 'rediriger', vers: '/tableau-de-bord/' });
    expect(
      decisionGarde({ statut: 'deconnecte', role: null, groupe: 'connexion', chemin: '/connexion/' }).type,
    ).toBe('autoriser');
  });

  it('laisse toujours passer les pages publiques', () => {
    expect(
      decisionGarde({ statut: 'deconnecte', role: null, groupe: 'public', chemin: '/inscription/' }).type,
    ).toBe('autoriser');
  });
});

describe('decisionRacine', () => {
  it('oriente selon la session', () => {
    expect(decisionRacine('deconnecte', null)).toEqual({ type: 'rediriger', vers: '/connexion/' });
    expect(decisionRacine('pret', 'benevole')).toEqual({ type: 'rediriger', vers: '/missions/' });
    expect(decisionRacine('chargement', null)).toEqual({ type: 'attendre', motif: 'chargement' });
    expect(decisionRacine('profil_absent', null)).toEqual({ type: 'bloquer', motif: 'profil_absent' });
  });
});

describe('doitVerrouiller', () => {
  const t0 = 1_000_000;
  it('verrouille après le délai, en ligne comme hors ligne (S-14)', () => {
    const entree = { derniereActivite: t0, maintenant: t0 + 30 * 60_000, delaiMinutes: 30 };
    expect(doitVerrouiller(entree)).toBe(true);
    expect(doitVerrouiller({ ...entree, maintenant: t0 + 29 * 60_000 })).toBe(false);
    expect(doitVerrouiller({ ...entree, delaiMinutes: 0 })).toBe(false);
  });
});

describe('planVerrouillage', () => {
  it('purge le cache et la file quand rien n’attend', () => {
    expect(planVerrouillage({ ecrituresEnAttente: false, fileNonVide: false })).toEqual({
      purgerCache: true,
      purgerFile: true,
    });
  });
  it('conserve le cache tant que des écritures attendent la synchronisation', () => {
    expect(planVerrouillage({ ecrituresEnAttente: true, fileNonVide: false }).purgerCache).toBe(false);
  });
  it('conserve la file chiffrée tant qu’elle contient des fichiers', () => {
    expect(planVerrouillage({ ecrituresEnAttente: false, fileNonVide: true })).toEqual({
      purgerCache: true,
      purgerFile: false,
    });
  });
});

describe('adresse du compte discordante (R-02)', () => {
  it('bénéficiaire seulement, comparaison sans casse ni espaces, adresse absente : discordant', () => {
    expect(courrielCompteDiscordant('beneficiaire', 'Alex@Exemple.test ', 'alex@exemple.test')).toBe(false);
    expect(courrielCompteDiscordant('beneficiaire', 'tiers@exemple.test', 'alex@exemple.test')).toBe(true);
    expect(courrielCompteDiscordant('beneficiaire', null, 'alex@exemple.test')).toBe(true);
    expect(courrielCompteDiscordant('beneficiaire', 'alex@exemple.test', undefined)).toBe(true);
    expect(courrielCompteDiscordant('intervenant', 'autre@exemple.test', 'alex@exemple.test')).toBe(false);
  });

  it('aucune page protégée ni redirection : attente de la déconnexion, connexion affichée', () => {
    for (const groupe of ['portail', 'personnel', 'activation2fa'] as const) {
      expect(
        decisionGarde({ statut: 'adresse_discordante', role: 'beneficiaire', groupe, chemin: '/portail/' }),
      ).toEqual({ type: 'attendre', motif: 'chargement' });
    }
    expect(
      decisionGarde({
        statut: 'adresse_discordante',
        role: 'beneficiaire',
        groupe: 'connexion',
        chemin: '/connexion/',
      }),
    ).toEqual({ type: 'autoriser' });
    expect(decisionRacine('adresse_discordante', 'beneficiaire')).toEqual({
      type: 'attendre',
      motif: 'chargement',
    });
    expect(lienConnexion(undefined, 'adresse-modifiee')).toBe('/connexion/?motif=adresse-modifiee');
    expect(MOTIFS_CONNEXION['adresse-modifiee']).toMatch(
      /adresse de ce compte a changé.*Contactez l’organisme/,
    );
  });
});

describe('session d’un bénéficiaire refusée pour une raison d’adresse (T-02)', () => {
  const base = {
    role: 'beneficiaire' as const,
    courrielCompte: 'alex@exemple.test',
    courrielProfil: 'alex@exemple.test',
    courrielVerifie: true,
    dossierId: 'd1',
  };

  it('compte lié à un dossier : refusé si l’adresse n’est pas vérifiée', () => {
    expect(sessionBeneficiaireRefusee(base)).toBe(false);
    expect(sessionBeneficiaireRefusee({ ...base, courrielVerifie: false })).toBe(true);
  });

  it('sans dossier et non vérifié : parcours de vérification conservé', () => {
    expect(sessionBeneficiaireRefusee({ ...base, dossierId: undefined, courrielVerifie: false })).toBe(false);
    expect(sessionBeneficiaireRefusee({ ...base, dossierId: null, courrielVerifie: false })).toBe(false);
  });

  it('adresse discordante : refusé, vérifiée ou non (R-02)', () => {
    expect(sessionBeneficiaireRefusee({ ...base, courrielCompte: 'tiers@exemple.test' })).toBe(true);
    expect(
      sessionBeneficiaireRefusee({ ...base, courrielCompte: 'tiers@exemple.test', dossierId: undefined }),
    ).toBe(true);
  });

  it('personnel : jamais concerné', () => {
    expect(sessionBeneficiaireRefusee({ ...base, role: 'intervenant', courrielVerifie: false })).toBe(false);
  });

  it('profil illisible (permission-denied) : discordance, sauf jeton du personnel', () => {
    expect(statutProfilRefuse('beneficiaire')).toBe('adresse_discordante');
    expect(statutProfilRefuse(null)).toBe('adresse_discordante');
    expect(statutProfilRefuse('intervenant')).toBe('profil_absent');
    expect(statutProfilRefuse('superadmin')).toBe('profil_absent');
  });
});
