/**
 * Logique pure de l'éditeur de la matrice de permissions (cahier des charges §2.1-2.2,
 * docs/ARCHITECTURE.md §3.1) : niveaux, préréglages, validation et aperçu en langage clair.
 *
 * L'aperçu est CALCULÉ avec le moteur partagé `peut()` (même source que les règles et l'API) :
 * il décrit exactement ce que le profil obtiendra, pas une paraphrase des niveaux.
 */
import {
  DOMAINES,
  LIBELLES_DOMAINE,
  NIVEAUX_PERMISSION,
  PERMISSIONS_AUCUNES,
  PERMISSIONS_NIVEAU_MAX,
  PRESETS_PERMISSIONS,
  peut,
  permissionsSchema,
  type Acteur,
  type Capacite,
  type ContextePermission,
  type Domaine,
  type Permissions,
} from '@diane/shared';

/** Champs numériques de la matrice, dans l'ordre du cahier des charges (§2.2). */
export const CHAMPS_NIVEAU = ['dossiers', 'notes', 'plans', 'assignations', 'statistiques'] as const;
export type ChampNiveau = (typeof CHAMPS_NIVEAU)[number];

/** Niveaux proposés pour un champ (valeur + libellé complet du contrat). */
export function niveauxDe(champ: ChampNiveau): readonly { valeur: number; libelle: string }[] {
  return NIVEAUX_PERMISSION[champ].niveaux;
}

/** Libellé complet du niveau courant d'un champ. */
export function libelleNiveau(champ: ChampNiveau, valeur: number): string {
  return niveauxDe(champ).find((n) => n.valeur === valeur)?.libelle ?? 'Niveau inconnu';
}

/**
 * Fixe le niveau d'un champ. La valeur est bornée à l'intervalle du contrat ; le résultat est
 * toujours un objet `Permissions` valide (vérifié par le schéma partagé).
 */
export function fixerNiveau(permissions: Permissions, champ: ChampNiveau, valeur: number): Permissions {
  const borne = Number.isFinite(valeur)
    ? Math.max(0, Math.min(PERMISSIONS_NIVEAU_MAX[champ], Math.trunc(valeur)))
    : 0;
  return permissionsSchema.parse({ ...permissions, [champ]: borne });
}

/** Permissions à partir d'une valeur quelconque (document Firestore) : valeurs invalides → aucune permission. */
export function permissionsDepuis(valeur: unknown): Permissions {
  const analyse = permissionsSchema.safeParse(valeur);
  return analyse.success ? analyse.data : { ...PERMISSIONS_AUCUNES };
}

export type IdPreset = (typeof PRESETS_PERMISSIONS)[number]['id'];

/** Préréglage correspondant exactement aux permissions, sinon `null` (« Personnalisé »). */
export function presetCorrespondant(permissions: Permissions): IdPreset | null {
  const p = PRESETS_PERMISSIONS.find((preset) =>
    (Object.keys(preset.permissions) as (keyof Permissions)[]).every(
      (cle) => preset.permissions[cle] === permissions[cle],
    ),
  );
  return p?.id ?? null;
}

/** Permissions d'un préréglage (copie modifiable). */
export function permissionsDuPreset(id: IdPreset): Permissions {
  const preset = PRESETS_PERMISSIONS.find((p) => p.id === id);
  return preset ? { ...preset.permissions } : { ...PERMISSIONS_AUCUNES };
}

/** Le niveau donne accès à toutes les notes confidentielles (niveau 3). */
export function ouvreNotesConfidentielles(permissions: Permissions): boolean {
  return permissions.notes === 3;
}

/** Pôles valides, dédoublonnés et dans l'ordre canonique. */
export function normaliserPoles(poles: readonly string[] | null | undefined): Domaine[] {
  const choisis = new Set(poles ?? []);
  return DOMAINES.filter((d) => choisis.has(d));
}

/** Résultat de la validation d'une matrice. */
export interface ValidationMatrice {
  /** Faux si la matrice ne respecte pas le contrat (l'enregistrement est alors impossible). */
  valide: boolean;
  erreurs: string[];
  /** Incohérences non bloquantes, à signaler à la personne qui configure. */
  avertissements: string[];
}

