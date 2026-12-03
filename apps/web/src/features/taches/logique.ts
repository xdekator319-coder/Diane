/**
 * Logique PURE du module « tâches et missions » (aucune dépendance Firebase ni DOM) :
 * forme des requêtes par rôle (firebase/REQUETES.md §3 `taches`), contraintes de création,
 * filtrage et tri des listes, transitions de statut de l'assigné.
 */
import {
  dateCivile,
  DOMAINES,
  enMillisecondes,
  permissionsEffectives,
  texteCourtSchema,
  texteMoyenSchema,
  texteRequisSchema,
  uidSchema,
  CATEGORIES_TACHE,
  TYPES_TACHE,
  type Acteur,
  type AvecId,
  type CategorieTache,
  type Domaine,
  type Horodatage,
  type Role,
  type StatutTache,
  type Tache,
  type TypeTache,
} from '@diane/shared';
import { z } from 'zod';

export type TacheAvecId = AvecId<Tache>;

// ---------------------------------------------------------------------------
// Forme des requêtes (chaque requête porte les filtres que les règles exigent)
// ---------------------------------------------------------------------------

/** Vues de la page « Tâches ». */
export type VueTaches = 'miennes' | 'creees' | 'ensemble';
/** Tâches ouvertes (à faire, en cours) ou closes (terminées, annulées). */
export type EtatTaches = 'ouvertes' | 'closes';

export const STATUTS_OUVERTS: readonly StatutTache[] = ['a_faire', 'en_cours'];
export const STATUTS_CLOS: readonly StatutTache[] = ['terminee', 'annulee'];

/** Nombre maximal de tâches closes chargées (les plus récemment modifiées). */
export const LIMITE_TACHES_CLOSES = 100;

export type FiltreRequeteTaches =
  | { champ: 'assigneIds'; operateur: 'array-contains'; valeur: string }
  | { champ: 'creePar'; operateur: '=='; valeur: string }
  | { champ: 'pole'; operateur: 'in'; valeur: Domaine[] }
  | { champ: 'statut'; operateur: 'in'; valeur: StatutTache[] };

export interface DescripteurRequeteTaches {
  filtres: FiltreRequeteTaches[];
  /** Tri `modifieLe` décroissant (tâches closes uniquement). */
  triModifieLeDesc: boolean;
  limite: number | null;
}

function estAdminPole(acteur: Acteur): boolean {
  return acteur.role === 'admin' && permissionsEffectives(acteur).assignations === 1;
}

/** Pilotage complet des tâches (lecture libre) : superadmin, admin `assignations ≥ 2`. */
export function pilotageComplet(acteur: Acteur): boolean {
  if (!acteur.actif) return false;
  return (
    acteur.role === 'superadmin' ||
    (acteur.role === 'admin' && permissionsEffectives(acteur).assignations >= 2)
  );
}

/** Vues proposées à un acteur (l'ordre est celui des onglets). */
export function vuesDisponibles(acteur: Acteur): VueTaches[] {
  if (!acteur.actif || acteur.role === 'beneficiaire') return [];
  const vues: VueTaches[] = ['miennes'];
  if (acteur.role === 'superadmin' || acteur.role === 'admin' || acteur.role === 'intervenant')
    vues.push('creees');
  if (pilotageComplet(acteur) || (estAdminPole(acteur) && (acteur.poles ?? []).length > 0))
    vues.push('ensemble');
  return vues;
}

/**
 * Requête Firestore (sous forme de descripteur) d'une vue, ou `null` si la vue n'est pas accessible.
 * - « miennes » : `assigneIds array-contains uid` (tout le personnel, bénévole compris) ;
 * - « creees » : `creePar == uid` ;
 * - « ensemble » : libre (superadmin, admin `assignations ≥ 2`) ou `pole in poles` (admin `assignations == 1`).
 */
export function descripteurRequeteTaches(
  acteur: Acteur,
  vue: VueTaches,
  etat: EtatTaches,
): DescripteurRequeteTaches | null {
  if (!vuesDisponibles(acteur).includes(vue)) return null;
  const filtres: FiltreRequeteTaches[] = [];
  if (vue === 'miennes')
    filtres.push({ champ: 'assigneIds', operateur: 'array-contains', valeur: acteur.uid });
  if (vue === 'creees') filtres.push({ champ: 'creePar', operateur: '==', valeur: acteur.uid });
  if (vue === 'ensemble' && !pilotageComplet(acteur)) {
    filtres.push({ champ: 'pole', operateur: 'in', valeur: [...new Set(acteur.poles ?? [])] });
  }
  const closes = etat === 'closes';
  filtres.push({ champ: 'statut', operateur: 'in', valeur: [...(closes ? STATUTS_CLOS : STATUTS_OUVERTS)] });
  return { filtres, triModifieLeDesc: closes, limite: closes ? LIMITE_TACHES_CLOSES : null };
}

