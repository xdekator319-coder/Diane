/**
 * Moteur de permissions partagé (docs/ARCHITECTURE.md §3.2 et §3.3).
 *
 * `peut(acteur, capacite, contexte?)` est une fonction PURE qui encode la matrice d'accès.
 * L'UI s'en sert pour afficher/masquer ; les règles Firestore et l'API revérifient toujours.
 *
 * Sémantique du contexte :
 * - avec le contexte pertinent (dossier, note, document, tâche…), la réponse est exacte pour cet objet ;
 * - SANS contexte, la réponse vaut « en général » (navigation, menus) : vrai si l'acteur dispose de la
 *   capacité au moins sur les objets dont il a la charge (p. ex. un intervenant sur les dossiers de son équipe).
 *   Exception : les capacités d'un bénéficiaire portant sur SON dossier ou SES rendez-vous exigent toujours le
 *   contexte (`dossier` / `rendezVous`) — sans contexte, la réponse est `false`.
 */
import {
  AUDIENCE_ARI_PAR_ROLE,
  DEFAUT_CONFIG_ARI,
  DEFAUT_CONFIG_PORTAIL,
  DEFAUT_CONFIG_SECURITE,
  DELAI_MODIFICATION_NOTE_HEURES,
  PERMISSIONS_AUCUNES,
  PERMISSIONS_MAXIMALES,
  PERMISSIONS_NIVEAU_MAX,
  ROLES_PERSONNEL,
  type AudienceAri,
  type ConfidentialiteNote,
  type Domaine,
  type ModulePortail,
  type Role,
  type RolePersonnel,
  type SensibiliteDocument,
} from './constantes';
import type { Horodatage, Permissions } from './types';

export type { Role, Permissions };

export const CAPACITES = [
  'dossier.lireBase',
  'dossier.creer',
  'dossier.modifierBase',
  'dossier.piloter',
  'dossier.lireSensible',
  'dossier.ecrireSensible',
  'document.lire',
  'document.ecrire',
  'note.lire',
  'note.ecrire',
  'plan.lire',
  'plan.ecrire',
  'plan.validerBilan',
  'orientation.lire',
  'orientation.ecrire',
  'message.lire',
  'message.ecrire',
  'agenda.lire',
  'agenda.ecrire',
  'partenaire.lire',
  'partenaire.ecrire',
  'tache.lire',
  'tache.creer',
  'tache.assignerDossiers',
  'stats.perimetre',
  'stats.global',
  'stats.export',
  'admin.utilisateurs',
  'admin.config',
  'admin.audit',
  'admin.basculePortail',
  'admin.effacement',
  'portail.acces',
  'ari.utiliser',
] as const;
export type Capacite = (typeof CAPACITES)[number];

/** Utilisateur qui agit. */
export interface Acteur {
  uid: string;
  role: Role;
  actif: boolean;
  permissions?: Permissions | null;
  poles?: readonly Domaine[] | null;
}

/** Aspects du pilotage d'un dossier (`dossier.piloter`). */
export type AspectPilotage = 'statut' | 'referent' | 'cloture' | 'validation_pre_dossier';

type InstantComparable = Date | number | Horodatage;

/** Contexte facultatif de l'évaluation d'une capacité. */
export interface ContextePermission {
  dossier?: { equipeIds: readonly string[]; beneficiaireUid: string | null };
  /** Note existante (lecture, ou modification si `note.ecrire`). Absente pour une création. */
  note?: {
    confidentialite: ConfidentialiteNote;
    cercle: readonly string[];
    auteurId: string;
    /** Date de création (pour la fenêtre de modification de 24 h). */
    creeLe?: InstantComparable | null;
  };
  document?: { sensibilite: SensibiliteDocument; visiblePortail?: boolean; origine?: 'equipe' | 'portail' };
  /** Objectif ou étape du plan (partage avec le bénéficiaire). */
  plan?: { partageBeneficiaire: boolean };
  tache?: { assigneIds: readonly string[]; creePar?: string; pole?: Domaine | null };
  rendezVous?: { beneficiaireUid: string | null };
  /** Pour `dossier.piloter` : aspect précis visé. */
  pilotage?: AspectPilotage;
  /** Pour `stats.perimetre` : pôle consulté, ou intervenant dont on lit les statistiques. */
  stats?: { domaine?: Domaine; intervenantUid?: string };
  /** Configuration en vigueur (valeurs par défaut du contrat si absente). */
  config?: {
    securite?: { partageEquipeBase: boolean };
    portail?: { modules: Partial<Record<ModulePortail, { actif: boolean }>> };
    ari?: { actif: boolean; audiences: Record<AudienceAri, boolean> };
  };
  /** Instant de référence (fenêtre de modification des notes). Défaut : maintenant. */
  maintenant?: InstantComparable;
}

