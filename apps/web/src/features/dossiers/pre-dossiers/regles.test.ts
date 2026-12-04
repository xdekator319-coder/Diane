import { peut, PLAFOND_PIECES_FUSION, type Acteur } from '@diane/shared';
import { describe, expect, it } from 'vitest';

import { ErreurApi } from '@/lib/api';

import {
  bilanFusion,
  bilanValidationCompte,
  contextePreDossier,
  detailAuditRefus,
  estCibleFusionValide,
  LONGUEUR_MAX_PRECISION,
  messageErreurFusion,
  messageErreurValidationCompte,
} from './regles';

describe('detailAuditRefus', () => {
  it('ne consigne que le numéro, le motif normalisé et la précision', () => {
    expect(detailAuditRefus('D-1', 'hors_mandat', '')).toBe(
      'Refus du pré-dossier D-1. Motif : Demande hors du mandat de l’organisme.',
    );
    expect(detailAuditRefus('D-1', 'autre', '  Déménagement hors territoire ')).toBe(
      'Refus du pré-dossier D-1. Motif : Autre motif. Précision : Déménagement hors territoire.',
    );
  });
  it('tronque la précision', () => {
    const d = detailAuditRefus('D-1', 'autre', 'x'.repeat(LONGUEUR_MAX_PRECISION + 50));
    expect(d).toContain('x'.repeat(LONGUEUR_MAX_PRECISION) + '.');
    expect(d).not.toContain('x'.repeat(LONGUEUR_MAX_PRECISION + 1));
  });
});

describe('estCibleFusionValide', () => {
  it('refuse le pré-dossier lui-même, un pré-dossier, un dossier refusé, clos ou archivé (S-01 c)', () => {
    expect(estCibleFusionValide({ id: 'p', statut: 'actif' }, 'p')).toBe(false);
    expect(estCibleFusionValide({ id: 'x', statut: 'pre_dossier' }, 'p')).toBe(false);
    expect(estCibleFusionValide({ id: 'x', statut: 'refuse' }, 'p')).toBe(false);
    expect(estCibleFusionValide({ id: 'x', statut: 'actif' }, 'p')).toBe(true);
    expect(estCibleFusionValide({ id: 'x', statut: 'clos' }, 'p')).toBe(false);
    expect(estCibleFusionValide({ id: 'x', statut: 'archive' }, 'p')).toBe(false);
  });
});

describe('contextePreDossier', () => {
  it('décrit un pré-dossier sans équipe et vise la validation', () => {
    expect(contextePreDossier(null)).toEqual({
      dossier: { equipeIds: [], beneficiaireUid: null },
      pilotage: 'validation_pre_dossier',
    });
  });

  it('accueil et superadmin peuvent valider ; un intervenant hors équipe ne le peut pas', () => {
    const acteur = (role: Acteur['role']): Acteur => ({ uid: 'u', role, actif: true });
    const ctx = contextePreDossier(null);
    expect(peut(acteur('accueil'), 'dossier.piloter', ctx)).toBe(true);
    expect(peut(acteur('superadmin'), 'dossier.piloter', ctx)).toBe(true);
    expect(peut(acteur('intervenant'), 'dossier.piloter', ctx)).toBe(false);
  });
});

describe('bilanFusion (R-03, R-04)', () => {
  const base = { numero: 'D-7', pieces: 0, rendezVousAnnules: 0, compteSupprime: false };

  it('compte supprimé : contenu non vérifié, pièces masquées, passer par « Créer l’accès au portail »', () => {
    const b = bilanFusion({ ...base, pieces: 2, compteSupprime: true, rendezVousAnnules: 2 });
    expect(b.titre).toBe('Pré-dossier fusionné avec le dossier D-7');
    expect(b.attention).toBe(true);
    expect(b.lignes[0]).toMatch(/^2 pièces déplacées vers le dossier, masquées au portail/);
    const texte = b.lignes.join(' ');
    expect(texte).toMatch(/non vérifié/);
    expect(texte).toMatch(/consentement saisi en ligne et les messages n’ont pas été repris/);
    expect(texte).toMatch(/compte du portail créé avec la pré-demande a été supprimé/);
    expect(texte).toMatch(/2 rendez-vous réservés en ligne .* ont été annulés et leurs créneaux libérés/);
    expect(texte).toMatch(/« Créer l’accès au portail »/);
    expect(texte).not.toMatch(/rattaché|mot de passe a été remplacé/);
  });

  it('sans compte supprimé : rien sur l’accès au portail', () => {
    const b = bilanFusion({ ...base, pieces: 1 });
    expect(b.attention).toBe(false);
    expect(b.lignes.join(' ')).not.toMatch(/Créer l’accès au portail/);
    expect(b.lignes[0]).toMatch(/^1 pièce déplacée/);
  });
});

