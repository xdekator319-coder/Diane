/**
 * Accès au portail depuis la fiche (N-15, R-03, R-07, R-08, T-01, T-03) : conditions, textes, messages
 * d'erreur, confirmation de l'adresse d'un dossier venu du portail, et retrait de l'accès. L'API
 * (`POST /api/portail/acces`, `/acces/adresse`, `/acces/retrait`) refait tous les contrôles. Un compte existant
 * n'est jamais réutilisé : il est supprimé et remplacé par un compte neuf.
 */
import {
  adresseCourrielSchema,
  adressePortailConfirmee,
  LIBELLES_MOYEN_CONFIRMATION_ADRESSE,
  reponseConfirmationAdressePortailSchema,
  reponseRetraitAccesPortailSchema,
  type CanalDossier,
  type MoyenConfirmationAdresse,
  type ReponseRetraitAccesPortail,
  type StatutDossier,
} from '@diane/shared';

import { appelApi, ErreurApi, messageErreurApi } from '@/lib/api';
import { formaterDate, type ValeurDate } from '@/lib/dates';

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

/** Compte rendu d'un retrait de l'accès (T-03 : consentement neutralisé, pièces masquées avec mention). */
export function bilanRetraitAccesPortail(r: ReponseRetraitAccesPortail): string {
  if (!r.retire) return 'Aucun compte du portail n’était lié à ce dossier : rien n’a été modifié.';
  const rdv =
    r.rendezVousAnnules > 0
      ? ` ${r.rendezVousAnnules} rendez-vous réservé(s) en ligne annulé(s), créneau(x) libéré(s).`
      : '';
  const pieces =
    r.piecesMasquees > 0
      ? ` ${r.piecesMasquees} pièce(s) déposée(s) avec ce compte masquée(s) au portail et marquée(s) « provenance non vérifiée ».`
      : '';
  const consentement = r.consentementNeutralise
    ? ' Le consentement saisi en ligne a été remis à « absent », sans partage : recueillez-le auprès de la personne.'
    : '';
  return `Accès au portail retiré : le compte a été supprimé, la personne ne peut plus se connecter.${rdv}${pieces}${consentement}`;
}

/** Message d'un échec du retrait. */
export function messageErreurRetraitAcces(e: unknown): string {
  if (e instanceof ErreurApi) return e.message;
  return 'L’accès n’a pas pu être retiré. Vérifiez votre connexion, puis réessayez.';
}

// ---------------------------------------------------------------------------
// T-01 : adresse d'un dossier venu du portail, à confirmer avec la personne
// ---------------------------------------------------------------------------

/** Longueur maximale de la précision du moyen de confirmation (journalisée). */
export const LONGUEUR_MAX_PRECISION_CONFIRMATION = 300;

/**
 * État de l'adresse pour l'ouverture du portail :
 * - `non_requise` : dossier d'un autre canal (adresse saisie par le personnel), parcours inchangé ;
 * - `a_confirmer` : dossier venu du portail, adresse jamais confirmée ou confirmée pour une autre adresse
 *   (`autreAdresse` : le courriel de la fiche a changé depuis la dernière confirmation) ;
 * - `confirmee` : l'adresse actuelle de la fiche a été confirmée avec la personne.
 * Même règle que l'API (`adressePortailConfirmee`, `@diane/shared`).
 */
/** Date et moyen d'une confirmation enregistrée. */
export interface ResumeConfirmationAdresse {
  confirmeLe: ValeurDate;
  moyen: MoyenConfirmationAdresse;
}

export type EtatAdressePortail =
  | { etat: 'non_requise' }
  | { etat: 'a_confirmer'; autreAdresse: boolean }
  | { etat: 'confirmee'; confirmation: ResumeConfirmationAdresse };

