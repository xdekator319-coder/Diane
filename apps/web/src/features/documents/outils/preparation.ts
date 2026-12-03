'use client';

/**
 * Préparation d'un fichier avant envoi : validation (type, taille, octets magiques), compression des
 * images, nom et type MIME normalisés. Aucune logique Firestore.
 */
import { EXTENSIONS_PAR_MIME, TAILLE_MAX_FICHIER, type TypeMimeAutorise } from '@diane/shared';

import { doitCompresser, type OrigineFichier } from '../logique/numerisation';
import { nomAvecExtension, validerFichier } from '../logique/validation';
import { compresserImage } from './traitementImages';

/** Fichier validé, prêt à être téléversé. */
export interface FichierPrepare {
  /** Contenu, avec le type MIME confirmé par les octets. */
  fichier: File;
  /** Nom de fichier assaini (extension cohérente avec le type). */
  nom: string;
  mime: TypeMimeAutorise;
  taille: number;
  origine: OrigineFichier;
}

export type ResultatPreparation = { ok: true; prepare: FichierPrepare } | { ok: false; message: string };

function finaliser(
  contenu: Blob,
  nom: string,
  mime: TypeMimeAutorise,
  origine: OrigineFichier,
): FichierPrepare {
  const extensions = EXTENSIONS_PAR_MIME[mime];
  const extension = nom.toLowerCase().split('.').pop() ?? '';
  const nomFinal = extensions.includes(extension) ? nom : nomAvecExtension(nom, extensions[0]!);
  const fichier =
    contenu instanceof File && contenu.type === mime && contenu.name === nomFinal
      ? contenu
      : new File([contenu], nomFinal, { type: mime, lastModified: Date.now() });
  return { fichier, nom: nomFinal, mime, taille: fichier.size, origine };
}

/** Valide puis, si utile, compresse une image. Les erreurs sont des messages français affichables. */
export async function preparerFichier(
  source: File,
  origine: OrigineFichier,
  signal?: AbortSignal,
): Promise<ResultatPreparation> {
  // La compression peut ramener une grande photo sous la limite : on ne bloque d'emblée que les autres cas.
  const initial = await validerFichier(source, source.name);
  const estImageCompressible =
    !initial.ok && source.size > TAILLE_MAX_FICHIER && /^image\/(jpeg|png|webp)$/.test(source.type);
  if (!initial.ok && !estImageCompressible) return initial;

  const mime = initial.ok ? initial.mime : (source.type as TypeMimeAutorise);
  const nom = initial.ok ? initial.nom : source.name;
  if (!doitCompresser(mime, source.size, origine)) {
    return initial.ok ? { ok: true, prepare: finaliser(source, nom, mime, origine) } : initial;
  }
  try {
    const compresse = await compresserImage(source, nom, signal);
    const verifie = await validerFichier(compresse, compresse.name);
    if (!verifie.ok) return verifie;
    return { ok: true, prepare: finaliser(compresse, verifie.nom, verifie.mime, origine) };
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e;
    // Image non décodable par ce navigateur : on garde l'original s'il est valable.
    if (initial.ok) return { ok: true, prepare: finaliser(source, nom, mime, origine) };
    return { ok: false, message: `« ${source.name} » n’a pas pu être traitée. Essayez un autre fichier.` };
  }
}
