/**
 * Règles de compression des images et de mise en page des numérisations (logique pure, testée).
 * Le traitement effectif (canvas, jsPDF) est dans `outils/traitementImages.ts`.
 */

/** Cible de compression : lisible à l'écran et à l'impression, ~1,5 Mo au plus. */
export const COMPRESSION = {
  tailleMaxMo: 1.5,
  /** Plus grand côté en pixels (≈ A4 à 250 ppp) : un texte de 8 pt reste lisible. */
  coteMaxPx: 2400,
  qualiteInitiale: 0.85,
} as const;

/** Au-delà de cette taille, une image PNG ou WebP choisie dans les fichiers est convertie en JPEG. */
export const SEUIL_CONVERSION_OCTETS = 2 * 1024 * 1024;

/** Nombre maximal de prises de vue assemblées dans un même PDF. */
export const MAX_PAGES_NUMERISATION = 30;

export type OrigineFichier = 'fichier' | 'camera';

/**
 * Faut-il recompresser (et convertir en JPEG) cette image ?
 * - prise de vue : toujours (taille et suppression des métadonnées EXIF, dont la géolocalisation) ;
 * - JPEG choisi : toujours (mêmes raisons ; le recodage est quasi sans perte visible à 0,85) ;
 * - PNG/WebP choisi : seulement s'il est volumineux (un PNG de capture d'écran reste net) ;
 * - HEIC : jamais (la plupart des navigateurs ne savent pas le décoder ; il est envoyé tel quel).
 */
export function doitCompresser(mime: string, taille: number, origine: OrigineFichier): boolean {
  if (mime === 'image/jpeg') return true;
  if (mime === 'image/png' || mime === 'image/webp')
    return origine === 'camera' || taille > SEUIL_CONVERSION_OCTETS;
  return false;
}

/** Page A4 en points PostScript (1/72 po). */
export const A4 = { largeur: 595.28, hauteur: 841.89 } as const;
export const MARGE_PAGE = 18;

export interface DispositionPage {
  orientation: 'portrait' | 'landscape';
  x: number;
  y: number;
  largeur: number;
  hauteur: number;
}

/**
 * Place une image sur une page A4 : orientation selon le format de l'image, image agrandie ou réduite
 * pour remplir la zone utile (marges comprises) en conservant ses proportions, puis centrée.
 */
export function dispositionPage(largeurImage: number, hauteurImage: number): DispositionPage {
  const paysage = largeurImage > hauteurImage;
  const pageL = paysage ? A4.hauteur : A4.largeur;
  const pageH = paysage ? A4.largeur : A4.hauteur;
  const utileL = pageL - 2 * MARGE_PAGE;
  const utileH = pageH - 2 * MARGE_PAGE;
  const echelle = Math.min(utileL / Math.max(largeurImage, 1), utileH / Math.max(hauteurImage, 1));
  const largeur = largeurImage * echelle;
  const hauteur = hauteurImage * echelle;
  return {
    orientation: paysage ? 'landscape' : 'portrait',
    x: (pageL - largeur) / 2,
    y: (pageH - hauteur) / 2,
    largeur,
    hauteur,
  };
}

/** Nom du fichier produit par une numérisation (« numerisation-2026-12-03-1405.pdf »). */
export function nomNumerisation(date: Date, extension: 'pdf' | 'jpg'): string {
  const deux = (n: number) => String(n).padStart(2, '0');
  const horodatage = `${date.getFullYear()}-${deux(date.getMonth() + 1)}-${deux(date.getDate())}-${deux(date.getHours())}${deux(date.getMinutes())}`;
  return `numerisation-${horodatage}.${extension}`;
}