// ---------------------------------------------------------------------------
// Utilitaires
// ---------------------------------------------------------------------------

/** Personnel = tous les rôles sauf `beneficiaire`. */
export function estPersonnel(role: Role): role is RolePersonnel {
  return (ROLES_PERSONNEL as readonly string[]).includes(role);
}

function borner(v: unknown, max: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(max, Math.trunc(v)));
}

/**
 * Permissions effectives : maximales pour le superadmin, celles du document (bornées) pour un admin,
 * aucune pour les autres rôles (leurs droits découlent du rôle, pas de la matrice granulaire).
 * Un compte inactif n'a aucune permission.
 */
export function permissionsEffectives(acteur: Acteur): Permissions {
  if (!acteur.actif) return { ...PERMISSIONS_AUCUNES };
  if (acteur.role === 'superadmin') return { ...PERMISSIONS_MAXIMALES };
  if (acteur.role !== 'admin' || !acteur.permissions) return { ...PERMISSIONS_AUCUNES };
  const p = acteur.permissions;
  return {
    dossiers: borner(p.dossiers, PERMISSIONS_NIVEAU_MAX.dossiers) as Permissions['dossiers'],
    notes: borner(p.notes, PERMISSIONS_NIVEAU_MAX.notes) as Permissions['notes'],
    plans: borner(p.plans, PERMISSIONS_NIVEAU_MAX.plans) as Permissions['plans'],
    assignations: borner(p.assignations, PERMISSIONS_NIVEAU_MAX.assignations) as Permissions['assignations'],
    statistiques: borner(p.statistiques, PERMISSIONS_NIVEAU_MAX.statistiques) as Permissions['statistiques'],
    basculePortail: p.basculePortail === true,
  };
}

/**
 * S-07 : l'acteur peut-il lire TOUT l'agenda (requête `rendezVous` sans filtre) ? Superadmin, accueil,
 * admin `dossiers ≥ 1`, intervenant si `partageEquipeBase`. Sinon, les requêtes doivent être filtrées par
 * `intervenantIds array-contains uid` (ou par `dossierId` d'un dossier de son équipe) — firebase/REQUETES.md.
 */
export function lectureAgendaComplete(
  acteur: Acteur,
  config?: { securite?: { partageEquipeBase?: boolean } },
): boolean {
  if (!acteur.actif) return false;
  if (acteur.role === 'superadmin' || acteur.role === 'accueil') return true;
  if (acteur.role === 'admin') return permissionsEffectives(acteur).dossiers >= 1;
  if (acteur.role === 'intervenant') {
    return config?.securite?.partageEquipeBase ?? DEFAUT_CONFIG_SECURITE.partageEquipeBase;
  }
  return false;
}

/** Convertit un instant (Date, millisecondes ou Horodatage) en millisecondes. */
export function enMillisecondes(v: InstantComparable): number {
  if (v instanceof Date) return v.getTime();
  if (typeof v === 'number') return v;
  return v.seconds * 1000 + Math.floor(v.nanoseconds / 1e6);
}

