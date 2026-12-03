import { describe, expect, it } from 'vitest';

import {
  categoriesPermises,
  champsRefus,
  champsValidation,
  descriptionSansMotif,
  estAValider,
  etatFichier,
  FILTRES_INITIAUX,
  filtrerEtTrier,
  regrouperParCategorie,
  typeApercu,
  type PieceAffichable,
} from './etats';

const fichier = { taille: 10, mime: 'application/pdf' };
const piece = (p: Partial<PieceAffichable> & { id: string }): PieceAffichable => ({
  nom: p.id,
  categorie: 'autre',
  statut: 'depose',
  origine: 'equipe',
  ...p,
});

describe('etatFichier', () => {
  const sansLocal = { envoiEnCours: false, file: null };
  it('priorise l’envoi en cours puis la file locale', () => {
    expect(etatFichier({ statut: 'depose', fichier }, { envoiEnCours: true, file: null })).toBe('envoi');
    expect(
      etatFichier({ statut: 'depose' }, { envoiEnCours: false, file: { erreur: null, bloque: false } }),
    ).toBe('en_file');
    expect(
      etatFichier({ statut: 'depose' }, { envoiEnCours: false, file: { erreur: 'Échec', bloque: false } }),
    ).toBe('echec');
    expect(
      etatFichier({ statut: 'depose' }, { envoiEnCours: false, file: { erreur: null, bloque: true } }),
    ).toBe('echec');
  });
  it('distingue pièce attendue et fichier absent', () => {
    expect(etatFichier({ statut: 'demande' }, sansLocal)).toBe('attendu');
    expect(etatFichier({ statut: 'depose' }, sansLocal)).toBe('absent');
    expect(etatFichier({ statut: 'valide', fichier }, sansLocal)).toBe('present');
  });
  it('une pièce demandée dont le fichier part de cet appareil est « en file »', () => {
    expect(
      etatFichier({ statut: 'demande' }, { envoiEnCours: false, file: { erreur: null, bloque: false } }),
    ).toBe('en_file');
  });
});

describe('estAValider', () => {
  it('exige un fichier déposé', () => {
    expect(estAValider({ statut: 'depose', fichier })).toBe(true);
    expect(estAValider({ statut: 'depose' })).toBe(false);
    expect(estAValider({ statut: 'valide', fichier })).toBe(false);
  });
});

describe('filtrerEtTrier', () => {
  const pieces = [
    piece({
      id: 'p1',
      nom: 'Bail du logement',
      categorie: 'domicile',
      statut: 'valide',
      fichier,
      dateExpiration: '2027-06-30',
    }),
    piece({
      id: 'p2',
      nom: 'Carte d’assurance maladie',
      categorie: 'identite',
      statut: 'depose',
      fichier,
      origine: 'portail',
      dateExpiration: '2026-12-15',
    }),
    piece({ id: 'p3', nom: 'Avis de cotisation', categorie: 'ressources', statut: 'demande' }),
    piece({
      id: 'p4',
      nom: 'Passeport',
      categorie: 'identite',
      statut: 'refuse',
      fichier,
      description: 'Photo floue',
    }),
  ];

  it('sans filtre : ordre reçu', () => {
    expect(filtrerEtTrier(pieces, FILTRES_INITIAUX).map((p) => p.id)).toEqual(['p1', 'p2', 'p3', 'p4']);
  });
  it('filtre par catégorie et statut', () => {
    expect(filtrerEtTrier(pieces, { ...FILTRES_INITIAUX, categorie: 'identite' }).map((p) => p.id)).toEqual([
      'p2',
      'p4',
    ]);
    expect(filtrerEtTrier(pieces, { ...FILTRES_INITIAUX, statut: 'demande' }).map((p) => p.id)).toEqual([
      'p3',
    ]);
    expect(filtrerEtTrier(pieces, { ...FILTRES_INITIAUX, statut: 'a_valider' }).map((p) => p.id)).toEqual([
      'p2',
    ]);
  });
  it('recherche sans accents ni casse, dans le nom et la description', () => {
    expect(
      filtrerEtTrier(pieces, { ...FILTRES_INITIAUX, recherche: 'ASSURANCE maladie' }).map((p) => p.id),
    ).toEqual(['p2']);
    expect(filtrerEtTrier(pieces, { ...FILTRES_INITIAUX, recherche: 'floue' }).map((p) => p.id)).toEqual([
      'p4',
    ]);
    expect(
      filtrerEtTrier(pieces, { ...FILTRES_INITIAUX, recherche: 'avis cotisation' }).map((p) => p.id),
    ).toEqual(['p3']);
  });
  it('trie par échéance ou par nom', () => {
    expect(filtrerEtTrier(pieces, { ...FILTRES_INITIAUX, tri: 'echeance' }).map((p) => p.id)).toEqual([
      'p2',
      'p1',
      'p3',
      'p4',
    ]);
    expect(filtrerEtTrier(pieces, { ...FILTRES_INITIAUX, tri: 'nom' }).map((p) => p.id)).toEqual([
      'p3',
      'p1',
      'p2',
      'p4',
    ]);
  });
  it('regroupe par catégorie dans l’ordre standard', () => {
    expect(regrouperParCategorie(pieces).map((g) => [g.categorie, g.pieces.length])).toEqual([
      ['identite', 2],
      ['domicile', 1],
      ['ressources', 1],
    ]);
  });
});