describe('messageErreurFusion (R-06)', () => {
  it('422 : plafond de pièces, oriente vers le refus', () => {
    const m = messageErreurFusion(new ErreurApi('donnees_incoherentes', 'x', 422));
    expect(m).toMatch(new RegExp(`plus de ${PLAFOND_PIECES_FUSION} pièces`));
    expect(m).toMatch(/Refusez-le/);
  });
  it('autres erreurs : message du serveur, ou repli', () => {
    expect(messageErreurFusion(new ErreurApi('conflit', 'Déjà fusionné.'))).toBe('Déjà fusionné.');
    expect(messageErreurFusion(new Error('x'))).toMatch(/Réessayez/);
  });
});

describe('bilanValidationCompte (R-01, T-01, T-03)', () => {
  const base = {
    numero: 'P-3',
    compteRetire: true,
    rendezVousAnnules: 1,
    piecesMasquees: 2,
    consentementNeutralise: true,
    ficheAvecCourriel: true,
  };

  it('compte supprimé, réservation annulée, pièces marquées, consentement remis à « absent »', () => {
    const b = bilanValidationCompte(base);
    expect(b.titre).toBe('Pré-dossier P-3 validé');
    const texte = b.lignes.join(' ');
    expect(texte).toMatch(/a été supprimé/);
    expect(texte).toMatch(/1 rendez-vous réservé en ligne avec ce compte a été annulé/);
    expect(texte).toMatch(
      /2 pièces déposées avec l’ancien compte ont été masquées au portail et marquées « provenance non vérifiée »/,
    );
    expect(texte).toMatch(/consentement saisi en ligne avec la demande a été remis à « absent »/);
    expect(texte).toMatch(/recueillez-le auprès de la personne/);
    expect(texte).toMatch(/relisez-les avec la personne/);
  });

  it('T-01 : le portail n’est jamais ouvert ; adresse à confirmer, puis « Créer l’accès au portail »', () => {
    const b = bilanValidationCompte(base);
    // Une suite reste toujours à donner : avertissement.
    expect(b.attention).toBe(true);
    const texte = b.lignes.join(' ');
    expect(texte).toMatch(/portail n’a pas été ouvert/);
    expect(texte).toMatch(/saisie en ligne par l’auteur de la demande/);
    expect(texte).toMatch(/confirmez d’abord avec elle l’adresse courriel de la fiche/);
    expect(texte).toMatch(/« Créer l’accès au portail »/);
    expect(texte).not.toMatch(/Accès au portail ouvert|compte neuf a été créé/);
  });

  it('consentement non neutralisé : pas de ligne « absent », rappel à confirmer', () => {
    const b = bilanValidationCompte({ ...base, consentementNeutralise: false, piecesMasquees: 1 });
    const texte = b.lignes.join(' ');
    expect(texte).not.toMatch(/remis à « absent »/);
    expect(texte).toMatch(/Si un consentement a été saisi en ligne, confirmez-le/);
    expect(texte).toMatch(/Une pièce déposée .* marquée « provenance non vérifiée »/);
    expect(b.attention).toBe(true);
  });

  it('fiche sans adresse : à obtenir de la personne elle-même', () => {
    const b = bilanValidationCompte({ ...base, ficheAvecCourriel: false });
    expect(b.attention).toBe(true);
    expect(b.lignes.at(-1)).toMatch(/pas d’adresse courriel valide : obtenez-la de la personne elle-même/);
  });

  it('messages d’étape', () => {
    expect(messageErreurValidationCompte('retrait', new ErreurApi('conflit', 'Occupé.'))).toMatch(
      /n’a pas été validé\. Occupé\. Réessayez/,
    );
    expect(messageErreurValidationCompte('validation', new Error('x'))).toMatch(
      /le retrait ne sera pas refait/,
    );
  });
});