/** Requête de l'espace bénévole : uniquement les missions qui lui sont assignées. */
export function descripteurRequeteMissions(uid: string): DescripteurRequeteTaches {
  return {
    filtres: [{ champ: 'assigneIds', operateur: 'array-contains', valeur: uid }],
    triModifieLeDesc: false,
    limite: null,
  };
}

// ---------------------------------------------------------------------------
// Droits fins (alignés sur firebase/firestore.rules `taches`)
// ---------------------------------------------------------------------------

/** Contraintes de création d'une tâche pour un acteur. */
export interface ContraintesCreation {
  autorise: boolean;
  /** Raison affichable si la création est refusée. */
  raison?: string;
  types: TypeTache[];
  /** Pôles permis (`null` = tous). */
  poles: Domaine[] | null;
  poleObligatoire: boolean;
  /** Lien d'une tâche (type `tache`) à un dossier. */
  lienDossier: boolean;
}

const AUCUNE_CREATION: ContraintesCreation = {
  autorise: false,
  raison: 'Votre rôle ne permet pas de créer de tâches.',
  types: [],
  poles: [],
  poleObligatoire: false,
  lienDossier: false,
};

export function contraintesCreation(acteur: Acteur): ContraintesCreation {
  if (!acteur.actif) return AUCUNE_CREATION;
  const tous: TypeTache[] = [...TYPES_TACHE];
  if (pilotageComplet(acteur) || acteur.role === 'intervenant') {
    return { autorise: true, types: tous, poles: null, poleObligatoire: false, lienDossier: true };
  }
  if (estAdminPole(acteur)) {
    const poles = [...new Set(acteur.poles ?? [])];
    if (poles.length === 0) {
      return {
        ...AUCUNE_CREATION,
        raison:
          'Aucun pôle ne vous est attribué : demandez au Super Administrateur de définir votre périmètre.',
      };
    }
    return { autorise: true, types: tous, poles, poleObligatoire: true, lienDossier: false };
  }
  return AUCUNE_CREATION;
}

/** Rôles proposés à l'assignation selon le type (missions : bénévoles uniquement). */
export function rolesAssignables(type: TypeTache): Role[] {
  return type === 'mission_benevole' ? ['benevole'] : ['superadmin', 'admin', 'intervenant', 'accueil'];
}

/** Gestion d'une tâche existante (statut libre, annulation) — miroir de `gestionnaire()` dans les règles. */
export function peutGererTache(
  acteur: Acteur,
  tache: Pick<Tache, 'creePar' | 'pole' | 'dossierId'>,
): boolean {
  if (!acteur.actif) return false;
  if (pilotageComplet(acteur)) return true;
  if (estAdminPole(acteur)) {
    const poles = acteur.poles ?? [];
    const dansPerimetre = tache.pole != null && poles.includes(tache.pole);
    return dansPerimetre && (tache.dossierId ?? null) === null;
  }
  return acteur.role === 'intervenant' && tache.creePar === acteur.uid;
}

/** L'acteur est assigné à la tâche. */
export function estAssigne(acteur: Pick<Acteur, 'uid'>, tache: Pick<Tache, 'assigneIds'>): boolean {
  return tache.assigneIds.includes(acteur.uid);
}

// ---------------------------------------------------------------------------
// Avancement par l'assigné
// ---------------------------------------------------------------------------

export type ActionAssigne = 'commencer' | 'terminer';

/** Actions de suivi proposées à l'assigné. */
export function actionsAssigne(statut: StatutTache): ActionAssigne[] {
  if (statut === 'a_faire') return ['commencer', 'terminer'];
  if (statut === 'en_cours') return ['terminer'];
  return [];
}

/**
 * Modification produite par une action de l'assigné (seuls `statut`, `commentaireAssigne`, `termineLe`).
 * `termineLe: 'serveur'` = horodatage serveur à poser par la couche de données.
 */
export function modificationAssigne(
  action: ActionAssigne,
  commentaire?: string,
): { statut: StatutTache; termineLe?: 'serveur'; commentaireAssigne?: string } {
  if (action === 'commencer') return { statut: 'en_cours' };
  const c = commentaire?.trim();
  return { statut: 'terminee', termineLe: 'serveur', ...(c ? { commentaireAssigne: c.slice(0, 2000) } : {}) };
}

// ---------------------------------------------------------------------------
// Dates, filtres, tri
// ---------------------------------------------------------------------------

function horodatageVersDateCivile(h: Horodatage | undefined): string | null {
  return h ? dateCivile(new Date(enMillisecondes(h))) : null;
}

