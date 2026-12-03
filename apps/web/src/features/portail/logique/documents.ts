/**
 * Logique pure de « Mes documents » : classement des pièces, motif de refus, vérification d'un
 * fichier avant envoi (type, taille, octets magiques — règles de `@diane/shared/fichiers`).
 */
import {
  descriptionPiece,
  estMimeAutorise,
  mimeDepuisNomFichier,
  motifRefusPiece,
  TAILLE_MAX_FICHIER,
  verifierOctetsMagiques,
  type CategorieDocument,
  type FichierMeta,
  type OrigineDocument,
  type StatutDocument,
  type TypeMimeAutorise,
} from '@diane/shared';

export interface PieceMinimale {
  id: string;
  nom: string;
  statut: StatutDocument;
  origine: OrigineDocument;
  description?: string;
  motifRefus?: string;
  fichier?: Pick<FichierMeta, 'nomOriginal'>;
}

export interface PiecesClassees<P extends PieceMinimale> {
  /** Pièces demandées par l'équipe, en attente d'un fichier. */
  aFournir: P[];
  /** Envois commencés sur le portail mais sans fichier (connexion coupée…). */
  inacheves: P[];
  /** Pièces avec un fichier (déposées, validées, refusées). */
  envoyees: P[];
}

/** Classe les pièces visibles sur le portail. */
export function classerPieces<P extends PieceMinimale>(pieces: readonly P[]): PiecesClassees<P> {
  const aFournir: P[] = [];
  const inacheves: P[] = [];
  const envoyees: P[] = [];
  for (const p of pieces) {
    if (p.fichier) envoyees.push(p);
    else if (p.statut === 'demande' && p.origine === 'equipe') aFournir.push(p);
    else if (p.origine === 'portail' && p.statut !== 'valide') inacheves.push(p);
    // Pièce de l'équipe sans fichier mais déjà traitée : rien à faire pour la personne.
    else if (p.statut === 'refuse') aFournir.push(p);
  }
  return { aFournir, inacheves, envoyees };
}

/**
 * Motif du refus (champ `motifRefus` ; compatibilité avec l'ancien format où il était placé en tête de la
 * description) et description à afficher, séparés pour un affichage clair.
 */
export function separerMotifRefus(piece: Pick<PieceMinimale, 'statut' | 'description' | 'motifRefus'>): {
  motif: string | null;
  description: string | null;
} {
  return { motif: motifRefusPiece(piece), description: descriptionPiece(piece) };
}

/**
 * La personne peut-elle envoyer un fichier pour ce document existant ? (règle de l'API : pièce déposée
 * depuis le portail, ou pièce de l'équipe demandée ou refusée, jamais une pièce validée).
 */
export function televersementPossibleSur(p: PieceMinimale): boolean {
  if (p.statut === 'valide') return false;
  return p.origine === 'portail' || p.statut === 'demande' || p.statut === 'refuse';
}

/** État lisible d'une pièce envoyée. */
export function etatPiece(p: PieceMinimale): { libelle: string; ton: 'neutre' | 'succes' | 'attention' } {
  switch (p.statut) {
    case 'valide':
      return { libelle: 'Vérifié par l’équipe', ton: 'succes' };
    case 'refuse':
      return { libelle: 'À refaire', ton: 'attention' };
    case 'demande':
      return { libelle: 'Demandé', ton: 'attention' };
    case 'depose':
      return { libelle: 'Reçu, en attente de vérification', ton: 'neutre' };
  }
}

/** Catégories proposées à la personne, avec des libellés simples. */
export const CATEGORIES_PORTAIL: readonly { valeur: CategorieDocument; libelle: string; exemple: string }[] =
  [
    {
      valeur: 'identite',
      libelle: 'Pièce d’identité',
      exemple: 'Carte d’assurance maladie, permis, passeport…',
    },
    { valeur: 'domicile', libelle: 'Preuve d’adresse', exemple: 'Bail, facture d’électricité…' },
    {
      valeur: 'ressources',
      libelle: 'Revenus',
      exemple: 'Talon de paie, relevé d’aide sociale, avis de cotisation…',
    },
    {
      valeur: 'decision_administrative',
      libelle: 'Lettre d’un organisme',
      exemple: 'Décision, avis, convocation…',
    },
    { valeur: 'sante', libelle: 'Santé', exemple: 'Billet du médecin, ordonnance…' },
    { valeur: 'autre', libelle: 'Autre document', exemple: 'Tout autre papier utile.' },
  ];

export function libelleCategoriePortail(c: CategorieDocument): string {
  return CATEGORIES_PORTAIL.find((x) => x.valeur === c)?.libelle ?? 'Document';
}

// ---------------------------------------------------------------------------
// Vérification d'un fichier avant envoi
// ---------------------------------------------------------------------------

export type VerificationFichier = { ok: true; mime: TypeMimeAutorise } | { ok: false; message: string };

/** Type MIME retenu pour un fichier (type déclaré s'il est autorisé, sinon déduit de l'extension). */
export function mimeRetenu(nom: string, type: string): TypeMimeAutorise | null {
  const declare = type.toLowerCase().split(';')[0]?.trim() ?? '';
  if (declare && estMimeAutorise(declare)) return declare as TypeMimeAutorise;
  return mimeDepuisNomFichier(nom);
}

/** Vérifie type, taille et premiers octets (≥ 64 octets, 8 Ko pour le texte). Messages rassurants. */
export function verifierFichier(entree: {
  nom: string;
  type: string;
  taille: number;
  premiersOctets: Uint8Array;
}): VerificationFichier {
  const mime = mimeRetenu(entree.nom, entree.type);
  if (!mime) {
    return {
      ok: false,
      message: 'Ce type de fichier n’est pas accepté. Envoyez une photo, un PDF ou un document Word.',
    };
  }
  if (entree.taille === 0) return { ok: false, message: 'Ce fichier est vide. Choisissez-en un autre.' };
  if (entree.taille > TAILLE_MAX_FICHIER) {
    return {
      ok: false,
      message: 'Ce fichier est trop lourd (15 Mo au maximum). Essayez de prendre une photo à la place.',
    };
  }
  if (!verifierOctetsMagiques(entree.premiersOctets, mime)) {
    return {
      ok: false,
      message:
        'Ce fichier semble abîmé ou ne correspond pas à son type. Choisissez-en un autre ou prenez une photo.',
    };
  }
  return { ok: true, mime };
}

/** Taille lisible (« 1,2 Mo », « 350 Ko »). */
export function tailleLisible(octets: number): string {
  if (octets < 1024) return `${octets} octets`;
  if (octets < 1024 * 1024) return `${Math.round(octets / 1024)} Ko`;
  return `${(octets / (1024 * 1024)).toLocaleString('fr-CA', { maximumFractionDigits: 1 })} Mo`;
}
