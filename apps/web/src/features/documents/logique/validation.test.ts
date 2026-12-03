import { TAILLE_MAX_FICHIER } from '@diane/shared';
import { describe, expect, it } from 'vitest';

import {
  analyserFichier,
  formaterTaille,
  mimeAnnonce,
  nomAvecExtension,
  nomDocumentDepuisFichier,
  validerFichier,
} from './validation';

const octets = (...valeurs: number[]) => new Uint8Array(valeurs);
const PDF = new TextEncoder().encode('%PDF-1.7\n');
const JPEG = octets(0xff, 0xd8, 0xff, 0xe0, 0, 0x10);
const PNG = octets(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0);

describe('analyserFichier', () => {
  it('accepte un PDF valide', () => {
    expect(
      analyserFichier({
        nom: 'bail.pdf',
        typeNavigateur: 'application/pdf',
        taille: 1000,
        premiersOctets: PDF,
      }),
    ).toEqual({
      ok: true,
      mime: 'application/pdf',
      nom: 'bail.pdf',
    });
  });

  it('déduit le type de l’extension si le navigateur n’en fournit pas', () => {
    expect(
      analyserFichier({ nom: 'scan.jpg', typeNavigateur: '', taille: 10, premiersOctets: JPEG }),
    ).toMatchObject({
      ok: true,
      mime: 'image/jpeg',
    });
  });

  it('retient le type réel quand l’extension ment sur un format autorisé', () => {
    expect(
      analyserFichier({ nom: 'photo.jpg', typeNavigateur: 'image/jpeg', taille: 10, premiersOctets: PNG }),
    ).toMatchObject({
      ok: true,
      mime: 'image/png',
    });
  });

  it('refuse un fichier vide ou trop volumineux', () => {
    expect(
      analyserFichier({ nom: 'a.pdf', typeNavigateur: 'application/pdf', taille: 0, premiersOctets: PDF }).ok,
    ).toBe(false);
    const trop = analyserFichier({
      nom: 'a.pdf',
      typeNavigateur: 'application/pdf',
      taille: TAILLE_MAX_FICHIER + 1,
      premiersOctets: PDF,
    });
    expect(trop.ok).toBe(false);
    if (!trop.ok) expect(trop.message).toContain('taille maximale');
  });

  it('refuse les types non autorisés (HTML, SVG, exécutables)', () => {
    const html = new TextEncoder().encode('<!DOCTYPE html><script>alert(1)</script>');
    expect(
      analyserFichier({ nom: 'page.html', typeNavigateur: 'text/html', taille: 40, premiersOctets: html }).ok,
    ).toBe(false);
    expect(
      analyserFichier({ nom: 'image.svg', typeNavigateur: 'image/svg+xml', taille: 40, premiersOctets: html })
        .ok,
    ).toBe(false);
    expect(
      analyserFichier({
        nom: 'outil.exe',
        typeNavigateur: 'application/x-msdownload',
        taille: 40,
        premiersOctets: octets(0x4d, 0x5a),
      }).ok,
    ).toBe(false);
  });

  it('refuse du HTML déguisé en texte', () => {
    const html = new TextEncoder().encode('<html><body>x</body></html>');
    const r = analyserFichier({
      nom: 'note.txt',
      typeNavigateur: 'text/plain',
      taille: 30,
      premiersOctets: html,
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toContain('ne correspond pas');
  });

  it('assainit le nom', () => {
    expect(
      analyserFichier({
        nom: '../../secret<1>.pdf',
        typeNavigateur: 'application/pdf',
        taille: 9,
        premiersOctets: PDF,
      }),
    ).toMatchObject({
      ok: true,
      nom: 'secret_1_.pdf',
    });
  });
});

describe('validerFichier', () => {
  it('lit les premiers octets d’un Blob', async () => {
    const blob = new Blob([PDF, new Uint8Array(100)], { type: 'application/pdf' });
    await expect(validerFichier(blob, 'releve.pdf')).resolves.toMatchObject({
      ok: true,
      mime: 'application/pdf',
    });
  });
});

describe('utilitaires de nom et de taille', () => {
  it('mimeAnnonce ignore les paramètres et les types inconnus', () => {
    expect(mimeAnnonce('application/pdf; charset=binary', 'x')).toBe('application/pdf');
    expect(mimeAnnonce('application/octet-stream', 'x.docx')).toBe(
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    );
    expect(mimeAnnonce('', 'x.bin')).toBeNull();
  });
  it('formaterTaille', () => {
    expect(formaterTaille(512)).toBe('512 o');
    expect(formaterTaille(1536)).toBe('1,5 Ko');
    expect(formaterTaille(15 * 1024 * 1024)).toBe('15 Mo');
  });
  it('nomAvecExtension remplace l’extension', () => {
    expect(nomAvecExtension('photo.png', 'jpg')).toBe('photo.jpg');
    expect(nomAvecExtension('releve', 'pdf')).toBe('releve.pdf');
    expect(nomAvecExtension('.png', 'jpg')).toBe('document.jpg');
  });
  it('nomDocumentDepuisFichier', () => {
    expect(nomDocumentDepuisFichier('carte_assurance__maladie.pdf')).toBe('carte assurance maladie');
    expect(nomDocumentDepuisFichier('.pdf')).toBe('Document');
  });
});
