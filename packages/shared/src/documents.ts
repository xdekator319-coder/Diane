/**
 * Pièces justificatives : motif de refus (champ `motifRefus`) et compatibilité en lecture avec l'ancien
 * format, où le motif était placé en tête de la description (« Motif du refus : … » suivi d'une ligne vide).
 */
import type { StatutDocument } from './constantes';

/** Préfixe de l'ancien format (motif dans la description). Lecture seule : n'est plus écrit. */
export const PREFIXE_MOTIF_REFUS_HISTORIQUE = 'Motif du refus : ';

/**
 * Sépare un éventuel motif de refus historique (bloc commençant par le préfixe) du reste de la description.
 * Les textes vides deviennent `null`.
 */
export function separerMotifRefusHistorique(description: string | undefined | null): {
  motif: string | null;
  description: string | null;
} {
  if (!description) return { motif: null, description: null };
  let motif: string | null = null;
  const reste: string[] = [];
  for (const bloc of description.split('\n\n')) {
    if (bloc.startsWith(PREFIXE_MOTIF_REFUS_HISTORIQUE)) {
      motif ??= bloc.slice(PREFIXE_MOTIF_REFUS_HISTORIQUE.length).trim() || null;
    } else {
      reste.push(bloc);
    }
  }
  const suite = reste.join('\n\n').trim();
  return { motif, description: suite || null };
}

interface PieceAvecMotif {
  statut: StatutDocument;
  motifRefus?: string;
  description?: string;
}

/** Motif du refus d'une pièce refusée (champ dédié, sinon ancien format), ou `null`. */
export function motifRefusPiece(piece: PieceAvecMotif): string | null {
  if (piece.statut !== 'refuse') return null;
  const motif = piece.motifRefus?.trim();
  return motif || separerMotifRefusHistorique(piece.description).motif;
}

/** Description à afficher, sans l'éventuel motif de refus historique. */
export function descriptionPiece(piece: Pick<PieceAvecMotif, 'description'>): string | null {
  return separerMotifRefusHistorique(piece.description).description;
}
