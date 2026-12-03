import { peut, type Acteur } from '@diane/shared';
import { describe, expect, it } from 'vitest';

import { contextePreDossier, detailAuditRefus, estCibleFusionValide, LONGUEUR_MAX_PRECISION } from './regles';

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
