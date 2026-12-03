import {
  enMillisecondes,
  URGENCE_RANG,
  type Capacite,
  type ContextePermission,
  type Horodatage,
  type Role,
  type StatutTache,
  type Urgence,
} from '@diane/shared';

const JOUR_MS = 24 * 60 * 60 * 1000;

/** Début (inclus) et fin (exclue) du jour local de `maintenant`. */
export function bornesJour(maintenant: Date): { debut: Date; fin: Date } {
  const debut = new Date(maintenant.getFullYear(), maintenant.getMonth(), maintenant.getDate());
  const fin = new Date(maintenant.getFullYear(), maintenant.getMonth(), maintenant.getDate() + 1);
  return { debut, fin };
}

type InstantDossier = Horodatage | null | undefined;

/** Champs d'un dossier utiles aux indicateurs du tableau de bord. */
export interface DossierIndicateurs {
  urgenceGlobale: Urgence | null;
  dernierContactLe?: InstantDossier;
  ouvertLe?: InstantDossier;
  creeLe?: InstantDossier;
}

/** Instant de référence du dernier contact : dernier contact consigné, sinon ouverture, sinon création. */
export function referenceContact(d: DossierIndicateurs): number | null {
  const ref = d.dernierContactLe ?? d.ouvertLe ?? d.creeLe;
  return ref ? enMillisecondes(ref) : null;
}

/** Nombre de jours entiers écoulés depuis le dernier contact (`null` si inconnu). */
export function joursSansContact(d: DossierIndicateurs, maintenant: Date): number | null {
  const ref = referenceContact(d);
  return ref === null ? null : Math.max(0, Math.floor((maintenant.getTime() - ref) / JOUR_MS));
}

/** Dossiers sans contact depuis au moins `seuilJours` jours, du plus ancien contact au plus récent. */
export function dossiersSansContact<T extends DossierIndicateurs>(
  dossiers: readonly T[],
  seuilJours: number,
  maintenant: Date,
): T[] {
  const limite = maintenant.getTime() - seuilJours * JOUR_MS;
  return dossiers
    .filter((d) => {
      const ref = referenceContact(d);
      return ref !== null && ref <= limite;
    })
    .sort((a, b) => (referenceContact(a) ?? 0) - (referenceContact(b) ?? 0));
}

/** Urgences élevées et critiques, les critiques d'abord. */
export function dossiersUrgents<T extends DossierIndicateurs>(dossiers: readonly T[]): T[] {
  return dossiers
    .filter((d) => d.urgenceGlobale !== null && URGENCE_RANG[d.urgenceGlobale] >= URGENCE_RANG.eleve)
    .sort((a, b) => URGENCE_RANG[b.urgenceGlobale ?? 'faible'] - URGENCE_RANG[a.urgenceGlobale ?? 'faible']);
}

/** Champs d'une tâche utiles au tri. */
export interface TacheTri {
  statut: StatutTache;
  /** `AAAA-MM-JJ`. */
  echeance?: string;
  titre: string;
}

/** Tâches avec échéance d'abord (la plus proche en tête), puis par titre. */
export function trierTaches<T extends TacheTri>(taches: readonly T[]): T[] {
  return [...taches].sort((a, b) => {
    if (a.echeance && b.echeance && a.echeance !== b.echeance) return a.echeance < b.echeance ? -1 : 1;
    if (a.echeance && !b.echeance) return -1;
    if (!a.echeance && b.echeance) return 1;
    return a.titre.localeCompare(b.titre, 'fr-CA');
  });
}

/** Vrai si l'échéance (`AAAA-MM-JJ`) est dépassée au jour civil `aujourdhui`. */
export function estEnRetard(echeance: string | undefined, aujourdhui: string): boolean {
  return !!echeance && echeance < aujourdhui;
}

/** Blocs affichés selon le rôle et les capacités (aucune requête n'est lancée pour un bloc masqué). */
export interface BlocsTableauDeBord {
  /** Mes dossiers actifs, urgences et dossiers sans contact (intervenant). */
  mesDossiers: boolean;
  /** `'mes'` : mes prochains rendez-vous ; `'jour'` : tous les rendez-vous du jour (accueil). */
  rendezVous: 'mes' | 'jour' | null;
  taches: boolean;
  notifications: boolean;
  preDossiers: boolean;
  /** Saisie rapide, recherche et agenda (accueil). */
  accesRapide: boolean;
  /** File active et répartition de la charge (lecture libre des dossiers). */
  pilotage: boolean;
  statistiques: boolean;
  configuration: boolean;
}

type Peut = (capacite: Capacite, contexte?: ContextePermission) => boolean;

/** Contexte d'un pré-dossier (équipe vide, sans titulaire) pour l'aspect « validation ». */
const CONTEXTE_PRE_DOSSIER: ContextePermission = {
  dossier: { equipeIds: [], beneficiaireUid: null },
  pilotage: 'validation_pre_dossier',
};

export function blocsTableauDeBord(role: Role, peut: Peut): BlocsTableauDeBord {
  const lectureLibre = role === 'superadmin' || role === 'admin';
  return {
    mesDossiers: role === 'intervenant' && peut('dossier.lireBase'),
    rendezVous: !peut('agenda.lire') ? null : role === 'accueil' ? 'jour' : 'mes',
    taches: peut('tache.lire'),
    notifications: true,
    preDossiers: peut('dossier.lireBase') && peut('dossier.piloter', CONTEXTE_PRE_DOSSIER),
    accesRapide: role === 'accueil' && peut('dossier.creer'),
    pilotage: lectureLibre && peut('dossier.lireBase'),
    statistiques: peut('stats.perimetre') || peut('stats.global'),
    configuration: role === 'superadmin',
  };
}