/** Libellés de chaque niveau des permissions granulaires (éditeur de matrice). */
export const NIVEAUX_PERMISSION = {
  dossiers: {
    libelle: 'Création et gestion de dossier',
    niveaux: [
      { valeur: 0, libelle: 'Désactivé' },
      { valeur: 1, libelle: 'Fiche administrative seule' },
      {
        valeur: 2,
        libelle: 'Dossier complet (évaluations, pièces sensibles, validation des pré-demandes, clôture)',
      },
    ],
  },
  notes: {
    libelle: 'Notes d’intervention et notes confidentielles',
    niveaux: [
      { valeur: 0, libelle: 'Masqué (aucun accès)' },
      { valeur: 1, libelle: 'Lecture des notes d’équipe' },
      { valeur: 2, libelle: 'Lecture et écriture des notes d’équipe' },
      { valeur: 3, libelle: 'Accès complet, y compris les notes confidentielles' },
    ],
  },
  plans: {
    libelle: 'Plans d’accompagnement',
    niveaux: [
      { valeur: 0, libelle: 'Masqué' },
      { valeur: 1, libelle: 'Lecture seule' },
      { valeur: 2, libelle: 'Création et modification des objectifs et étapes' },
      { valeur: 3, libelle: 'Création, modification et validation des bilans d’évolution' },
    ],
  },
  assignations: {
    libelle: 'Assignations et organisation des suivis',
    niveaux: [
      { valeur: 0, libelle: 'Désactivé' },
      { valeur: 1, libelle: 'Tâches ponctuelles (bénévoles, logistique de son pôle)' },
      {
        valeur: 2,
        libelle: 'Attribution des dossiers, pilotage complet des suivis et orientations partenaires',
      },
    ],
  },
  statistiques: {
    libelle: 'Statistiques, rapports et exports',
    niveaux: [
      { valeur: 0, libelle: 'Masqué' },
      { valeur: 1, libelle: 'Tableaux de bord de son périmètre (pôles)' },
      { valeur: 2, libelle: 'Statistiques globales anonymisées' },
      { valeur: 3, libelle: 'Exports complets (PDF, Excel/CSV)' },
    ],
  },
  basculePortail: {
    libelle: 'Basculement des modules du portail',
    niveaux: [
      { valeur: false, libelle: 'Non autorisé' },
      { valeur: true, libelle: 'Peut activer ou désactiver les modules du portail' },
    ],
  },
} as const;

// ---------------------------------------------------------------------------
// Moteur
// ---------------------------------------------------------------------------

/**
 * Indique si `acteur` peut exercer `capacite` (dans `contexte`).
 * Compte inactif → toujours `false`. Superadmin → toujours `true`, sauf `portail.acces`.
 */