export function etatAdressePortail(
  canal: CanalDossier | null | undefined,
  courrielFiche: string | null | undefined,
  confirmation:
    { courriel?: unknown; confirmeLe?: ValeurDate; moyen?: MoyenConfirmationAdresse } | null | undefined,
): EtatAdressePortail {
  if (canal !== 'portail') return { etat: 'non_requise' };
  if (adressePortailConfirmee(canal, courrielFiche, confirmation) && confirmation?.moyen) {
    return {
      etat: 'confirmee',
      confirmation: { confirmeLe: confirmation.confirmeLe ?? null, moyen: confirmation.moyen },
    };
  }
  return { etat: 'a_confirmer', autreAdresse: typeof confirmation?.courriel === 'string' };
}

/** « Adresse confirmée avec la personne le 4 décembre 2026 (en personne). » */
export function texteAdresseConfirmee(c: ResumeConfirmationAdresse): string {
  const date = formaterDate(c.confirmeLe);
  const moyen = LIBELLES_MOYEN_CONFIRMATION_ADRESSE[c.moyen].toLowerCase();
  return `Adresse confirmée avec la personne${date ? ` le ${date}` : ''} (${moyen}).`;
}

/** Saisie de la confirmation : moyen choisi, précision (obligatoire pour « Autre moyen »), case cochée. */
export interface SaisieConfirmationAdresse {
  moyen: MoyenConfirmationAdresse | null;
  precision: string;
  confirme: boolean;
}

/** Erreurs de la saisie (champ → message) ; objet vide si la saisie est complète. */
export function erreursConfirmationAdresse(
  s: SaisieConfirmationAdresse,
): Partial<Record<'moyen' | 'precision' | 'confirme', string>> {
  const erreurs: Partial<Record<'moyen' | 'precision' | 'confirme', string>> = {};
  if (!s.moyen) erreurs.moyen = 'Choisissez le moyen de confirmation.';
  if (s.moyen === 'autre' && !s.precision.trim()) erreurs.precision = 'Précisez le moyen de confirmation.';
  if (s.precision.trim().length > LONGUEUR_MAX_PRECISION_CONFIRMATION) {
    erreurs.precision = `${LONGUEUR_MAX_PRECISION_CONFIRMATION} caractères au plus.`;
  }
  if (!s.confirme) erreurs.confirme = 'Cochez la case pour attester la confirmation.';
  return erreurs;
}

/** Corps de `POST /api/portail/acces/adresse` (précision envoyée seulement si elle est renseignée). */
export function corpsConfirmationAdresse(
  dossierId: string,
  courriel: string,
  moyen: MoyenConfirmationAdresse,
  precision: string,
): { dossierId: string; courriel: string; moyen: MoyenConfirmationAdresse; precision?: string } {
  const p = precision.trim();
  return { dossierId, courriel, moyen, ...(p ? { precision: p } : {}) };
}

/**
 * Enregistre la confirmation de l'adresse (acte distinct et journalisé par l'API).
 * @throws {ErreurApi}
 */
export async function confirmerAdressePortail(
  corps: ReturnType<typeof corpsConfirmationAdresse>,
): Promise<void> {
  await appelApi('POST', '/portail/acces/adresse', {
    corps,
    schema: reponseConfirmationAdressePortailSchema,
  });
}

/** Message d'un échec de la confirmation de l'adresse. */
export function messageErreurConfirmationAdresse(e: unknown): string {
  if (e instanceof ErreurApi) {
    if (e.code === 'donnees_incoherentes') {
      return 'L’adresse de la fiche a été modifiée entre-temps : rien n’a été confirmé. Fermez cette fenêtre, vérifiez le courriel dans « Identité et coordonnées », puis recommencez.';
    }
    if (e.code === 'conflit') {
      return messageServeurOu(
        e,
        'L’adresse ne peut pas être confirmée dans l’état actuel du dossier (actif ou en attente seulement).',
      );
    }
    return e.message;
  }
  return 'L’adresse n’a pas pu être confirmée. Vérifiez votre connexion, puis réessayez.';
}