describe('categoriesPermises', () => {
  it('limite aux classes de sensibilité accessibles', () => {
    expect(categoriesPermises((s) => s === 'administratif')).toEqual([
      'identite',
      'domicile',
      'consentement',
    ]);
    expect(categoriesPermises(() => true)).toHaveLength(7);
    expect(categoriesPermises(() => false)).toEqual([]);
  });
});

describe('motif de refus', () => {
  it('refus : motif dans le champ dédié (≤ 500), ancien motif retiré de la description', () => {
    expect(champsRefus({ description: 'Recto seulement' }, ' Document illisible ')).toEqual({
      statut: 'refuse',
      motifRefus: 'Document illisible',
    });
    expect(
      champsRefus({ description: 'Motif du refus : Ancien\n\nRecto seulement' }, 'Date dépassée'),
    ).toEqual({
      statut: 'refuse',
      motifRefus: 'Date dépassée',
      description: 'Recto seulement',
    });
    expect(champsRefus({ description: 'Motif du refus : Ancien' }, 'x').description).toBeNull();
    expect(champsRefus({}, 'x'.repeat(600)).motifRefus).toHaveLength(500);
  });
  it('validation : motif effacé, ancien motif retiré de la description', () => {
    expect(champsValidation({ description: 'Recto' })).toEqual({ statut: 'valide', motifRefus: null });
    expect(champsValidation({ description: 'Motif du refus : Illisible\n\nRecto' })).toEqual({
      statut: 'valide',
      motifRefus: null,
      description: 'Recto',
    });
  });
  it('retire le motif historique de la description', () => {
    expect(descriptionSansMotif('Motif du refus : Illisible\n\nRecto seulement')).toBe('Recto seulement');
    expect(descriptionSansMotif('Motif du refus : Illisible')).toBeUndefined();
    expect(descriptionSansMotif(undefined)).toBeUndefined();
  });
});

describe('typeApercu', () => {
  it('images en ligne, PDF à part, le reste sans aperçu', () => {
    expect(typeApercu('image/png')).toBe('image');
    expect(typeApercu('image/jpeg')).toBe('image');
    expect(typeApercu('application/pdf')).toBe('pdf');
    expect(typeApercu('image/heic')).toBeNull();
    expect(typeApercu('text/plain')).toBeNull();
    expect(typeApercu('text/html')).toBeNull();
    expect(typeApercu(undefined)).toBeNull();
  });
});
