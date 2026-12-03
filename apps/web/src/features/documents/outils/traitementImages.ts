'use client';

/**
 * Traitement des images dans le navigateur : compression/redimensionnement (browser-image-compression)
 * et assemblage de prises de vue en un PDF (jsPDF). Bibliothèques chargées à la demande.
 *
 * Aucune donnée ne quitte l'appareil ici. `useWebWorker: false` : le travailleur de la bibliothèque
 * se charge depuis un CDN, ce que la CSP de l'application interdit (et c'est souhaitable).
 */
import { COMPRESSION, dispositionPage, nomNumerisation } from '../logique/numerisation';
import { nomAvecExtension } from '../logique/validation';

/**
 * Compresse une image en JPEG (redimensionnée, métadonnées EXIF retirées : géolocalisation comprise).
 * Si le résultat n'est pas plus léger qu'un original déjà JPEG, l'original recodé est tout de même gardé
 * pour ne jamais transmettre les métadonnées de l'appareil photo.
 */
export async function compresserImage(image: Blob, nom: string, signal?: AbortSignal): Promise<File> {
  const { default: imageCompression } = await import('browser-image-compression');
  const source = image instanceof File ? image : new File([image], nom, { type: image.type });
  const resultat = await imageCompression(source, {
    maxSizeMB: COMPRESSION.tailleMaxMo,
    maxWidthOrHeight: COMPRESSION.coteMaxPx,
    initialQuality: COMPRESSION.qualiteInitiale,
    fileType: 'image/jpeg',
    useWebWorker: false,
    preserveExif: false,
    signal,
  });
  return new File([resultat], nomAvecExtension(nom, 'jpg'), { type: 'image/jpeg', lastModified: Date.now() });
}

/** Assemble des images JPEG (une par page A4, orientation adaptée) en un seul PDF. */
export async function assemblerPdf(pages: readonly Blob[], date: Date = new Date()): Promise<File> {
  if (pages.length === 0) throw new Error('Aucune page à assembler.');
  const { jsPDF } = await import('jspdf');
  const images = await Promise.all(pages.map(async (p) => new Uint8Array(await p.arrayBuffer())));
  // Dimensions lues dans l'en-tête JPEG (sans décodage) ; un document provisoire sert à la mesure.
  const mesure = new jsPDF({ unit: 'pt', format: 'a4' });
  const dispositions = images.map((octets) => {
    const { width, height } = mesure.getImageProperties(octets);
    return dispositionPage(width, height);
  });
  const pdf = new jsPDF({
    unit: 'pt',
    format: 'a4',
    orientation: dispositions[0]!.orientation,
    compress: true,
  });
  images.forEach((octets, i) => {
    const d = dispositions[i]!;
    if (i > 0) pdf.addPage('a4', d.orientation);
    pdf.addImage(octets, 'JPEG', d.x, d.y, d.largeur, d.hauteur, undefined, 'FAST');
  });
  pdf.setProperties({ title: 'Numérisation', creator: 'Diane' });
  const blob = pdf.output('blob');
  return new File([blob], nomNumerisation(date, 'pdf'), {
    type: 'application/pdf',
    lastModified: Date.now(),
  });
}