/** Date de référence d'une tâche : échéance, sinon jour de début. */
export function dateReference(t: Pick<Tache, 'echeance' | 'debut'>): string | null {
  return t.echeance ?? horodatageVersDateCivile(t.debut);
}

function ajouterJours(jour: string, n: number): string {
  const [a, m, j] = jour.split('-').map(Number);
  return dateCivile(new Date(a!, m! - 1, j! + n));
}

export type FiltreEcheance = 'toutes' | 'en_retard' | 'aujourdhui' | 'semaine' | 'sans';

export interface FiltresTaches {
  statut: StatutTache | 'tous';
  echeance: FiltreEcheance;
  pole: Domaine | 'tous';
  assigne: string | 'tous';
  type: TypeTache | 'tous';
}

export const FILTRES_TACHES_DEFAUT: FiltresTaches = {
  statut: 'tous',
  echeance: 'toutes',
  pole: 'tous',
  assigne: 'tous',
  type: 'tous',
};

/** La tâche ouverte a dépassé sa date de référence. */
export function estEnRetard(t: Pick<Tache, 'echeance' | 'debut' | 'statut'>, aujourdhui: string): boolean {
  const d = dateReference(t);
  return d !== null && d < aujourdhui && STATUTS_OUVERTS.includes(t.statut);
}

export function correspondEcheance(
  t: Pick<Tache, 'echeance' | 'debut' | 'statut'>,
  filtre: FiltreEcheance,
  aujourdhui: string,
): boolean {
  const d = dateReference(t);
  switch (filtre) {
    case 'toutes':
      return true;
    case 'sans':
      return d === null;
    case 'en_retard':
      return estEnRetard(t, aujourdhui);
    case 'aujourdhui':
      return d === aujourdhui;
    case 'semaine':
      return d !== null && d >= aujourdhui && d <= ajouterJours(aujourdhui, 7);
  }
}

/** Filtrage client (après la requête autorisée). */
export function filtrerTaches<T extends Tache>(
  taches: readonly T[],
  f: FiltresTaches,
  aujourdhui: string,
): T[] {
  return taches.filter(
    (t) =>
      (f.statut === 'tous' || t.statut === f.statut) &&
      (f.type === 'tous' || t.type === f.type) &&
      (f.pole === 'tous' || t.pole === f.pole) &&
      (f.assigne === 'tous' || t.assigneIds.includes(f.assigne)) &&
      correspondEcheance(t, f.echeance, aujourdhui),
  );
}

function instantDebut(t: Pick<Tache, 'debut'>): number {
  return t.debut ? enMillisecondes(t.debut) : Number.POSITIVE_INFINITY;
}

/** Tâches ouvertes : date de référence croissante (sans date en dernier), puis heure de début, puis titre. */
export function trierParEcheance<T extends Tache>(taches: readonly T[]): T[] {
  return [...taches].sort((a, b) => {
    const da = dateReference(a) ?? '9999-99-99';
    const db = dateReference(b) ?? '9999-99-99';
    if (da !== db) return da < db ? -1 : 1;
    const ia = instantDebut(a);
    const ib = instantDebut(b);
    if (ia !== ib) return ia < ib ? -1 : 1;
    return a.titre.localeCompare(b.titre, 'fr-CA');
  });
}

/** Tâches closes : la plus récemment terminée (ou modifiée) d'abord. */
export function trierRecentes<T extends Tache>(taches: readonly T[]): T[] {
  const cle = (t: T) => enMillisecondes(t.termineLe ?? t.modifieLe);
  return [...taches].sort((a, b) => cle(b) - cle(a));
}

/** Espace bénévole : missions à venir (ouvertes, par date) et passées (closes, les plus récentes d'abord). */
export function classerMissions<T extends Tache>(taches: readonly T[]): { aVenir: T[]; passees: T[] } {
  return {
    aVenir: trierParEcheance(taches.filter((t) => STATUTS_OUVERTS.includes(t.statut))),
    passees: trierRecentes(taches.filter((t) => STATUTS_CLOS.includes(t.statut))),
  };
}

// ---------------------------------------------------------------------------
// Formulaire de création
// ---------------------------------------------------------------------------

const vide = z.literal('');
const REGEX_HEURE = /^([01]\d|2[0-3]):[0-5]\d$/;
const REGEX_DATE = /^\d{4}-\d{2}-\d{2}$/;

