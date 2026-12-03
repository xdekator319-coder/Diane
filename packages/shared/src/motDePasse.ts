/**
 * Politique de mot de passe UNIQUE (alignée sur la politique imposée par Firebase Authentication :
 * 12 caractères minimum, au moins une majuscule, une minuscule et un chiffre).
 * Source unique pour l'API (schémas zod) et l'interface (indicateur, formulaires).
 */
import { z } from 'zod';

export const LONGUEUR_MIN_MOT_DE_PASSE = 12;
export const LONGUEUR_MAX_MOT_DE_PASSE = 128;

export type CritereMotDePasse = 'longueur' | 'majuscule' | 'minuscule' | 'chiffre';

export interface RegleMotDePasse {
  id: CritereMotDePasse;
  /** Libellé affiché dans les listes de critères. */
  libelle: string;
  /** Message d'erreur quand le critère n'est pas rempli. */
  message: string;
  test: (motDePasse: string) => boolean;
}

/**
 * Critères, dans l'ordre d'affichage. La longueur est comptée en caractères Unicode (points de code) :
 * toujours ≤ au nombre d'unités UTF-16, donc jamais plus permissive que Firebase.
 */
export const REGLES_MOT_DE_PASSE: readonly RegleMotDePasse[] = [
  {
    id: 'longueur',
    libelle: `Au moins ${LONGUEUR_MIN_MOT_DE_PASSE} caractères`,
    message: `Le mot de passe doit avoir au moins ${LONGUEUR_MIN_MOT_DE_PASSE} caractères.`,
    test: (v) => [...v].length >= LONGUEUR_MIN_MOT_DE_PASSE,
  },
  {
    id: 'majuscule',
    libelle: 'Une lettre majuscule (A, B, C…)',
    message: 'Ajoutez au moins une lettre majuscule.',
    test: (v) => /\p{Lu}/u.test(v),
  },
  {
    id: 'minuscule',
    libelle: 'Une lettre minuscule (a, b, c…)',
    message: 'Ajoutez au moins une lettre minuscule.',
    test: (v) => /\p{Ll}/u.test(v),
  },
  {
    id: 'chiffre',
    libelle: 'Un chiffre (1, 2, 3…)',
    message: 'Ajoutez au moins un chiffre.',
    test: (v) => /\d/.test(v),
  },
];

/** État de chaque critère pour un mot de passe donné. */
export function criteresMotDePasse(motDePasse: string): Record<CritereMotDePasse, boolean> {
  return Object.fromEntries(REGLES_MOT_DE_PASSE.map((r) => [r.id, r.test(motDePasse)])) as Record<
    CritereMotDePasse,
    boolean
  >;
}

/** Le mot de passe respecte-t-il la politique (critères + longueur maximale) ? */
export function motDePasseConforme(motDePasse: string): boolean {
  return (
    motDePasse.length <= LONGUEUR_MAX_MOT_DE_PASSE && REGLES_MOT_DE_PASSE.every((r) => r.test(motDePasse))
  );
}

/** Message d'erreur du premier critère non rempli, ou `null` si le mot de passe est conforme. */
export function messageMotDePasse(motDePasse: string): string | null {
  if (!motDePasse) return 'Choisissez un mot de passe.';
  if (motDePasse.length > LONGUEUR_MAX_MOT_DE_PASSE) {
    return `Le mot de passe ne doit pas dépasser ${LONGUEUR_MAX_MOT_DE_PASSE} caractères.`;
  }
  return REGLES_MOT_DE_PASSE.find((r) => !r.test(motDePasse))?.message ?? null;
}

/** Schéma zod d'un nouveau mot de passe (inscription, changement). */
export const motDePasseSchema = z.string().superRefine((v, ctx) => {
  const message = messageMotDePasse(v);
  if (message) ctx.addIssue({ code: 'custom', message });
});
