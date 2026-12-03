/**
 * Schéma commun des formulaires de pièce (ajout d'un ou plusieurs fichiers, demande, modification).
 * Contraintes alignées sur les règles Firestore (`nom` ≤ 200, `description` ≤ 2 000, date civile).
 */
import { CATEGORIES_DOCUMENT, dateCivileSchema, LONGUEUR_MAX_MOTIF_REFUS } from '@diane/shared';
import { z } from 'zod';

export const champNomPiece = z
  .string()
  .trim()
  .min(1, 'Indiquez un nom pour la pièce.')
  .max(200, 'Le nom ne peut pas dépasser 200 caractères.');

export const schemaFormulairePiece = z.object({
  /** Une entrée par pièce (un seul élément pour une demande ou une modification). */
  pieces: z.array(z.object({ nom: champNomPiece })).min(1, 'Ajoutez au moins un fichier.'),
  categorie: z.enum(CATEGORIES_DOCUMENT, { error: 'Choisissez une catégorie.' }),
  description: z.string().trim().max(2000, 'La note ne peut pas dépasser 2 000 caractères.'),
  dateExpiration: dateCivileSchema.optional(),
  visiblePortail: z.boolean(),
});

export type ValeursFormulairePiece = z.input<typeof schemaFormulairePiece>;
export type PieceValidee = z.output<typeof schemaFormulairePiece>;

/** Motif de refus : obligatoire, il est communiqué à la personne. */
export const schemaRefus = z.object({
  motif: z
    .string()
    .trim()
    .min(3, 'Expliquez brièvement le motif du refus.')
    .max(LONGUEUR_MAX_MOTIF_REFUS, `Le motif ne peut pas dépasser ${LONGUEUR_MAX_MOTIF_REFUS} caractères.`),
});
export type ValeursRefus = z.input<typeof schemaRefus>;
