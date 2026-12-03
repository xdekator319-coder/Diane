import { peut, type Acteur } from '@diane/shared';
import { describe, expect, it } from 'vitest';

import {
  bilanFusion,
  contextePreDossier,
  correctionCourrielFiche,
  detailAuditRefus,
  estCibleFusionValide,
  LONGUEUR_MAX_PRECISION,
  normaliserCourriel,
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

describe('bilanFusion (N-01 à N-04)', () => {
  const base = { numero: 'D-7', pieces: 0, rendezVousAnnules: 0, rendezVousRepris: 0 };

  it('compte rattaché : annonce la réinitialisation et le lien envoyé', () => {
    const b = bilanFusion({ ...base, pieces: 2, compteRattache: true, rendezVousRepris: 1 });
    expect(b.titre).toBe('Pré-dossier fusionné avec le dossier D-7');
    expect(b.accesPortailARefaire).toBe(false);
    expect(b.lignes[0]).toBe('2 pièces déplacées vers le dossier.');
    expect(b.lignes[1]).toMatch(/rattaché au dossier/);
    expect(b.lignes[1]).toMatch(/lien de définition du mot de passe/);
    expect(b.lignes.at(-1)).toMatch(/^1 rendez-vous réservé en ligne a été repris/);
  });

  it('compte non rattaché : messages non repris, pièces masquées, passer par « Créer l’accès au portail »', () => {
    const b = bilanFusion({ ...base, compteRattache: false, rendezVousAnnules: 2 });
    expect(b.accesPortailARefaire).toBe(true);
    const texte = b.lignes.join(' ');
    expect(texte).toMatch(/n’a pas été rattaché/);
    expect(texte).toMatch(/messages écrits depuis la pré-demande n’ont pas été repris/);
    expect(texte).toMatch(/pièces déposées sont masquées au portail/);
    expect(texte).toMatch(/« Créer l’accès au portail »/);
    expect(texte).toMatch(/adresse courriel de la fiche/);
    expect(texte).toMatch(/2 rendez-vous réservés en ligne .* ont été annulés et leurs créneaux libérés/);
  });

  it('sans compte du portail : rien sur le compte', () => {
    const b = bilanFusion({ ...base, compteRattache: undefined, pieces: 1 });
    expect(b.lignes).toEqual(['1 pièce déplacée vers le dossier.']);
    expect(b.accesPortailARefaire).toBe(false);
  });
});

describe('correctionCourrielFiche (N-02)', () => {
  it('normalise comme l’API', () => {
    expect(normaliserCourriel('  Alex@Exemple.TEST ')).toBe('alex@exemple.test');
    expect(normaliserCourriel('pas une adresse')).toBeNull();
    expect(normaliserCourriel(null)).toBeNull();
  });

  it('aucune correction si la fiche porte déjà l’adresse du compte', () => {
    expect(correctionCourrielFiche('alex@exemple.test', ' ALEX@exemple.test')).toEqual({
      invalide: false,
      correction: null,
    });
  });

  it('corrige la fiche si l’adresse confirmée diffère (ou si la fiche n’en a pas)', () => {
    expect(correctionCourrielFiche('ancien@exemple.test', 'alex@exemple.test')).toEqual({
      invalide: false,
      correction: 'alex@exemple.test',
    });
    expect(correctionCourrielFiche(null, 'alex@exemple.test')).toEqual({
      invalide: false,
      correction: 'alex@exemple.test',
    });
  });

  it('saisie invalide : validation impossible', () => {
    expect(correctionCourrielFiche('alex@exemple.test', '')).toEqual({ invalide: true });
  });
});
