import { TAILLE_MAX_FICHIER, type OrigineDocument, type StatutDocument } from '@diane/shared';
import { describe, expect, it } from 'vitest';

import {
  classerPieces,
  etatPiece,
  mimeRetenu,
  separerMotifRefus,
  tailleLisible,
  televersementPossibleSur,
  verifierFichier,
} from './documents';

const piece = (id: string, statut: StatutDocument, origine: OrigineDocument, avecFichier = false) => ({
  id,
  nom: id,
  statut,
  origine,
  ...(avecFichier ? { fichier: { nomOriginal: `${id}.pdf` } } : {}),
});

const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]);

describe('classement des pièces', () => {
  it('distingue à fournir, inachevées et envoyées', () => {
    const r = classerPieces([
      piece('demandee', 'demande', 'equipe'),
      piece('inachevee', 'demande', 'portail'),
      piece('deposee', 'depose', 'portail', true),
      piece('validee', 'valide', 'equipe', true),
      piece('refusee-equipe', 'refuse', 'equipe'),
    ]);
    expect(r.aFournir.map((p) => p.id)).toEqual(['demandee', 'refusee-equipe']);
    expect(r.inacheves.map((p) => p.id)).toEqual(['inachevee']);
    expect(r.envoyees.map((p) => p.id)).toEqual(['deposee', 'validee']);
  });

  it('reprend la règle de dépôt de l’API', () => {
    expect(televersementPossibleSur(piece('a', 'demande', 'equipe'))).toBe(true);
    expect(televersementPossibleSur(piece('b', 'refuse', 'portail', true))).toBe(true);
    expect(televersementPossibleSur(piece('c', 'refuse', 'equipe', true))).toBe(true);
    expect(televersementPossibleSur(piece('e', 'depose', 'equipe', true))).toBe(false);
    expect(televersementPossibleSur(piece('d', 'valide', 'portail', true))).toBe(false);
  });

  it('donne un état lisible', () => {
    expect(etatPiece(piece('a', 'depose', 'portail', true)).libelle).toMatch(/Reçu/);
    expect(etatPiece(piece('a', 'refuse', 'portail', true)).ton).toBe('attention');
  });
});

describe('motif de refus', () => {
  it('lit le champ motifRefus d’une pièce refusée', () => {
    expect(
      separerMotifRefus({ statut: 'refuse', motifRefus: 'Photo floue', description: 'Recto verso' }),
    ).toEqual({
      motif: 'Photo floue',
      description: 'Recto verso',
    });
    expect(separerMotifRefus({ statut: 'valide', description: 'Recto verso' })).toEqual({
      motif: null,
      description: 'Recto verso',
    });
  });

  it('reste compatible avec l’ancien format (motif en tête de la description)', () => {
    expect(
      separerMotifRefus({ statut: 'refuse', description: 'Motif du refus : Photo floue\n\nRecto verso' }),
    ).toEqual({
      motif: 'Photo floue',
      description: 'Recto verso',
    });
    expect(separerMotifRefus({ statut: 'refuse', description: 'Motif du refus : Illisible' })).toEqual({
      motif: 'Illisible',
      description: null,
    });
    expect(separerMotifRefus({ statut: 'refuse' })).toEqual({ motif: null, description: null });
  });
});

describe('vérification d’un fichier', () => {
  it('accepte un PDF valide et déduit le type de l’extension au besoin', () => {
    expect(verifierFichier({ nom: 'bail.pdf', type: '', taille: 2000, premiersOctets: PDF })).toEqual({
      ok: true,
      mime: 'application/pdf',
    });
    expect(mimeRetenu('photo.JPG', '')).toBe('image/jpeg');
    expect(mimeRetenu('x.bin', 'image/png')).toBe('image/png');
  });

  it('refuse les types interdits, les fichiers vides ou trop lourds', () => {
    expect(verifierFichier({ nom: 'page.html', type: 'text/html', taille: 10, premiersOctets: PDF }).ok).toBe(
      false,
    );
    expect(
      verifierFichier({ nom: 'a.pdf', type: 'application/pdf', taille: 0, premiersOctets: PDF }),
    ).toMatchObject({
      ok: false,
      message: expect.stringMatching(/vide/),
    });
    expect(
      verifierFichier({
        nom: 'a.pdf',
        type: 'application/pdf',
        taille: TAILLE_MAX_FICHIER + 1,
        premiersOctets: PDF,
      }),
    ).toMatchObject({ ok: false, message: expect.stringMatching(/15 Mo/) });
  });

  it('refuse un contenu qui ne correspond pas au type annoncé', () => {
    expect(
      verifierFichier({ nom: 'a.pdf', type: 'application/pdf', taille: 10, premiersOctets: JPEG }),
    ).toMatchObject({
      ok: false,
      message: expect.stringMatching(/abîmé/),
    });
    expect(verifierFichier({ nom: 'a.jpg', type: 'image/jpeg', taille: 10, premiersOctets: JPEG }).ok).toBe(
      true,
    );
  });

  it('affiche des tailles lisibles', () => {
    expect(tailleLisible(500)).toBe('500 octets');
    expect(tailleLisible(350 * 1024)).toBe('350 Ko');
    expect(tailleLisible(1.5 * 1024 * 1024)).toMatch(/^1,5\s?Mo$/);
  });
});
