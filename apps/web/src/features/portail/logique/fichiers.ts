'use client';

/**
 * Préparation d'un fichier choisi par la personne avant envoi : vérification (type, taille, octets
 * magiques) puis, pour les photos, recompression en JPEG — ce qui retire les métadonnées de
 * l'appareil (géolocalisation comprise) et allège l'envoi sur les petits forfaits.
 *
 * `useWebWorker: false` : le travailleur de la bibliothèque se chargerait depuis un CDN (interdit par la CSP).
 */
import { assainirNomFichier, TAILLE_MAX_FICHIER } from '@diane/shared';

import { verifierFichier } from './documents';

const IMAGES_RECOMPRESSEES = new Set(['image/jpeg', 'image/png', 'image/webp']);

export type FichierPrepare = { ok: true; fichier: File } | { ok: false; message: string };

function nomJpeg(nom: string): string {
  const base = nom.replace(/\.[^./\\]+$/, '') || 'photo';
  return `${base}.jpg`;
}

async function recompresser(source: File, nom: string): Promise<File> {
  const { default: imageCompression } = await import('browser-image-compression');
  const resultat = await imageCompression(source, {
    maxSizeMB: 1.5,
    maxWidthOrHeight: 2400,
    initialQuality: 0.85,
    fileType: 'image/jpeg',
    useWebWorker: false,
    preserveExif: false,
  });
  return new File([resultat], nomJpeg(nom), { type: 'image/jpeg', lastModified: Date.now() });
}

/** Vérifie et prépare un fichier. Ne lève jamais : renvoie un message simple en cas de refus. */
export async function preparerFichier(brut: File): Promise<FichierPrepare> {
  const nom = assainirNomFichier(brut.name || 'document');
  let premiersOctets: Uint8Array;
  try {
    premiersOctets = new Uint8Array(await brut.slice(0, 8192).arrayBuffer());
  } catch {
    return {
      ok: false,
      message: 'Ce fichier n’a pas pu être lu. Choisissez-en un autre ou prenez une photo.',
    };
  }
  // Une photo trop lourde sera réduite : on ne bloque la taille qu'après recompression.
  const verification = verifierFichier({
    nom,
    type: brut.type,
    taille: Math.min(brut.size, IMAGES_RECOMPRESSEES.has(brut.type) ? TAILLE_MAX_FICHIER : brut.size),
    premiersOctets,
  });
  if (!verification.ok) return verification;

  const typee = new File([brut], nom, { type: verification.mime, lastModified: brut.lastModified });
  if (!IMAGES_RECOMPRESSEES.has(verification.mime)) return { ok: true, fichier: typee };

  try {
    const compresse = await recompresser(typee, nom);
    if (compresse.size > TAILLE_MAX_FICHIER) {
      return { ok: false, message: 'Cette photo est trop lourde, même réduite. Reprenez-la de plus loin.' };
    }
    return { ok: true, fichier: compresse };
  } catch {
    return {
      ok: false,
      message: 'Cette image n’a pas pu être préparée. Reprenez la photo ou choisissez un autre fichier.',
    };
  }
}
