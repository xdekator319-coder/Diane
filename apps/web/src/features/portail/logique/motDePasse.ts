/**
 * Indicateur de robustesse du mot de passe du portail. La politique elle-même (12 caractères minimum,
 * une majuscule, une minuscule, un chiffre — celle de Firebase Authentication) est UNIQUE et vient de
 * `@diane/shared` (`motDePasse.ts`), comme le schéma de l'API (`requeteInscriptionSchema`).
 */
import {
  criteresMotDePasse,
  LONGUEUR_MIN_MOT_DE_PASSE,
  messageMotDePasse,
  REGLES_MOT_DE_PASSE,
  type CritereMotDePasse,
} from '@diane/shared';

export { LONGUEUR_MIN_MOT_DE_PASSE, messageMotDePasse };

export type CriteresMotDePasse = Record<CritereMotDePasse, boolean>;

export type NiveauRobustesse = 0 | 1 | 2 | 3 | 4;

export interface EvaluationMotDePasse {
  criteres: CriteresMotDePasse;
  /** Tous les critères sont remplis. */
  valide: boolean;
  /** 0 (vide) à 4 (très bon). */
  niveau: NiveauRobustesse;
  /** Libellé simple du niveau. */
  libelle: string;
}

/** Libellés des critères, dans l'ordre d'affichage. */
export const LIBELLES_CRITERES: Record<CritereMotDePasse, string> = Object.fromEntries(
  REGLES_MOT_DE_PASSE.map((r) => [r.id, r.libelle]),
) as Record<CritereMotDePasse, string>;

const LIBELLES_NIVEAU: Record<NiveauRobustesse, string> = {
  0: 'Aucun mot de passe',
  1: 'Trop faible',
  2: 'Faible',
  3: 'Correct',
  4: 'Très bon',
};

/** Évalue un mot de passe selon la politique commune. */
export function evaluerMotDePasse(motDePasse: string): EvaluationMotDePasse {
  const criteres = criteresMotDePasse(motDePasse);
  const valide = Object.values(criteres).every(Boolean);
  let niveau: NiveauRobustesse;
  if (motDePasse.length === 0) {
    niveau = 0;
  } else if (!valide) {
    const remplis = Object.values(criteres).filter(Boolean).length;
    niveau = remplis >= 3 ? 2 : 1;
  } else {
    // Valide : « très bon » si plus long ou avec un caractère spécial.
    niveau = [...motDePasse].length >= 16 || /[^\p{L}\d]/u.test(motDePasse) ? 4 : 3;
  }
  return { criteres, valide, niveau, libelle: LIBELLES_NIVEAU[niveau] };
}
