import { describe, expect, it } from 'vitest';

import { descriptionPiece, motifRefusPiece, separerMotifRefusHistorique } from './documents';
import { documentSchema } from './schemas';

describe('motif de refus d’une pièce', () => {
  it('lit le champ dédié en priorité', () => {
    expect(motifRefusPiece({ statut: 'refuse', motifRefus: ' Photo floue ', description: 'Recto' })).toBe(
      'Photo floue',
    );
  });

  it('reste compatible avec l’ancien format (motif en tête de la description)', () => {
    const description = 'Motif du refus : Illisible\n\nRecto verso';
    expect(motifRefusPiece({ statut: 'refuse', description })).toBe('Illisible');
    expect(descriptionPiece({ description })).toBe('Recto verso');
    expect(separerMotifRefusHistorique('Motif du refus : Illisible')).toEqual({
      motif: 'Illisible',
      description: null,
    });
    expect(separerMotifRefusHistorique('Recto verso')).toEqual({ motif: null, description: 'Recto verso' });
    expect(separerMotifRefusHistorique(undefined)).toEqual({ motif: null, description: null });
  });

  it('aucun motif hors d’une pièce refusée', () => {
    expect(motifRefusPiece({ statut: 'valide', motifRefus: 'Ancien' })).toBeNull();
    expect(motifRefusPiece({ statut: 'depose', description: 'Motif du refus : X' })).toBeNull();
  });

  it('schéma : motif facultatif, 500 caractères au plus', () => {
    const base = {
      nom: 'Bail',
      categorie: 'domicile',
      statut: 'refuse',
      visiblePortail: true,
      sensibilite: 'administratif',
      origine: 'equipe',
      creeLe: { seconds: 0, nanoseconds: 0 },
      creePar: 'u1',
      modifieLe: { seconds: 0, nanoseconds: 0 },
      modifiePar: 'u1',
    };
    expect(documentSchema.safeParse(base).success).toBe(true);
    expect(documentSchema.safeParse({ ...base, motifRefus: 'x'.repeat(500) }).success).toBe(true);
    expect(documentSchema.safeParse({ ...base, motifRefus: 'x'.repeat(501) }).success).toBe(false);
  });
});