export function peut(acteur: Acteur, capacite: Capacite, contexte: ContextePermission = {}): boolean {
  if (!acteur.actif) return false;
  if (acteur.role === 'superadmin') return capacite !== 'portail.acces';

  const { role, uid } = acteur;
  const p = permissionsEffectives(acteur);
  const ctx = contexte;
  const dossier = ctx.dossier;

  /** L'acteur fait partie de l'équipe du dossier (vrai a priori si aucun dossier n'est précisé). */
  const equipe = dossier ? dossier.equipeIds.includes(uid) : true;
  /** Le bénéficiaire est propriétaire du dossier (exige le contexte). */
  const proprietaire = role === 'beneficiaire' && !!dossier && dossier.beneficiaireUid === uid;
  const partageEquipeBase =
    ctx.config?.securite?.partageEquipeBase ?? DEFAUT_CONFIG_SECURITE.partageEquipeBase;
  const moduleActif = (m: ModulePortail): boolean =>
    ctx.config?.portail?.modules[m]?.actif ?? DEFAUT_CONFIG_PORTAIL.modules[m].actif;

  // --- Briques de la matrice ---------------------------------------------
  const lireBase = (): boolean => {
    switch (role) {
      case 'admin':
        return p.dossiers >= 1;
      case 'intervenant':
        return partageEquipeBase || equipe;
      case 'accueil':
        return true;
      case 'beneficiaire':
        return proprietaire;
      default:
        return false;
    }
  };
  const modifierBase = (): boolean => {
    switch (role) {
      case 'admin':
        return p.dossiers >= 1;
      case 'intervenant':
        return equipe;
      case 'accueil':
        return true; // limité à identité, coordonnées, foyer, référent, validation du pré-dossier
      default:
        return false;
    }
  };
  const sensible = (): boolean => {
    if (role === 'admin') return p.dossiers >= 2;
    if (role === 'intervenant') return equipe;
    return false;
  };

  switch (capacite) {
    // --- Dossier -----------------------------------------------------------
    case 'dossier.lireBase':
      return lireBase();

    case 'dossier.creer':
      return (role === 'admin' && p.dossiers >= 1) || role === 'intervenant' || role === 'accueil';

    case 'dossier.modifierBase':
      return modifierBase();

    case 'dossier.piloter': {
      if (role === 'admin') return p.dossiers >= 2 || p.assignations >= 2;
      if (role === 'intervenant') return equipe;
      if (role === 'accueil') return ctx.pilotage === 'referent' || ctx.pilotage === 'validation_pre_dossier';
      return false;
    }

    case 'dossier.lireSensible':
    case 'dossier.ecrireSensible':
      return sensible();

    // --- Documents ---------------------------------------------------------
    case 'document.lire': {
      if (role === 'beneficiaire') return proprietaire && ctx.document?.visiblePortail === true;
      if (!ctx.document) return lireBase();
      return ctx.document.sensibilite === 'administratif' ? lireBase() : sensible();
    }

    case 'document.ecrire': {
      if (role === 'beneficiaire') {
        return (
          proprietaire && moduleActif('depotPieces') && (ctx.document?.origine ?? 'portail') === 'portail'
        );
      }
      if (!ctx.document) return modifierBase();
      return ctx.document.sensibilite === 'administratif' ? modifierBase() : sensible();
    }

    // --- Notes -------------------------------------------------------------
    case 'note.lire': {
      const note = ctx.note;
      if (role === 'beneficiaire' || role === 'benevole') return false;
      if (note?.confidentialite === 'confidentielle') {
        // Le cercle n'ouvre l'accès qu'aux profils cliniques (jamais à l'accueil) — aligné sur les règles Firestore.
        // S-08 : l'intervenant du cercle doit aussi être de l'équipe actuelle du dossier. Sortir de l'équipe
        // révoque l'accès, y compris à ses propres notes : l'auteur n'a plus d'exception (règles Firestore).
        if (note.cercle.includes(uid)) {
          if (role === 'intervenant') return equipe;
          return role === 'admin' && p.notes >= 1;
        }
        return role === 'admin' && p.notes === 3;
      }
      if (role === 'admin') return p.notes >= 1;
      if (role === 'intervenant') return equipe;
      return false;
    }

    case 'note.ecrire': {
      if (role === 'beneficiaire' || role === 'benevole') return false;
      const note = ctx.note;
      if (note) {
        // Modification d'une note existante : l'auteur seul, toujours habilité à écrire, strictement moins de
        // DELAI_MODIFICATION_NOTE_HEURES après la création (Q-26 : même borne que les règles Firestore).
        if (note.auteurId !== uid) return false;
        if (role === 'admin' ? p.notes < 2 : !(role === 'intervenant' && equipe)) return false;
        if (note.creeLe == null) return true;
        const maintenant = enMillisecondes(ctx.maintenant ?? Date.now());
        return maintenant - enMillisecondes(note.creeLe) < DELAI_MODIFICATION_NOTE_HEURES * 3600 * 1000;
      }
      if (role === 'admin') return p.notes >= 2;
      if (role === 'intervenant') return equipe;
      return false;
    }

    // --- Plan d'accompagnement ----------------------------------------------
    case 'plan.lire': {
      if (role === 'admin') return p.plans >= 1;
      if (role === 'intervenant') return equipe;
      if (role === 'beneficiaire') {
        return proprietaire && ctx.plan?.partageBeneficiaire === true && moduleActif('planPartage');
      }
      return false;
    }

    case 'plan.ecrire':
      if (role === 'admin') return p.plans >= 2;
      return role === 'intervenant' && equipe;

    case 'plan.validerBilan':
      if (role === 'admin') return p.plans >= 3 && p.dossiers >= 2;
      return role === 'intervenant' && equipe;

    // --- Orientations ------------------------------------------------------
    case 'orientation.lire':
    case 'orientation.ecrire':
      if (role === 'admin') return p.assignations >= 2 || p.dossiers >= 2;
      return role === 'intervenant' && equipe;

    // --- Messagerie --------------------------------------------------------
    case 'message.lire':
    case 'message.ecrire':
      if (role === 'admin') return p.dossiers >= 2;
      if (role === 'intervenant') return equipe;
      if (role === 'beneficiaire') return proprietaire && moduleActif('messagerie');
      return false;

    // --- Agenda ------------------------------------------------------------
    case 'agenda.lire':
      if (role === 'admin' || role === 'intervenant' || role === 'accueil') return true;
      if (role === 'beneficiaire') return !!ctx.rendezVous && ctx.rendezVous.beneficiaireUid === uid;
      return false;

    case 'agenda.ecrire':
      if (role === 'admin') return p.dossiers >= 1 || p.assignations >= 1;
      return role === 'intervenant' || role === 'accueil';

    // --- Partenaires -------------------------------------------------------
    case 'partenaire.lire':
      return role === 'admin' || role === 'intervenant' || role === 'accueil';

    case 'partenaire.ecrire':
      if (role === 'admin') return p.assignations >= 2;
      return role === 'intervenant';

    // --- Tâches ------------------------------------------------------------
    case 'tache.lire': {
      if (role === 'beneficiaire') return false;
      if (role === 'admin' && p.assignations >= 2) return true;
      const t = ctx.tache;
      if (!t) return true; // chacun voit au moins ses propres tâches
      if (t.assigneIds.includes(uid) || t.creePar === uid) return true;
      // Admin restreint (assignations = 1) : uniquement les tâches de ses pôles — aligné sur les règles Firestore.
      if (role === 'admin' && p.assignations === 1) {
        return t.pole != null && (acteur.poles ?? []).includes(t.pole);
      }
      return false;
    }

    case 'tache.creer': {
      if (role === 'intervenant') return true;
      if (role !== 'admin') return false;
      if (p.assignations >= 2) return true;
      if (p.assignations === 1) {
        // Tâches ponctuelles de son pôle uniquement.
        const pole = ctx.tache?.pole;
        return pole == null || (acteur.poles ?? []).includes(pole);
      }
      return false;
    }

    case 'tache.assignerDossiers':
      return role === 'admin' && p.assignations >= 2;

    // --- Statistiques ------------------------------------------------------
    case 'stats.perimetre': {
      if (role === 'admin') {
        if (p.statistiques >= 2) return true;
        if (p.statistiques < 1) return false;
        const domaine = ctx.stats?.domaine;
        if (ctx.stats?.intervenantUid !== undefined) return false;
        return domaine == null ? (acteur.poles ?? []).length > 0 : (acteur.poles ?? []).includes(domaine);
      }
      if (role === 'intervenant') {
        // Ses propres statistiques (statistiques/intervenant_{uid}).
        if (ctx.stats?.domaine !== undefined) return false;
        const cible = ctx.stats?.intervenantUid;
        return cible === undefined || cible === uid;
      }
      return false;
    }

    case 'stats.global':
      return role === 'admin' && p.statistiques >= 2;

    case 'stats.export':
      return role === 'admin' && p.statistiques >= 3;

    // --- Administration ----------------------------------------------------
    case 'admin.utilisateurs':
    case 'admin.config':
    case 'admin.audit':
    case 'admin.effacement':
      return false; // réservé au superadmin (non délégable)

    case 'admin.basculePortail':
      return role === 'admin' && p.basculePortail;

    // --- Portail et Ari ----------------------------------------------------
    case 'portail.acces':
      return role === 'beneficiaire';

    case 'ari.utiliser': {
      const ari = ctx.config?.ari ?? DEFAUT_CONFIG_ARI;
      if (!ari.actif) return false;
      const audience = AUDIENCE_ARI_PAR_ROLE[role];
      if (!ari.audiences[audience]) return false;
      if (role === 'beneficiaire') return moduleActif('ari');
      return true;
    }

    default: {
      const _exhaustif: never = capacite;
      return _exhaustif;
    }
  }
}

