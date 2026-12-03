/**
 * Schéma du formulaire de note : `noteSaisieSchema` (contrat partagé) avec des messages en français
 * et la contrainte « pas de date dans le futur ».
 */
import { noteSaisieSchema } from '@diane/shared';
import { z } from 'zod';

import { dateNoteValide } from './logique';

export const schemaFormulaireNote = noteSaisieSchema
  .extend({
    date: z.date({ error: 'Indiquez une date et une heure valides.' }),
    dureeMin: z
      .number({ error: 'Indiquez une durée en minutes.' })
      .int('Indiquez un nombre entier de minutes.')
      .min(0, 'La durée ne peut pas être négative.')
      .max(24 * 60, 'La durée ne peut pas dépasser 24 heures.')
      .optional(),
  })
  .refine((v) => dateNoteValide(v.date, Date.now()), {
    path: ['date'],
    message: 'La date de l’intervention ne peut pas être dans le futur.',
  });

export type ValeursFormulaireNote = z.input<typeof schemaFormulaireNote>;
export type NoteValidee = z.output<typeof schemaFormulaireNote>;