export const formulaireTacheSchema = z
  .object({
    type: z.enum(TYPES_TACHE),
    titre: texteRequisSchema,
    description: texteMoyenSchema,
    categorie: z.union([vide, z.enum(CATEGORIES_TACHE)]),
    assigneIds: z.array(uidSchema).min(1, 'Choisissez au moins une personne.').max(50),
    pole: z.union([vide, z.enum(DOMAINES)]),
    echeance: z.union([vide, z.string().regex(REGEX_DATE, 'Date invalide.')]),
    dateDebut: z.union([vide, z.string().regex(REGEX_DATE, 'Date invalide.')]),
    heureDebut: z.union([vide, z.string().regex(REGEX_HEURE, 'Heure invalide (HH:MM).')]),
    lieu: texteCourtSchema,
    consignes: texteMoyenSchema,
    dossierId: z.string().max(200),
  })
  .superRefine((v, ctx) => {
    if (v.type === 'mission_benevole') {
      if (!v.categorie)
        ctx.addIssue({ code: 'custom', path: ['categorie'], message: 'Choisissez une catégorie.' });
      if (!v.dateDebut)
        ctx.addIssue({ code: 'custom', path: ['dateDebut'], message: 'Indiquez la date de la mission.' });
    }
    if (v.heureDebut && !v.dateDebut) {
      ctx.addIssue({
        code: 'custom',
        path: ['dateDebut'],
        message: 'Indiquez la date correspondant à l’heure.',
      });
    }
  });

export type FormulaireTacheEntree = z.input<typeof formulaireTacheSchema>;
export type FormulaireTache = z.output<typeof formulaireTacheSchema>;

export function valeursInitialesTache(type: TypeTache, pole: Domaine | '' = ''): FormulaireTacheEntree {
  return {
    type,
    titre: '',
    description: '',
    categorie: '',
    assigneIds: [],
    pole,
    echeance: '',
    dateDebut: '',
    heureDebut: '',
    lieu: '',
    consignes: '',
    dossierId: '',
  };
}

/** Données d'une nouvelle tâche (sans champs d'audit ; `debut` en `Date` locale). */
export interface NouvelleTache {
  titre: string;
  description?: string;
  type: TypeTache;
  categorie?: CategorieTache;
  assigneIds: string[];
  assigneNoms: string[];
  dossierId: string | null;
  pole?: Domaine;
  echeance?: string;
  debut?: Date;
  lieu?: string;
  consignes?: string;
  statut: 'a_faire';
}

export type ResultatConstruction = { ok: true; tache: NouvelleTache } | { ok: false; erreur: string };

/**
 * Construit la tâche à enregistrer et revérifie les contraintes du rôle (pôle, lien au dossier, type).
 * Une mission bénévole ne porte jamais de description libre ni de lien à un dossier : seules les
 * informations pratiques (catégorie, date, lieu, consignes) sont conservées.
 */
export function construireTache(
  v: FormulaireTache,
  contraintes: ContraintesCreation,
  nomParUid: (uid: string) => string,
): ResultatConstruction {
  if (!contraintes.autorise) return { ok: false, erreur: contraintes.raison ?? 'Création non autorisée.' };
  if (!contraintes.types.includes(v.type))
    return { ok: false, erreur: 'Ce type de tâche ne vous est pas permis.' };
  const pole = v.pole || undefined;
  if (contraintes.poleObligatoire && !pole) return { ok: false, erreur: 'Le pôle est obligatoire.' };
  if (pole && contraintes.poles && !contraintes.poles.includes(pole)) {
    return { ok: false, erreur: 'Ce pôle ne fait pas partie de votre périmètre.' };
  }
  const mission = v.type === 'mission_benevole';
  const dossierId = !mission && contraintes.lienDossier && v.dossierId ? v.dossierId : null;
  const assigneIds = [...new Set(v.assigneIds)];
  let debut: Date | undefined;
  if (v.dateDebut) {
    const [a, m, j] = v.dateDebut.split('-').map(Number);
    const [h, mi] = (v.heureDebut || '00:00').split(':').map(Number);
    debut = new Date(a!, m! - 1, j!, h!, mi!);
    if (Number.isNaN(debut.getTime())) return { ok: false, erreur: 'Date de début invalide.' };
  }
  const opt = (s: string) => (s.trim() ? s.trim() : undefined);
  return {
    ok: true,
    tache: {
      titre: v.titre.trim(),
      description: mission ? undefined : opt(v.description),
      type: v.type,
      categorie: v.categorie || undefined,
      assigneIds,
      assigneNoms: assigneIds.map((uid) => nomParUid(uid).slice(0, 200)),
      dossierId,
      pole,
      echeance: v.echeance || undefined,
      debut,
      lieu: opt(v.lieu),
      consignes: opt(v.consignes),
      statut: 'a_faire',
    },
  };
}

/** Chemin de l'espace où l'assigné consulte la tâche (notification). */
export function lienNotificationTache(type: TypeTache, roleAssigne: Role | undefined): string {
  return type === 'mission_benevole' || roleAssigne === 'benevole' ? '/missions/' : '/taches/';
}