/** Liste des capacités accordées à un acteur (sans contexte). Pratique pour le débogage et l'aide au paramétrage. */
export function capacitesAccordees(acteur: Acteur, contexte?: ContextePermission): Capacite[] {
  return CAPACITES.filter((c) => peut(acteur, c, contexte));
}

/** Signature d'un évaluateur de capacités (`peut` lié à un acteur : `useAuth().peut`, ou une fermeture). */
export type EvaluateurCapacite = (capacite: Capacite, contexte?: ContextePermission) => boolean;

/** Contexte de permission d'un pré-dossier non encore attribué (équipe vide, pas de bénéficiaire lié). */
export const CONTEXTE_PRE_DOSSIER: ContextePermission = {
  dossier: { equipeIds: [], beneficiaireUid: null },
  pilotage: 'validation_pre_dossier',
};

/**
 * Accès à la file des pré-dossiers (`/pre-dossiers/`) : lire les dossiers ET piloter un pré-dossier sans
 * équipe (validation, refus, fusion). Source unique pour la page, son entrée de navigation et les
 * destinataires des notifications « nouvelle pré-demande » de l'API.
 * Superadmin, accueil, admin `dossiers ≥ 2` (ou `dossiers ≥ 1` avec `assignations ≥ 2`) ; jamais un
 * intervenant (équipe vide), un bénévole ni un bénéficiaire.
 */
export function peutTraiterPreDossiers(peutFaire: EvaluateurCapacite): boolean {
  return peutFaire('dossier.lireBase') && peutFaire('dossier.piloter', CONTEXTE_PRE_DOSSIER);
}
