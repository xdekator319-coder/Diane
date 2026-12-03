import type { DomaineEvaluation } from '@diane/shared';

/**
 * Besoins fréquents proposés en suggestions cliquables dans la grille d'évaluation (§3.3).
 * La saisie libre reste toujours possible.
 */
export const SUGGESTIONS_BESOINS: Record<DomaineEvaluation, readonly string[]> = {
  logement: [
    'Hébergement d’urgence',
    'Recherche de logement',
    'Risque d’expulsion',
    'Logement insalubre ou inadapté',
    'Aide au paiement du loyer',
    'Demande de logement social',
  ],
  alimentation: [
    'Dépannage alimentaire',
    'Accès à une banque alimentaire',
    'Repas communautaires',
    'Besoins alimentaires particuliers',
  ],
  finances_droits: [
    'Ouverture de droits (prestations)',
    'Accompagnement budgétaire',
    'Endettement',
    'Aide financière ponctuelle',
    'Déclaration de revenus',
    'Pièces d’identité à renouveler',
  ],
  emploi_formation: [
    'Recherche d’emploi',
    'Formation ou remise à niveau',
    'Francisation',
    'Mobilité (transport)',
    'Garde d’enfants',
  ],
  sante_psychosocial: [
    'Isolement social',
    'Soutien psychologique',
    'Accès à un médecin de famille',
    'Dépendances',
    'Soutien à la parentalité',
    'Médiation familiale',
    'Violence conjugale ou familiale',
  ],
};
