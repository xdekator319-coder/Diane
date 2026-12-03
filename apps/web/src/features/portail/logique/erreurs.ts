/**
 * Messages d'erreur du portail, en langage simple et rassurant, avec une piste d'action.
 */
import { ErreurApi } from '@/lib/api';

export type ContexteErreur =
  'inscription' | 'pre_demande' | 'reservation' | 'annulation' | 'envoi_fichier' | 'general';

const MESSAGES: Partial<Record<ContexteErreur, Partial<Record<string, string>>>> = {
  inscription: {
    module_inactif:
      'L’ouverture d’un compte en ligne n’est pas disponible pour le moment. Vous pouvez nous appeler.',
    quota_depasse:
      'Nous avons reçu beaucoup de demandes ce mois-ci et ne pouvons plus en accepter en ligne. Appelez-nous : nous vous aiderons.',
    trop_de_requetes: 'Trop d’essais en peu de temps. Attendez quelques minutes, puis réessayez.',
  },
  pre_demande: {
    module_inactif:
      'Les demandes en ligne viennent d’être fermées. Votre saisie est gardée sur cet appareil le temps de votre visite : appelez-nous pour continuer.',
    quota_depasse:
      'Nous avons reçu beaucoup de demandes ce mois-ci et ne pouvons plus en accepter en ligne. Appelez-nous : nous vous aiderons.',
    conflit: 'Une demande est déjà associée à votre compte. Rechargez la page pour la voir.',
    // N-03 : l'API exige une adresse courriel confirmée avant d'accepter une demande.
    acces_refuse:
      'Confirmez d’abord votre adresse courriel : ouvrez le lien que nous vous avons envoyé, revenez sur cette page, puis envoyez à nouveau. Vos réponses sont gardées.',
  },
  reservation: {
    creneau_indisponible: 'Ce moment vient d’être pris par quelqu’un d’autre. Choisissez-en un autre.',
    module_inactif: 'La prise de rendez-vous en ligne n’est pas disponible pour le moment. Appelez-nous.',
    // N-03 : pré-dossier dont l'adresse n'est pas confirmée, ou dossier qui n'accepte plus de réservation.
    acces_refuse:
      'La réservation en ligne n’est pas possible pour votre dossier pour le moment. Si vous venez de créer votre compte, confirmez d’abord votre adresse courriel, puis réessayez. Sinon, appelez-nous.',
  },
  annulation: {
    module_inactif: 'L’annulation en ligne n’est pas disponible pour le moment. Appelez-nous pour annuler.',
  },
  envoi_fichier: {
    fichier_trop_volumineux:
      'Ce fichier est trop lourd (15 Mo au maximum). Essayez de prendre une photo à la place.',
    type_fichier_refuse:
      'Ce type de fichier n’est pas accepté. Envoyez une photo, un PDF ou un document Word.',
    module_inactif: 'L’envoi de documents en ligne n’est pas disponible pour le moment.',
    // N-11 : dossier clos, refusé ou archivé.
    conflit:
      'Votre dossier n’accepte plus de nouveaux documents en ligne. Appelez-nous si vous devez nous en transmettre un.',
    // N-11 : plafond quotidien de dépôts du dossier.
    quota_depasse:
      'Vous avez envoyé beaucoup de documents aujourd’hui : la limite du jour est atteinte. Réessayez demain, ou appelez-nous si c’est urgent.',
  },
};

const GENERAUX: Partial<Record<string, string>> = {
  hors_ligne: 'Vous n’êtes pas connecté à Internet. Vérifiez votre connexion, puis réessayez.',
  reseau: 'Nous n’arrivons pas à joindre le serveur. Vérifiez votre connexion, puis réessayez.',
  service_indisponible: 'Le service est momentanément indisponible. Réessayez dans quelques minutes.',
  erreur_interne: 'Un problème est survenu de notre côté. Réessayez dans quelques minutes.',
  trop_de_requetes: 'Trop d’essais en peu de temps. Attendez quelques minutes, puis réessayez.',
  non_authentifie: 'Votre session a expiré. Reconnectez-vous, puis réessayez.',
  jeton_invalide: 'Votre session a expiré. Reconnectez-vous, puis réessayez.',
  acces_refuse: 'Cette action n’est pas possible pour le moment.',
};

/** Erreur d'API dont le message est déjà rédigé pour la personne (affiché tel quel, quel que soit le contexte). */
export class ErreurPortail extends ErreurApi {}

/** Message à afficher pour une erreur, selon le contexte. */
export function messageErreurPortail(e: unknown, contexte: ContexteErreur = 'general'): string {
  if (e instanceof ErreurPortail) return e.message;
  if (e instanceof ErreurApi) {
    const specifique = MESSAGES[contexte]?.[e.code];
    if (specifique) return specifique;
    // Les messages « conflit » et « requete_invalide » du serveur sont rédigés pour la personne.
    if (e.code === 'conflit' || e.code === 'requete_invalide') return e.message;
    return GENERAUX[e.code] ?? e.message;
  }
  return 'Un problème est survenu. Vérifiez votre connexion, puis réessayez.';
}
