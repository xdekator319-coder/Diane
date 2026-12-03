import { describe, expect, it } from 'vitest';

import {
  A4,
  dispositionPage,
  doitCompresser,
  MARGE_PAGE,
  nomNumerisation,
  SEUIL_CONVERSION_OCTETS,
} from './numerisation';

describe('doitCompresser', () => {
  it('recompresse toujours les prises de vue et les JPEG (suppression des métadonnées EXIF)', () => {
    expect(doitCompresser('image/jpeg', 100, 'fichier')).toBe(true);
    expect(doitCompresser('image/png', 100, 'camera')).toBe(true);
    expect(doitCompresser('image/webp', 100, 'camera')).toBe(true);
  });
  it('ne convertit un PNG/WebP choisi que s’il est volumineux', () => {
    expect(doitCompresser('image/png', SEUIL_CONVERSION_OCTETS, 'fichier')).toBe(false);
    expect(doitCompresser('image/png', SEUIL_CONVERSION_OCTETS + 1, 'fichier')).toBe(true);
  });
  it('ne touche ni aux HEIC, ni aux PDF, ni aux documents bureautiques', () => {
    expect(doitCompresser('image/heic', 9e6, 'camera')).toBe(false);
    expect(doitCompresser('application/pdf', 9e6, 'fichier')).toBe(false);
    expect(doitCompresser('text/plain', 9e6, 'fichier')).toBe(false);
  });
});

describe('dispositionPage', () => {
  it('portrait : image ajustée à la largeur utile et centrée', () => {
    const d = dispositionPage(1000, 2000);
    expect(d.orientation).toBe('portrait');
    expect(d.hauteur).toBeCloseTo(A4.hauteur - 2 * MARGE_PAGE);
    expect(d.largeur / d.hauteur).toBeCloseTo(0.5);
    expect(d.x).toBeCloseTo((A4.largeur - d.largeur) / 2);
    expect(d.y).toBeCloseTo(MARGE_PAGE);
  });
  it('paysage pour une image plus large que haute', () => {
    const d = dispositionPage(3000, 2000);
    expect(d.orientation).toBe('landscape');
    expect(d.largeur).toBeLessThanOrEqual(A4.hauteur - 2 * MARGE_PAGE + 1e-6);
    expect(d.hauteur).toBeLessThanOrEqual(A4.largeur - 2 * MARGE_PAGE + 1e-6);
    expect(d.largeur / d.hauteur).toBeCloseTo(1.5);
  });
  it('agrandit une petite image et résiste aux dimensions nulles', () => {
    expect(dispositionPage(100, 100).largeur).toBeCloseTo(A4.largeur - 2 * MARGE_PAGE);
    const d = dispositionPage(0, 0);
    expect(Number.isFinite(d.largeur) && Number.isFinite(d.hauteur)).toBe(true);
  });
});

describe('nomNumerisation', () => {
  it('horodate le nom', () => {
    expect(nomNumerisation(new Date(2026, 11, 3, 9, 5), 'pdf')).toBe('numerisation-2026-12-03-0905.pdf');
  });
});
