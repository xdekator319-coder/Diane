/**
 * Règles des fichiers téléversés (docs/ARCHITECTURE.md §5) : types autorisés, taille, octets magiques.
 * Jamais de HTML ni de SVG.
 */

/** Taille maximale d'un fichier : 15 Mo. */
export const TAILLE_MAX_FICHIER = 15 * 1024 * 1024;

/**
 * Plafonds quotidiens de téléversement par dossier (N-11), comptés sur une journée UTC, tous déposants
 * confondus : nombre de fichiers et volume cumulé.
 */
export const PLAFOND_FICHIERS_JOUR_DOSSIER = 60;
export const PLAFOND_OCTETS_JOUR_DOSSIER = 300 * 1024 * 1024;
/** Plafonds plus stricts pour un dépôt par la personne elle-même sur un pré-dossier (non validé). */
export const PLAFOND_FICHIERS_JOUR_PRE_DOSSIER = 10;
export const PLAFOND_OCTETS_JOUR_PRE_DOSSIER = 40 * 1024 * 1024;

/**
 * Nombre total de fiches de pièces que la personne peut créer sur son pré-dossier (R-06), en plus des plafonds
 * quotidiens : les fiches sont créées par l'API (`PUT /api/fichiers/…`), jamais par le client.
 */
export const PLAFOND_PIECES_PRE_DOSSIER = 10;
/**
 * Au-delà de ce nombre de pièces, la fusion d'un pré-dossier est refusée (R-06) : le pré-dossier doit être
 * refusé, ses pièces ne sont pas déplacées dans le dossier réel.
 */
export const PLAFOND_PIECES_FUSION = 40;

/** Statuts de dossier sur lesquels aucun fichier ne peut plus être déposé (N-11). */
export const STATUTS_DOSSIER_SANS_DEPOT = ['clos', 'refuse', 'archive'] as const;

/** Plafonds applicables à un dépôt (le bénéficiaire sur son pré-dossier est le cas le plus strict). */
export function plafondsDepotFichiers(o: { parBeneficiaire: boolean; statutDossier: string }): {
  fichiers: number;
  octets: number;
} {
  return o.parBeneficiaire && o.statutDossier === 'pre_dossier'
    ? { fichiers: PLAFOND_FICHIERS_JOUR_PRE_DOSSIER, octets: PLAFOND_OCTETS_JOUR_PRE_DOSSIER }
    : { fichiers: PLAFOND_FICHIERS_JOUR_DOSSIER, octets: PLAFOND_OCTETS_JOUR_DOSSIER };
}

export const TYPES_MIME_AUTORISES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.oasis.opendocument.text',
  'text/plain',
] as const;
export type TypeMimeAutorise = (typeof TYPES_MIME_AUTORISES)[number];

/** Extensions acceptées par type MIME (la première est l'extension canonique). */
export const EXTENSIONS_PAR_MIME: Record<TypeMimeAutorise, readonly string[]> = {
  'application/pdf': ['pdf'],
  'image/jpeg': ['jpg', 'jpeg'],
  'image/png': ['png'],
  'image/webp': ['webp'],
  'image/heic': ['heic'],
  'image/heif': ['heif'],
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['docx'],
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['xlsx'],
  'application/vnd.oasis.opendocument.text': ['odt'],
  'text/plain': ['txt'],
};

export const LIBELLES_TYPE_FICHIER: Record<TypeMimeAutorise, string> = {
  'application/pdf': 'PDF',
  'image/jpeg': 'Image JPEG',
  'image/png': 'Image PNG',
  'image/webp': 'Image WebP',
  'image/heic': 'Image HEIC',
  'image/heif': 'Image HEIF',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'Document Word',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'Classeur Excel',
  'application/vnd.oasis.opendocument.text': 'Document OpenDocument',
  'text/plain': 'Texte',
};

/** Valeur de l'attribut `accept` d'un `<input type="file">`. */
export const ACCEPT_FICHIERS = [
  ...TYPES_MIME_AUTORISES,
  ...Object.values(EXTENSIONS_PAR_MIME)
    .flat()
    .map((e) => `.${e}`),
].join(',');

/** Types affichables en aperçu `inline` (le reste est toujours servi en pièce jointe). */
export const TYPES_MIME_APERCU: readonly TypeMimeAutorise[] = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
];

export function estMimeAutorise(mime: string): mime is TypeMimeAutorise {
  return (TYPES_MIME_AUTORISES as readonly string[]).includes(mime.toLowerCase().split(';')[0]!.trim());
}

