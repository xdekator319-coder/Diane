/**
 * Validation d'un fichier AVANT envoi (même règles que l'API : type autorisé, 15 Mo, octets magiques).
 * L'API revérifie toujours : cette validation évite un envoi inutile et donne un message immédiat.
 */
import {
  assainirNomFichier,
  detecterMime,
  estMimeAutorise,
  LIBELLES_TYPE_FICHIER,
  mimeDepuisNomFichier,
  TAILLE_MAX_FICHIER,
  verifierOctetsMagiques,
  type TypeMimeAutorise,
} from '@diane/shared';

/** Nombre d'octets lus pour la vérification (8 Ko : suffisant pour le texte et tous les formats binaires). */
export const OCTETS_A_LIRE = 8192;

export type ResultatValidation =
  { ok: true; mime: TypeMimeAutorise; nom: string } | { ok: false; message: string };

/** Taille lisible en français (« 1,4 Mo »). */
export function formaterTaille(octets: number): string {
  if (octets < 1024) return `${octets} o`;
  const unites = ['Ko', 'Mo', 'Go'];
  let valeur = octets / 1024;
  let i = 0;
  while (valeur >= 1024 && i < unites.length - 1) {
    valeur /= 1024;
    i++;
  }
  const arrondi = valeur >= 10 ? Math.round(valeur) : Math.round(valeur * 10) / 10;
  return `${arrondi.toLocaleString('fr-CA')} ${unites[i]}`;
}

/** Type annoncé d'un fichier : type du navigateur s'il est autorisé, sinon déduit de l'extension. */
export function mimeAnnonce(typeNavigateur: string, nom: string): TypeMimeAutorise | null {
  const type = typeNavigateur.toLowerCase().split(';')[0]!.trim();
  if (type && estMimeAutorise(type)) return type as TypeMimeAutorise;
  // Certains navigateurs (Windows, Android) donnent un type vide ou générique : repli sur l'extension.
  return mimeDepuisNomFichier(nom);
}

/**
 * Analyse un fichier à partir de ses métadonnées et de ses premiers octets.
 * Le type retenu est celui que les octets confirment (un `.jpg` qui est en fait un PNG est accepté en PNG).
 */
export function analyserFichier(entree: {
  nom: string;
  typeNavigateur: string;
  taille: number;
  premiersOctets: Uint8Array;
}): ResultatValidation {
  const nom = assainirNomFichier(entree.nom);
  if (entree.taille === 0) return { ok: false, message: `« ${nom} » est vide.` };
  if (entree.taille > TAILLE_MAX_FICHIER) {
    return {
      ok: false,
      message: `« ${nom} » dépasse la taille maximale (${formaterTaille(entree.taille)} pour ${formaterTaille(TAILLE_MAX_FICHIER)} au plus).`,
    };
  }
  const annonce = mimeAnnonce(entree.typeNavigateur, entree.nom);
  if (!annonce) {
    return {
      ok: false,
      message: `« ${nom} » n’est pas d’un type accepté (PDF, images JPEG, PNG, WebP ou HEIC, Word, Excel, OpenDocument, texte).`,
    };
  }
  if (verifierOctetsMagiques(entree.premiersOctets, annonce)) return { ok: true, mime: annonce, nom };
  const detecte = detecterMime(entree.premiersOctets);
  if (detecte) return { ok: true, mime: detecte, nom };
  return {
    ok: false,
    message: `Le contenu de « ${nom} » ne correspond pas à un fichier ${LIBELLES_TYPE_FICHIER[annonce]} valide.`,
  };
}

/** Valide un `File`/`Blob` (lecture des premiers octets uniquement). */
export async function validerFichier(fichier: Blob, nom: string): Promise<ResultatValidation> {
  const premiersOctets = new Uint8Array(await fichier.slice(0, OCTETS_A_LIRE).arrayBuffer());
  return analyserFichier({ nom, typeNavigateur: fichier.type, taille: fichier.size, premiersOctets });
}

/** Extension canonique pour un nom de fichier sans extension (ou dont l'extension ne correspond pas). */
export function nomAvecExtension(nom: string, extension: string): string {
  const base = nom.replace(/\.[^./\\]{1,8}$/, '');
  return `${base || 'document'}.${extension}`;
}

/** Nom lisible d'un document à partir d'un nom de fichier (sans extension, séparateurs adoucis). */
export function nomDocumentDepuisFichier(nomFichier: string): string {
  const base = assainirNomFichier(nomFichier).replace(/\.[^.]{1,8}$/, '');
  const propre = base.replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
  return (propre || 'Document').slice(0, 200);
}
