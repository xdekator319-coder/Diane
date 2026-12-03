import { describe, expect, it } from 'vitest';

import {
  ACCEPT_FICHIERS,
  assainirNomFichier,
  detecterMime,
  estMimeAutorise,
  mimeDepuisNomFichier,
  TAILLE_MAX_FICHIER,
  verifierOctetsMagiques,
} from './fichiers';

const octets = (...valeurs: (number | string)[]): Uint8Array => {
  const res: number[] = [];
  for (const v of valeurs) {
    if (typeof v === 'number') res.push(v);
    else for (const c of v) res.push(c.charCodeAt(0));
  }
  return new Uint8Array(res);
};

const PDF = octets('%PDF-1.7\n', 0x25, 0xe2, 0xe3);
const JPEG = octets(0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 'JFIF');
const PNG = octets(0x89, 'PNG', 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 'IHDR');
const WEBP = octets('RIFF', 0x24, 0, 0, 0, 'WEBPVP8 ');
const HEIC = octets(0, 0, 0, 0x18, 'ftyp', 'heic', 0, 0, 0, 0, 'mif1', 'heic');
const ZIP = octets('PK', 0x03, 0x04, 0x14, 0, 0, 0, 8, 0);
const ODT = (() => {
  const entete = octets('PK', 0x03, 0x04, ...new Array(26).fill(0));
  return octets(...entete, 'mimetype', 'application/vnd.oasis.opendocument.text');
})();
const TEXTE = octets('Bonjour, voici une note.\nDeuxième ligne.');
const HTML = octets('  <!DOCTYPE html><html><body>x</body></html>');
const SVG = octets('<svg xmlns="http://www.w3.org/2000/svg"></svg>');

describe('verifierOctetsMagiques', () => {
  it('accepte les signatures valides', () => {
    expect(verifierOctetsMagiques(PDF, 'application/pdf')).toBe(true);
    expect(verifierOctetsMagiques(JPEG, 'image/jpeg')).toBe(true);
    expect(verifierOctetsMagiques(PNG, 'image/png')).toBe(true);
    expect(verifierOctetsMagiques(WEBP, 'image/webp')).toBe(true);
    expect(verifierOctetsMagiques(HEIC, 'image/heic')).toBe(true);
    expect(
      verifierOctetsMagiques(ZIP, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'),
    ).toBe(true);
    expect(
      verifierOctetsMagiques(ZIP, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'),
    ).toBe(true);
    expect(verifierOctetsMagiques(ODT, 'application/vnd.oasis.opendocument.text')).toBe(true);
    expect(verifierOctetsMagiques(TEXTE, 'text/plain; charset=utf-8')).toBe(true);
  });

  it('refuse un contenu qui ne correspond pas au type annoncé', () => {
    expect(verifierOctetsMagiques(PNG, 'application/pdf')).toBe(false);
    expect(verifierOctetsMagiques(PDF, 'image/jpeg')).toBe(false);
    expect(verifierOctetsMagiques(ZIP, 'application/vnd.oasis.opendocument.text')).toBe(false);
    expect(verifierOctetsMagiques(octets(0x00, 0x01), 'image/png')).toBe(false);
    expect(verifierOctetsMagiques(new Uint8Array(), 'application/pdf')).toBe(false);
  });

  it('refuse le HTML, le SVG et les binaires déguisés en texte', () => {
    expect(verifierOctetsMagiques(HTML, 'text/plain')).toBe(false);
    expect(verifierOctetsMagiques(SVG, 'text/plain')).toBe(false);
    expect(verifierOctetsMagiques(octets('abc', 0, 'def'), 'text/plain')).toBe(false);
    expect(verifierOctetsMagiques(SVG, 'image/svg+xml')).toBe(false);
    expect(verifierOctetsMagiques(HTML, 'text/html')).toBe(false);
  });
});

describe('types et noms de fichiers', () => {
  it('liste blanche des types MIME', () => {
    expect(estMimeAutorise('application/pdf')).toBe(true);
    expect(estMimeAutorise('IMAGE/PNG')).toBe(true);
    expect(estMimeAutorise('image/svg+xml')).toBe(false);
    expect(estMimeAutorise('text/html')).toBe(false);
    expect(estMimeAutorise('application/x-msdownload')).toBe(false);
  });
  it('déduction depuis l’extension', () => {
    expect(mimeDepuisNomFichier('scan.JPG')).toBe('image/jpeg');
    expect(mimeDepuisNomFichier('bail.pdf')).toBe('application/pdf');
    expect(mimeDepuisNomFichier('page.html')).toBeNull();
  });
  it('détection depuis les octets', () => {
    expect(detecterMime(PDF)).toBe('application/pdf');
    expect(detecterMime(PNG)).toBe('image/png');
    expect(detecterMime(TEXTE)).toBeNull();
  });
  it('taille maximale de 15 Mo et attribut accept', () => {
    expect(TAILLE_MAX_FICHIER).toBe(15 * 1024 * 1024);
    expect(ACCEPT_FICHIERS).toContain('.pdf');
    expect(ACCEPT_FICHIERS).not.toContain('svg');
  });
  it('assainit les noms de fichiers', () => {
    expect(assainirNomFichier('C:\\temp\\..\\bail<2025>.pdf')).toBe('bail_2025_.pdf');
    expect(assainirNomFichier('../../etc/passwd')).toBe('passwd');
    expect(assainirNomFichier('')).toBe('fichier');
  });
});
