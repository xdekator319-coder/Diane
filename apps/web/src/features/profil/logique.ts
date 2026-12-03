/**
 * Logique PURE du profil : permissions en langage clair et politique de mot de passe.
 */
import {
  LIBELLES_DOMAINE,
  LONGUEUR_MIN_MOT_DE_PASSE,
  motDePasseSchema,
  NIVEAUX_PERMISSION,
  permissionsEffectives,
  REGLES_MOT_DE_PASSE,
  type Acteur,
  type Capacite,
} from '@diane/shared';
import { z } from 'zod';

// ---------------------------------------------------------------------------
// Permissions en langage clair
// ---------------------------------------------------------------------------

export const LIBELLES_CAPACITE: Record<Capacite, string> = {
  'dossier.lireBase': 'Consulter la fiche administrative des dossiers',
  'dossier.creer': 'Créer des dossiers',
  'dossier.modifierBase': 'Modifier l’identité, les coordonnées et le foyer',
  'dossier.piloter': 'Piloter les dossiers (statut, référent, clôture, validation des pré-dossiers)',
  'dossier.lireSensible': 'Consulter les évaluations et l’historique',
  'dossier.ecrireSensible': 'Rédiger les évaluations et l’historique',
  'document.lire': 'Consulter les pièces justificatives',
  'document.ecrire': 'Ajouter et gérer des pièces justificatives',
  'note.lire': 'Lire les notes d’intervention',
  'note.ecrire': 'Rédiger des notes d’intervention',
  'plan.lire': 'Consulter les plans d’accompagnement',
  'plan.ecrire': 'Modifier les objectifs et les étapes des plans',
  'plan.validerBilan': 'Valider les bilans d’évolution',
  'orientation.lire': 'Consulter les orientations vers les partenaires',
  'orientation.ecrire': 'Orienter vers des partenaires',
  'message.lire': 'Lire la messagerie avec les personnes accompagnées',
  'message.ecrire': 'Écrire aux personnes accompagnées',
  'agenda.lire': 'Consulter l’agenda',
  'agenda.ecrire': 'Planifier des rendez-vous',
  'partenaire.lire': 'Consulter l’annuaire des partenaires',
  'partenaire.ecrire': 'Mettre à jour l’annuaire des partenaires',
  'tache.lire': 'Consulter vos tâches et missions',
  'tache.creer': 'Créer et assigner des tâches',
  'tache.assignerDossiers': 'Attribuer des dossiers et piloter les suivis',
  'stats.perimetre': 'Consulter les statistiques de votre périmètre',
  'stats.global': 'Consulter les statistiques globales anonymisées',
  'stats.export': 'Exporter les rapports statistiques (PDF, Excel, CSV)',
  'admin.utilisateurs': 'Gérer les comptes et les droits',
  'admin.config': 'Configurer l’application',
  'admin.audit': 'Consulter le journal d’audit',
  'admin.basculePortail': 'Activer ou désactiver les modules du portail',
  'admin.effacement': 'Exercer les droits d’accès et d’effacement (conformité)',
  'portail.acces': 'Accéder au portail des personnes accompagnées',
  'ari.utiliser': 'Utiliser l’assistante Ari',
};

export const GROUPES_CAPACITES: { titre: string; capacites: readonly Capacite[] }[] = [
  {
    titre: 'Dossiers',
    capacites: [
      'dossier.lireBase',
      'dossier.creer',
      'dossier.modifierBase',
      'dossier.piloter',
      'dossier.lireSensible',
      'dossier.ecrireSensible',
      'document.lire',
      'document.ecrire',
    ],
  },
  {
    titre: 'Suivi et accompagnement',
    capacites: [
      'note.lire',
      'note.ecrire',
      'plan.lire',
      'plan.ecrire',
      'plan.validerBilan',
      'orientation.lire',
      'orientation.ecrire',
      'message.lire',
      'message.ecrire',
    ],
  },
  {
    titre: 'Organisation',
    capacites: [
      'agenda.lire',
      'agenda.ecrire',
      'partenaire.lire',
      'partenaire.ecrire',
      'tache.lire',
      'tache.creer',
      'tache.assignerDossiers',
      'ari.utiliser',
    ],
  },
  { titre: 'Statistiques', capacites: ['stats.perimetre', 'stats.global', 'stats.export'] },
  {
    titre: 'Administration',
    capacites: [
      'admin.utilisateurs',
      'admin.config',
      'admin.audit',
      'admin.basculePortail',
      'admin.effacement',
    ],
  },
];

export interface GroupePermissions {
  titre: string;
  accordees: string[];
}

/** Capacités accordées, regroupées et formulées en langage clair (groupes vides omis). */
export function resumeCapacites(peut: (c: Capacite) => boolean): GroupePermissions[] {
  return GROUPES_CAPACITES.map((g) => ({
    titre: g.titre,
    accordees: g.capacites.filter((c) => peut(c)).map((c) => LIBELLES_CAPACITE[c]),
  })).filter((g) => g.accordees.length > 0);
}

export interface NiveauPermission {
  domaine: string;
  niveau: string;
}

/** Matrice granulaire d'un administrateur (libellés des niveaux) ; vide pour les autres rôles. */
export function niveauxPermissions(acteur: Acteur): NiveauPermission[] {
  if (acteur.role !== 'admin') return [];
  const p = permissionsEffectives(acteur);
  const cles = ['dossiers', 'notes', 'plans', 'assignations', 'statistiques', 'basculePortail'] as const;
  return cles.map((cle) => {
    const def = NIVEAUX_PERMISSION[cle];
    const valeur = p[cle];
    const niveau = (def.niveaux as readonly { valeur: number | boolean; libelle: string }[]).find(
      (n) => n.valeur === valeur,
    );
    return { domaine: def.libelle, niveau: niveau?.libelle ?? String(valeur) };
  });
}

/** Pôles en clair. */
export function libellesPoles(acteur: Acteur): string[] {
  return (acteur.poles ?? []).map((d) => LIBELLES_DOMAINE[d]);
}

// ---------------------------------------------------------------------------
// Politique de mot de passe (12 caractères min., majuscule, minuscule, chiffre)
// ---------------------------------------------------------------------------

/** Politique unique, partagée avec l'API et le portail (`@diane/shared`, `motDePasse.ts`). */
export { LONGUEUR_MIN_MOT_DE_PASSE, REGLES_MOT_DE_PASSE };

export const changementMotDePasseSchema = z
  .object({
    actuel: z.string().min(1, 'Saisissez votre mot de passe actuel.'),
    nouveau: motDePasseSchema,
    confirmation: z.string(),
  })
  .refine((v) => v.nouveau === v.confirmation, {
    path: ['confirmation'],
    message: 'La confirmation ne correspond pas au nouveau mot de passe.',
  })
  .refine((v) => v.nouveau !== v.actuel, {
    path: ['nouveau'],
    message: 'Le nouveau mot de passe doit être différent de l’actuel.',
  });

export type ChangementMotDePasse = z.infer<typeof changementMotDePasseSchema>;
