/**
 * Accès au portail depuis la fiche (N-15, R-03, R-07, R-08) : conditions, textes, messages d'erreur, et
 * retrait de l'accès. L'API (`POST /api/portail/acces`, `POST /api/portail/acces/retrait`) refait tous les
 * contrôles. Un compte existant n'est jamais réutilisé : il est supprimé et remplacé par un compte neuf.
 */
import {
  adresseCourrielSchema,
  reponseRetraitAccesPortailSchema,
  type ReponseRetraitAccesPortail,
  type StatutDossier,
} from '@diane/shared';

import { appelApi, ErreurApi, messageErreurApi } from '@/lib/api';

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

/** Message du serveur s'il est explicite, sinon `repli`. */
function messageServeurOu(e: ErreurApi, repli: string): string {
  return e.message && e.message !== messageErreurApi(e.code) ? e.message : repli;
}

/** Message affiché quand l'API refuse l'ouverture de l'accès. */
export function messageErreurAccesPortail(e: unknown): string {
  if (e instanceof ErreurApi) {
    if (e.code === 'donnees_incoherentes') {
      return 'L’adresse ne correspond plus à celle de la fiche (elle a peut-être été modifiée entre-temps). Fermez cette fenêtre, vérifiez le courriel dans « Identité et coordonnées », puis réessayez.';
    }
    // 409 : le serveur dit pourquoi (compte du personnel, pré-dossier en attente lié à ce compte, compte lié à
    // un autre dossier, dossier déjà lié à un autre compte, modification concurrente).
    if (e.code === 'conflit') {
      return messageServeurOu(e, 'L’accès ne peut pas être créé dans l’état actuel du dossier ou du compte.');
    }
    // 503 : le compte existant n'a pas pu être supprimé ; aucun compte n'a été ouvert.
    if (e.code === 'service_indisponible') {
      return messageServeurOu(
        e,
        'Le service est momentanément indisponible : aucun compte n’a été ouvert. Réessayez dans quelques instants.',
      );
    }
    return e.message;
  }
  return 'L’accès n’a pas pu être créé. Vérifiez votre connexion, puis réessayez.';
}

/** Compte rendu affiché après l'ouverture de l'accès. */
export function bilanAccesPortail(
  r: { existant: boolean; compteRemplace?: boolean; courrielEnvoye: boolean },
  courriel: string,
): string {
  if (r.existant) {
    return r.courrielEnvoye
      ? `Ce dossier était déjà lié au compte du portail de l’adresse ${courriel} : l’invitation a été renvoyée à cette adresse.`
      : `Ce dossier était déjà lié au compte du portail de l’adresse ${courriel}. Aucun courriel n’a été envoyé.`;
  }
  const lien = r.courrielEnvoye
    ? `Un lien pour définir le mot de passe a été envoyé à ${courriel}.`
    : 'Aucun lien n’a été envoyé par courriel.';
  if (r.compteRemplace) {
    return `Un compte créé en ligne existait déjà à l’adresse ${courriel} : il a été supprimé et remplacé par un compte neuf, lié au dossier. ${lien}`;
  }
  return r.courrielEnvoye
    ? `Le compte a été créé. ${lien}`
    : 'Le compte a été créé. Aucun lien n’a été envoyé : envoyez l’invitation plus tard depuis la gestion des comptes.';
}

/**
 * Retrait de l'accès au portail (`POST /api/portail/acces/retrait`) : le compte lié est supprimé, la personne
 * ne peut plus se connecter. Idempotent (`retire: false` si aucun compte n'était lié).
 * @throws {ErreurApi}
 */
export function retirerAccesPortail(dossierId: string): Promise<ReponseRetraitAccesPortail> {
  return appelApi('POST', '/portail/acces/retrait', {
    corps: { dossierId },
    schema: reponseRetraitAccesPortailSchema,
  });
}

/** Compte rendu d'un retrait de l'accès. */
export function bilanRetraitAccesPortail(r: ReponseRetraitAccesPortail): string {
  if (!r.retire) return 'Aucun compte du portail n’était lié à ce dossier : rien n’a été modifié.';
  const rdv =
    r.rendezVousAnnules > 0
      ? ` ${r.rendezVousAnnules} rendez-vous réservé(s) en ligne annulé(s), créneau(x) libéré(s).`
      : '';
  return `Accès au portail retiré : le compte a été supprimé, la personne ne peut plus se connecter.${rdv}`;
}

/** Message d'un échec du retrait. */
export function messageErreurRetraitAcces(e: unknown): string {
  if (e instanceof ErreurApi) return e.message;
  return 'L’accès n’a pas pu être retiré. Vérifiez votre connexion, puis réessayez.';
}
