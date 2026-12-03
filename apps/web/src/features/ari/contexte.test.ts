/**
 * Contexte de dossier pour Ari : pseudonymisation, exclusion des notes confidentielles et des coordonnées,
 * dé-pseudonymisation locale. Données fictives.
 */
import type { Dossier } from '@diane/shared';
import { describe, expect, it } from 'vitest';

import { construireContexteDossier, type DonneesContexteDossier } from './contexte';

const dossier: DonneesContexteDossier['dossier'] = {
  statut: 'actif',
  identite: {
    nom: 'Fictif',
    prenom: 'Camille',
    nomUsage: 'Tremblay',
    dateNaissance: '1990-06-15',
    langues: ['fr', 'es'],
    interpretariat: false,
  } as Dossier['identite'],
  domaines: ['logement'],
  urgenceGlobale: 'eleve',
  urgences: { logement: 'eleve' },
  coordonnees: {
    telephones: [{ numero: '514-555-0199', type: 'mobile', principal: true }],
    courriel: 'camille.fictif@exemple.test',
    adresse: { ligne1: '1234 rue des Érables', ville: 'Montréal', province: 'QC', codePostal: 'H2X 1Y4' },
    sansDomicileFixe: false,
  } as Dossier['coordonnees'],
  consentement: { statut: 'valide', partageEquipe: true, partagePartenaires: true },
};

const donnees: DonneesContexteDossier = {
  dossier,
  foyer: [{ prenom: 'Léo', nom: 'Fictif', dateNaissance: '2019-02-01', lien: 'enfant', aCharge: true }],
  contacts: [{ prenom: 'Martine', nom: 'Exemple' }],
  personnel: [{ prenom: 'Alex', nom: 'Intervenant' }],
  notes: [
    {
      date: new Date('2026-11-20T15:00:00Z'),
      modalite: 'entretien',
      thematiques: ['logement'],
      contenu:
        'Camille a vu Martine Exemple. Joindre au 438-555-0123 ou camille.fictif@exemple.test. Alex rappellera.',
      confidentialite: 'equipe',
    },
    {
      date: new Date('2026-11-21T15:00:00Z'),
      modalite: 'entretien',
      thematiques: [],
      contenu: 'CONTENU-CONFIDENTIEL-TEMOIN',
      confidentialite: 'confidentielle',
    },
  ],
  objectifs: [
    {
      id: 'o1',
      titre: 'Trouver un logement stable',
      domaine: 'logement',
      horizon: 'moyen',
      statut: 'actif',
      ordre: 1,
    },
  ],
  etapes: [
    {
      objectifId: 'o1',
      titre: 'Déposer une demande HLM',
      statut: 'en_cours',
      echeance: '2027-01-15',
      responsableType: 'beneficiaire',
      ordre: 1,
    },
  ],
};

const maintenant = new Date('2026-12-03T12:00:00Z');

describe('construireContexteDossier', () => {
  const { contexte, pseudonymiseur, tronque } = construireContexteDossier(donnees, { maintenant });

  it('remplace tous les noms par des jetons (personne accompagnée = [Personne A])', () => {
    for (const nom of ['Camille', 'Fictif', 'Tremblay', 'Léo', 'Martine', 'Exemple', 'Alex']) {
      expect(contexte).not.toContain(nom);
    }
    expect(contexte).toContain('Personne accompagnée : [Personne A], 36 ans');
    expect(contexte).toContain('[Personne B] — Enfant'.slice(0, 14));
    expect(contexte).toContain('[Intervenant·e A] rappellera');
    // Courriel masqué en entier (le filtre passe avant les noms).
    expect(contexte).toContain(
      '[Personne A] a vu [Personne C]. Joindre au [téléphone retiré] ou [courriel retiré].',
    );
  });

  it('n’envoie ni coordonnées ni date de naissance', () => {
    for (const fuite of [
      '514-555-0199',
      '438-555-0123',
      'camille.fictif@exemple.test',
      '1234 rue',
      'H2X 1Y4',
      '1990-06-15',
      '2019-02-01',
    ]) {
      expect(contexte).not.toContain(fuite);
    }
  });

  it('n’inclut jamais les notes confidentielles', () => {
    expect(contexte).not.toContain('CONTENU-CONFIDENTIEL-TEMOIN');
    expect(contexte).toContain('Notes d’équipe');
  });

  it('inclut le plan et les dates utiles', () => {
    expect(contexte).toContain('Trouver un logement stable');
    expect(contexte).toContain('échéance 2027-01-15');
    expect(contexte).toContain('2026-11-20');
    expect(tronque).toBe(false);
  });

  it('dé-pseudonymise localement la réponse', () => {
    expect(
      pseudonymiseur.depseudonymiser('[Personne A] et [Personne B] ; [Intervenant·e A] assure le suivi.'),
    ).toBe('Camille Fictif et Léo Fictif ; Alex Intervenant assure le suivi.');
    // La table n'est jamais incluse dans le contexte envoyé.
    expect(contexte).not.toContain('Camille Fictif');
  });

  it('tronque au-delà de la limite', () => {
    const r = construireContexteDossier(donnees, { maintenant, maxCaracteres: 200 });
    expect(r.tronque).toBe(true);
    expect(r.contexte.length).toBeLessThanOrEqual(200);
  });
});
