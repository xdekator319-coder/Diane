/**
 * Ouverture de l'accès au portail depuis la fiche (N-15, N-01) : conditions, textes et messages
 * d'erreur. L'API (`POST /api/portail/acces`) refait tous les contrôles.
 */
import { adresseCourrielSchema, type StatutDossier } from '@diane/shared';

import { ErreurApi } from '@/lib/api';

/** Statuts pour lesquels l'API accepte d'ouvrir le portail (miroir de `STATUTS_ACCES_PORTAIL` côté API). */
export const STATUTS_ACCES_PORTAIL: readonly StatutDossier[] = ['actif', 'en_attente'];

export function statutPermetAccesPortail(statut: StatutDossier): boolean {
  return STATUTS_ACCES_PORTAIL.includes(statut);
}

/**
 * Adresse utilisable pour le portail : toujours celle de la fiche (l'API refuse toute autre adresse).
 * `null` si la fiche n'a pas d'adresse valide.
 */
export function courrielAccesPortail(courrielFiche: string | null | undefined): string | null {
  const r = adresseCourrielSchema.safeParse(courrielFiche ?? '');
  return r.success ? r.data : null;
}

/** Message affiché quand l'API refuse l'ouverture de l'accès. */
export function messageErreurAccesPortail(e: unknown): string {
  if (e instanceof ErreurApi) {
    if (e.code === 'donnees_incoherentes') {
      return 'L’adresse ne correspond plus à celle de la fiche (elle a peut-être été modifiée entre-temps). Fermez cette fenêtre, vérifiez le courriel dans « Identité et coordonnées », puis réessayez.';
    }
    // Les conflits (dossier fermé, déjà lié, compte du personnel, adresse non confirmée…) portent un
    // message explicite du serveur, comme les autres refus.
    return e.message;
  }
  return 'L’accès n’a pas pu être créé. Vérifiez votre connexion, puis réessayez.';
}

/** Compte rendu affiché après l'ouverture de l'accès. */
export function bilanAccesPortail(
  r: { existant: boolean; courrielEnvoye: boolean },
  courriel: string,
): string {
  if (r.existant) {
    const lien = r.courrielEnvoye
      ? 'un lien pour définir un nouveau mot de passe a été envoyé à cette adresse'
      : 'un lien pour définir un nouveau mot de passe est affiché ci-dessous';
    return `Un compte existait déjà à l’adresse ${courriel} : il est maintenant rattaché au dossier. Son mot de passe a été remplacé, ses sessions ouvertes ont été fermées, et ${lien}.`;
  }
  return r.courrielEnvoye
    ? `Le compte a été créé. Un lien pour définir le mot de passe a été envoyé à ${courriel}.`
    : 'Le compte a été créé. Aucun lien n’a été envoyé : envoyez l’invitation plus tard depuis la gestion des comptes.';
}