/** Type MIME déduit de l'extension d'un nom de fichier (ou `null`). */
export function mimeDepuisNomFichier(nom: string): TypeMimeAutorise | null {
  const ext = nom.toLowerCase().split('.').pop() ?? '';
  for (const [mime, exts] of Object.entries(EXTENSIONS_PAR_MIME)) {
    if (exts.includes(ext)) return mime as TypeMimeAutorise;
  }
  return null;
}

/** Nom de fichier assaini (pas de chemin, pas de caractères de contrôle, longueur bornée). */
export function assainirNomFichier(nom: string): string {
  const base = nom.split(/[\\/]/).pop() ?? '';
  // eslint-disable-next-line no-control-regex
  const propre = base.replace(/[\u0000-\u001f\u007f"<>|:*?]/g, '_').trim();
  return (propre || 'fichier').slice(0, 200);
}

// ---------------------------------------------------------------------------
// Octets magiques
// ---------------------------------------------------------------------------

function commencePar(o: Uint8Array, sig: readonly number[], decalage = 0): boolean {
  if (o.length < decalage + sig.length) return false;
  return sig.every((b, i) => o[decalage + i] === b);
}

function ascii(o: Uint8Array, debut: number, fin: number): string {
  let s = '';
  for (let i = debut; i < Math.min(fin, o.length); i++) s += String.fromCharCode(o[i]!);
  return s;
}

const SIG_PDF = [0x25, 0x50, 0x44, 0x46, 0x2d]; // %PDF-
const SIG_JPEG = [0xff, 0xd8, 0xff];
const SIG_PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const SIG_ZIP = [0x50, 0x4b, 0x03, 0x04]; // PK\x03\x04
const MARQUES_HEIF = ['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'mif1', 'msf1'];

function estHeif(o: Uint8Array): boolean {
  if (ascii(o, 4, 8) !== 'ftyp') return false;
  const taille = ((o[0] ?? 0) << 24) | ((o[1] ?? 0) << 16) | ((o[2] ?? 0) << 8) | (o[3] ?? 0);
  const fin = Math.min(Math.max(taille, 16), 64, o.length);
  for (let i = 8; i + 4 <= fin; i += 4) {
    if (i === 12) continue; // version mineure
    if (MARQUES_HEIF.includes(ascii(o, i, i + 4))) return true;
  }
  return false;
}

function estTexteSur(o: Uint8Array): boolean {
  const n = Math.min(o.length, 8192);
  for (let i = 0; i < n; i++) if (o[i] === 0) return false;
  let debut = ascii(o, 0, 1024);
  if (o[0] === 0xef && o[1] === 0xbb && o[2] === 0xbf) debut = debut.slice(3); // BOM UTF-8
  return !/^\s*<(?:!doctype|html|head|body|script|svg|\?xml|iframe|object|embed)/i.test(debut);
}

/**
 * Vérifie que les premiers octets d'un fichier correspondent au type MIME annoncé.
 * Lire au moins les 64 premiers octets (8 Ko pour le texte).
 */
export function verifierOctetsMagiques(octets: Uint8Array, mime: string): boolean {
  const m = mime.toLowerCase().split(';')[0]!.trim();
  if (!estMimeAutorise(m)) return false;
  switch (m) {
    case 'application/pdf':
      return commencePar(octets, SIG_PDF);
    case 'image/jpeg':
      return commencePar(octets, SIG_JPEG);
    case 'image/png':
      return commencePar(octets, SIG_PNG);
    case 'image/webp':
      return ascii(octets, 0, 4) === 'RIFF' && ascii(octets, 8, 12) === 'WEBP';
    case 'image/heic':
    case 'image/heif':
      return estHeif(octets);
    case 'application/vnd.openxmlformats-officedocument.wordprocessingml.document':
    case 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':
      return commencePar(octets, SIG_ZIP);
    case 'application/vnd.oasis.opendocument.text':
      // ODF : le premier membre de l'archive est « mimetype », non compressé.
      return (
        commencePar(octets, SIG_ZIP) &&
        ascii(octets, 30, 38) === 'mimetype' &&
        ascii(octets, 38, 77) === 'application/vnd.oasis.opendocument.text'
      );
    case 'text/plain':
      return estTexteSur(octets);
    default:
      return false;
  }
}

/** Détecte le type MIME à partir des octets (parmi les types autorisés), ou `null`. */
export function detecterMime(octets: Uint8Array): TypeMimeAutorise | null {
  const candidats: TypeMimeAutorise[] = [
    'application/pdf',
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/heic',
    'application/vnd.oasis.opendocument.text',
  ];
  for (const c of candidats) if (verifierOctetsMagiques(octets, c)) return c;
  return null;
}