/** Valide une matrice (contrat + cohérence fonctionnelle). */
export function validerMatrice(permissions: unknown, poles: readonly string[]): ValidationMatrice {
  const erreurs: string[] = [];
  const avertissements: string[] = [];
  const analyse = permissionsSchema.safeParse(permissions);
  if (!analyse.success) {
    erreurs.push('Un ou plusieurs niveaux de permission sont invalides.');
  }
  const inconnus = poles.filter((p) => !(DOMAINES as readonly string[]).includes(p));
  if (inconnus.length > 0) erreurs.push('Un ou plusieurs pôles sont inconnus.');
  if (!analyse.success) return { valide: false, erreurs, avertissements };

  const p = analyse.data;
  const aucunPole = normaliserPoles(poles).length === 0;
  if (p.dossiers === 0 && (p.notes > 0 || p.plans > 0)) {
    avertissements.push(
      'Sans accès aux dossiers, ce profil ne pourra pas ouvrir de fiche : ses droits sur les notes et les plans resteront sans effet.',
    );
  }
  if (p.plans === 3 && p.dossiers < 2) {
    avertissements.push(
      'La validation des bilans d’évolution exige aussi l’accès au dossier complet : elle restera inactive à ce niveau de dossier.',
    );
  }
  if (aucunPole && p.assignations === 1) {
    avertissements.push(
      'Aucun pôle n’est sélectionné : ce profil ne pourra assigner aucune tâche ponctuelle (elles sont limitées à ses pôles).',
    );
  }
  if (aucunPole && p.statistiques === 1) {
    avertissements.push(
      'Aucun pôle n’est sélectionné : ce profil ne verra aucun indicateur (son périmètre statistique est limité à ses pôles).',
    );
  }
  return { valide: erreurs.length === 0, erreurs, avertissements };
}

// ---------------------------------------------------------------------------
// Aperçu en langage clair (« Ce que ce profil peut voir et faire »)
// ---------------------------------------------------------------------------

export interface ElementApercu {
  texte: string;
  /** Droit accordé (vrai) ou explicitement refusé (faux). */
  accorde: boolean;
  /** Droit particulièrement sensible (accès aux notes confidentielles, etc.). */
  sensible?: boolean;
}

export interface SectionApercu {
  titre: string;
  elements: ElementApercu[];
}

/** Liste française « a, b et c ». */
export function enumerer(elements: readonly string[]): string {
  if (elements.length <= 1) return elements[0] ?? '';
  return `${elements.slice(0, -1).join(', ')} et ${elements[elements.length - 1]}`;
}

/** Identifiants fictifs : l'aperçu évalue un profil hypothétique, hors de toute équipe de dossier. */
const UID_APERCU = 'apercu-profil';
const UID_AUTRE = 'apercu-autre-personne';

/**
 * Aperçu en langage clair des droits d'un administrateur configuré avec `permissions` et `poles`,
 * calculé avec `peut()` (contexte : un dossier dont il ne fait pas partie de l'équipe).
 */
