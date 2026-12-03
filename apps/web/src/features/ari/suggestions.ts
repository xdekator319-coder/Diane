/**
 * Suggestions de départ de la bulle Ari, par audience (exemples fictifs ; l'utilisateur complète avant d'envoyer).
 */
import type { AudienceAri, FonctionAri } from '@diane/shared';

export interface SuggestionAri {
  fonction: FonctionAri;
  libelle: string;
  /** Texte pré-rempli dans la zone de saisie (jamais envoyé sans action de l'utilisateur). */
  texte: string;
}

export const SUGGESTIONS_ARI: Record<AudienceAri, readonly SuggestionAri[]> = {
  beneficiaires: [
    {
      fonction: 'comprendre_parcours',
      libelle: 'Expliquer un courrier ou un mot',
      texte: 'Pouvez-vous m’expliquer en mots simples ce courrier (ou ce mot) : ',
    },
    {
      fonction: 'comprendre_parcours',
      libelle: 'Comment fonctionne le portail ?',
      texte: 'Comment fonctionne le portail et que puis-je y faire ?',
    },
    {
      fonction: 'preparer_rdv',
      libelle: 'Préparer mon rendez-vous',
      texte: 'Aidez-moi à préparer mon prochain rendez-vous. Je veux parler de : ',
    },
    {
      fonction: 'pieces_a_fournir',
      libelle: 'Quels documents apporter ?',
      texte: 'Quels documents dois-je généralement préparer pour : ',
    },
    {
      fonction: 'rediger_message',
      libelle: 'Écrire à mon intervenant·e',
      texte: 'Aidez-moi à écrire un message poli à mon intervenant·e pour lui dire que : ',
    },
  ],
  intervenants: [
    {
      fonction: 'structurer_note',
      libelle: 'Structurer une note dictée',
      texte: 'Structure cette note de suivi (faits, propos rapportés, actions, suites) :\n',
    },
    {
      fonction: 'suggerer_plan',
      libelle: 'Objectifs SMART',
      texte: 'Propose 2 ou 3 objectifs SMART avec leurs étapes pour une personne dont les besoins sont : ',
    },
    {
      fonction: 'fiche_liaison',
      libelle: 'Brouillon de fiche de liaison',
      texte:
        'Rédige un brouillon de fiche de liaison vers un organisme de type ____ pour le motif suivant : ',
    },
    {
      fonction: 'partenaires_pertinents',
      libelle: 'Types de ressources pertinentes',
      texte: 'Quels types de ressources communautaires seraient pertinents pour ces besoins : ',
    },
    { fonction: 'traduire', libelle: 'Traduire un message', texte: 'Traduis en anglais, simplement :\n' },
  ],
  administration: [
    {
      fonction: 'commenter_statistiques',
      libelle: 'Lire des statistiques',
      texte: 'Aide-moi à interpréter ces statistiques agrégées :\n',
    },
    {
      fonction: 'bilan_activite',
      libelle: 'Brouillon de bilan',
      texte: 'Rédige un plan de bilan d’activité annuel à partir de ces chiffres :\n',
    },
    {
      fonction: 'aide_parametrage',
      libelle: 'Que voit ce profil ?',
      texte: 'Que peut voir et faire un administrateur avec le préréglage « Logistique / pôle » ?',
    },
  ],
  benevoles: [
    {
      fonction: 'aide_mission',
      libelle: 'Préparer une distribution',
      texte:
        'Quelles sont les bonnes pratiques pour accueillir les personnes lors d’une distribution alimentaire ?',
    },
    {
      fonction: 'aide_mission',
      libelle: 'Accueillir une personne en colère',
      texte: 'Comment accueillir calmement une personne en colère à l’accueil ?',
    },
  ],
};