export function apercuDroits(permissions: Permissions, poles: readonly Domaine[]): SectionApercu[] {
  const acteur: Acteur = { uid: UID_APERCU, role: 'admin', actif: true, permissions, poles };
  const dossier = { equipeIds: [UID_AUTRE], beneficiaireUid: null };
  const a = (capacite: Capacite, contexte: ContextePermission = {}): boolean =>
    peut(acteur, capacite, contexte);
  const polesNormalises = normaliserPoles(poles);
  const nomsPoles = enumerer(polesNormalises.map((d) => LIBELLES_DOMAINE[d]));

  // --- Dossiers -------------------------------------------------------------
  const dossiers: ElementApercu[] = [];
  const lireBase = a('dossier.lireBase', { dossier });
  const lireSensible = a('dossier.lireSensible', { dossier });
  if (!lireBase) {
    dossiers.push({
      texte: 'N’a accès à aucun dossier (ni fiche, ni pièce, ni évaluation).',
      accorde: false,
    });
  } else {
    dossiers.push({
      texte: a('dossier.creer')
        ? 'Consulte et crée la fiche administrative des dossiers (identité, coordonnées, foyer, consentement).'
        : 'Consulte la fiche administrative des dossiers.',
      accorde: true,
    });
    dossiers.push(
      lireSensible
        ? {
            texte: 'Accède au dossier complet : évaluations psychosociales, historique et pièces sensibles.',
            accorde: true,
            sensible: true,
          }
        : {
            texte: 'Ne voit pas les évaluations psychosociales, l’historique ni les pièces sensibles.',
            accorde: false,
          },
    );
    dossiers.push(
      a('dossier.piloter', { dossier, pilotage: 'cloture' })
        ? {
            texte:
              'Pilote les dossiers : validation des pré-demandes du portail, statut, référent et clôture.',
            accorde: true,
          }
        : { texte: 'Ne valide pas les pré-demandes et ne clôture pas les dossiers.', accorde: false },
    );
    dossiers.push(
      a('message.lire', { dossier })
        ? { texte: 'Lit et écrit dans la messagerie avec les personnes accompagnées.', accorde: true }
        : { texte: 'N’a pas accès à la messagerie avec les personnes accompagnées.', accorde: false },
    );
  }

  // --- Notes ----------------------------------------------------------------
  const notes: ElementApercu[] = [];
  const noteEquipe = { confidentialite: 'equipe' as const, cercle: [], auteurId: UID_AUTRE };
  const noteConfidentielle = {
    confidentialite: 'confidentielle' as const,
    cercle: [UID_AUTRE],
    auteurId: UID_AUTRE,
  };
  const noteDansCercle = { ...noteConfidentielle, cercle: [UID_AUTRE, UID_APERCU] };
  if (!a('note.lire', { dossier, note: noteEquipe })) {
    notes.push({ texte: 'Ne voit aucune note d’intervention.', accorde: false });
  } else {
    notes.push(
      a('note.ecrire', { dossier })
        ? { texte: 'Lit et rédige des notes d’intervention d’équipe.', accorde: true }
        : { texte: 'Lit les notes d’intervention d’équipe, sans pouvoir en rédiger.', accorde: true },
    );
    if (a('note.lire', { dossier, note: noteConfidentielle })) {
      notes.push({
        texte: 'Voit TOUTES les notes psychosociales confidentielles, même hors de leur cercle.',
        accorde: true,
        sensible: true,
      });
    } else {
      notes.push({
        texte: a('note.lire', { dossier, note: noteDansCercle })
          ? 'Ne voit une note confidentielle que si son auteur·e l’inclut dans le cercle de confidentialité.'
          : 'Ne voit aucune note confidentielle.',
        accorde: false,
      });
    }
  }

  // --- Plans et orientations --------------------------------------------------
  const plans: ElementApercu[] = [];
  if (!a('plan.lire', { dossier })) {
    plans.push({ texte: 'Ne voit pas les plans d’accompagnement.', accorde: false });
  } else if (!a('plan.ecrire', { dossier })) {
    plans.push({ texte: 'Consulte les plans d’accompagnement, sans les modifier.', accorde: true });
  } else {
    plans.push({
      texte: 'Crée et modifie les objectifs et les étapes des plans d’accompagnement.',
      accorde: true,
    });
  }
  if (a('plan.lire', { dossier })) {
    plans.push(
      a('plan.validerBilan', { dossier })
        ? { texte: 'Valide les bilans d’évolution.', accorde: true }
        : { texte: 'Ne valide pas les bilans d’évolution.', accorde: false },
    );
  }
  plans.push(
    a('orientation.lire', { dossier })
      ? { texte: 'Consulte et gère les orientations vers les organismes partenaires.', accorde: true }
      : { texte: 'N’a pas accès aux orientations vers les partenaires.', accorde: false },
  );

  // --- Assignations et organisation des suivis --------------------------------
  const assignations: ElementApercu[] = [];
  if (a('tache.assignerDossiers')) {
    assignations.push({
      texte:
        'Attribue les dossiers aux intervenant·e·s et assigne des tâches et des missions à toute l’équipe.',
      accorde: true,
    });
  } else if (permissions.assignations === 1) {
    const pole = polesNormalises[0];
    assignations.push(
      pole && a('tache.creer', { tache: { assigneIds: [], pole } })
        ? {
            texte: `Peut assigner des missions aux bénévoles et des tâches logistiques de son pôle (${nomsPoles}), sans lien avec un dossier.`,
            accorde: true,
          }
        : { texte: 'N’a aucun pôle : ne peut assigner aucune tâche.', accorde: false },
    );
    assignations.push({ texte: 'N’attribue pas les dossiers aux intervenant·e·s.', accorde: false });
  } else {
    assignations.push({ texte: 'N’assigne aucune tâche et n’attribue aucun dossier.', accorde: false });
  }
  assignations.push(
    a('agenda.ecrire')
      ? { texte: 'Consulte et planifie les rendez-vous de l’agenda.', accorde: true }
      : { texte: 'Consulte l’agenda, sans planifier de rendez-vous.', accorde: true },
  );
  if (a('partenaire.ecrire')) {
    assignations.push({ texte: 'Met à jour l’annuaire des partenaires.', accorde: true });
  }

  // --- Statistiques -------------------------------------------------------------
  const statistiques: ElementApercu[] = [];
  if (a('stats.export')) {
    statistiques.push({
      texte:
        'Consulte les statistiques globales et produit des exports complets (PDF, Excel/CSV) anonymisés.',
      accorde: true,
    });
  } else if (a('stats.global')) {
    statistiques.push({
      texte: 'Consulte les statistiques globales anonymisées de l’organisme.',
      accorde: true,
    });
    statistiques.push({ texte: 'Ne produit pas d’export statistique.', accorde: false });
  } else if (a('stats.perimetre')) {
    statistiques.push({
      texte: `Consulte uniquement les indicateurs de son pôle (${nomsPoles}).`,
      accorde: true,
    });
    statistiques.push({
      texte: 'Ne voit pas les statistiques globales et ne produit pas d’export.',
      accorde: false,
    });
  } else {
    statistiques.push({ texte: 'N’a accès à aucune statistique.', accorde: false });
  }

  // --- Administration -----------------------------------------------------------
  const administration: ElementApercu[] = [];
  administration.push(
    a('admin.basculePortail')
      ? {
          texte:
            'Peut activer ou désactiver les modules du portail bénéficiaire (sans en modifier les réglages).',
          accorde: true,
        }
      : { texte: 'Ne peut pas activer ni désactiver les modules du portail.', accorde: false },
  );
  administration.push({
    texte:
      'N’a pas accès à l’administration système (comptes, permissions, configuration, journal d’audit) : réservée au super administrateur.',
    accorde: a('admin.utilisateurs') || a('admin.config') || a('admin.audit'),
  });

  return [
    { titre: NIVEAUX_PERMISSION.dossiers.libelle, elements: dossiers },
    { titre: NIVEAUX_PERMISSION.notes.libelle, elements: notes },
    { titre: `${NIVEAUX_PERMISSION.plans.libelle} et orientations`, elements: plans },
    { titre: NIVEAUX_PERMISSION.assignations.libelle, elements: assignations },
    { titre: NIVEAUX_PERMISSION.statistiques.libelle, elements: statistiques },
    { titre: 'Administration', elements: administration },
  ];
}

/** Description courte des différences entre deux matrices (confirmation avant enregistrement). */
export function differencesMatrice(
  avant: { permissions: Permissions; poles: readonly Domaine[] },
  apres: { permissions: Permissions; poles: readonly Domaine[] },
): string[] {
  const lignes: string[] = [];
  for (const champ of CHAMPS_NIVEAU) {
    if (avant.permissions[champ] !== apres.permissions[champ]) {
      lignes.push(
        `${NIVEAUX_PERMISSION[champ].libelle} : ${libelleNiveau(champ, avant.permissions[champ])} → ${libelleNiveau(champ, apres.permissions[champ])}`,
      );
    }
  }
  if (avant.permissions.basculePortail !== apres.permissions.basculePortail) {
    lignes.push(
      `${NIVEAUX_PERMISSION.basculePortail.libelle} : ${apres.permissions.basculePortail ? 'autorisé' : 'retiré'}`,
    );
  }
  const av = normaliserPoles(avant.poles).join('|');
  const ap = normaliserPoles(apres.poles);
  if (av !== ap.join('|')) {
    lignes.push(`Pôles : ${ap.length > 0 ? enumerer(ap.map((d) => LIBELLES_DOMAINE[d])) : 'aucun'}`);
  }
  return lignes;
}
