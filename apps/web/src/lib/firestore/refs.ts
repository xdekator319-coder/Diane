/**
 * Références Firestore TYPÉES de toutes les entités (docs/ARCHITECTURE.md §4).
 *
 * Chaque référence porte un convertisseur générique :
 * - en lecture, le document reçoit son `id` et les horodatages serveur encore en attente sont
 *   ESTIMÉS (`serverTimestamps: 'estimate'`) au lieu de valoir `null` — un document écrit hors-ligne
 *   s'affiche donc immédiatement avec une date plausible ;
 * - en écriture, le champ `id` est retiré (il n'est jamais stocké).
 *
 * Type des valeurs lues : `AvecId<T>` (ex. `AvecId<Note>`). Pour écrire, préférez les aides de
 * `./ecriture` (`creerDocument`, `modifierDocument`), typées sur `T` sans `id`.
 *
 * À n'appeler que dans le navigateur (voir `obtenirFirestore`).
 */
import type {
  AvecId,
  ClotureArchivee,
  ConfigAri,
  ConfigOrganisme,
  ConfigPortail,
  ConfigSecurite,
  Consentement,
  ContactDossier,
  ControleDoublons,
  Courriel,
  Creneau,
  DocumentDossier,
  Dossier,
  EntreeAudit,
  Etape,
  Evaluation,
  Historique,
  MembreEquipe,
  MembreFoyer,
  Message,
  NomConfig,
  Note,
  Notification,
  Objectif,
  Orientation,
  Partenaire,
  PlanRevision,
  RendezVous,
  Salle,
  StatistiquesGlobales,
  Tache,
  Utilisateur,
} from '@diane/shared';
import {
  collection,
  doc,
  type CollectionReference,
  type DocumentData,
  type DocumentReference,
  type FirestoreDataConverter,
  type QueryDocumentSnapshot,
  type SnapshotOptions,
} from 'firebase/firestore';

import { obtenirFirestore } from '@/lib/firebase';

/** Référence de document typée : lecture `AvecId<T>`, stockage `T`. */
export type RefDocument<T extends DocumentData> = DocumentReference<AvecId<T>, T>;
/** Référence de collection typée : lecture `AvecId<T>`, stockage `T`. */
export type RefCollection<T extends DocumentData> = CollectionReference<AvecId<T>, T>;

const cacheConvertisseurs = new Map<string, FirestoreDataConverter<DocumentData, DocumentData>>();

/** Convertisseur générique (un seul objet par nom : les références restent comparables avec `refEqual`). */
function convertisseur<T extends DocumentData>(nom: string): FirestoreDataConverter<AvecId<T>, T> {
  let c = cacheConvertisseurs.get(nom);
  if (!c) {
    c = {
      toFirestore(modele: DocumentData): DocumentData {
        const { id: _id, ...reste } = modele;
        return reste;
      },
      fromFirestore(instantane: QueryDocumentSnapshot, options?: SnapshotOptions): DocumentData {
        return { ...instantane.data({ ...options, serverTimestamps: 'estimate' }), id: instantane.id };
      },
    };
    cacheConvertisseurs.set(nom, c);
  }
  return c as unknown as FirestoreDataConverter<AvecId<T>, T>;
}

function col<T extends DocumentData>(nom: string, chemin: string, ...segments: string[]): RefCollection<T> {
  return collection(obtenirFirestore(), chemin, ...segments).withConverter(convertisseur<T>(nom));
}

function document<T extends DocumentData>(
  nom: string,
  chemin: string,
  ...segments: string[]
): RefDocument<T> {
  return doc(obtenirFirestore(), chemin, ...segments).withConverter(convertisseur<T>(nom));
}

/** Type stocké de chaque document `config/*`. */
export interface TypesConfig {
  portail: ConfigPortail;
  securite: ConfigSecurite;
  organisme: ConfigOrganisme;
  ari: ConfigAri;
}

/** Noms des sous-collections d'un dossier. */
export const SOUS_COLLECTIONS_DOSSIER = [
  'contacts',
  'foyer',
  'consentements',
  'evaluations',
  'historique',
  'documents',
  'notes',
  'objectifs',
  'etapes',
  'planRevisions',
  'orientations',
  'messages',
] as const;
export type SousCollectionDossier = (typeof SOUS_COLLECTIONS_DOSSIER)[number];

/**
 * Références typées. Exemples :
 * ```ts
 * refs.dossier(id)                 // DocumentReference<AvecId<Dossier>, Dossier>
 * refs.notes(dossierId)            // CollectionReference<AvecId<Note>, Note>
 * refs.note(dossierId, noteId)
 * refs.config('portail')           // DocumentReference<AvecId<ConfigPortail>, ConfigPortail>
 * ```
 */
export const refs = {
  // --- Utilisateurs, équipe, configuration -------------------------------
  utilisateurs: () => col<Utilisateur>('utilisateurs', 'utilisateurs'),
  utilisateur: (uid: string) => document<Utilisateur>('utilisateurs', 'utilisateurs', uid),
  equipe: () => col<MembreEquipe>('equipe', 'equipe'),
  membreEquipe: (uid: string) => document<MembreEquipe>('equipe', 'equipe', uid),
  config: <N extends NomConfig>(nom: N) => document<TypesConfig[N]>(`config_${nom}`, 'config', nom),

  // --- Dossiers et sous-collections --------------------------------------
  dossiers: () => col<Dossier>('dossiers', 'dossiers'),
  dossier: (id: string) => document<Dossier>('dossiers', 'dossiers', id),

  contacts: (dossierId: string) => col<ContactDossier>('contacts', 'dossiers', dossierId, 'contacts'),
  contact: (dossierId: string, id: string) =>
    document<ContactDossier>('contacts', 'dossiers', dossierId, 'contacts', id),

  foyer: (dossierId: string) => col<MembreFoyer>('foyer', 'dossiers', dossierId, 'foyer'),
  membreFoyer: (dossierId: string, id: string) =>
    document<MembreFoyer>('foyer', 'dossiers', dossierId, 'foyer', id),

  consentements: (dossierId: string) =>
    col<Consentement>('consentements', 'dossiers', dossierId, 'consentements'),
  consentement: (dossierId: string, id: string) =>
    document<Consentement>('consentements', 'dossiers', dossierId, 'consentements', id),

  evaluations: (dossierId: string) => col<Evaluation>('evaluations', 'dossiers', dossierId, 'evaluations'),
  evaluation: (dossierId: string, id: string) =>
    document<Evaluation>('evaluations', 'dossiers', dossierId, 'evaluations', id),

  clotures: (dossierId: string) => col<ClotureArchivee>('clotures', 'dossiers', dossierId, 'clotures'),
  historique: (dossierId: string) => col<Historique>('historique', 'dossiers', dossierId, 'historique'),
  entreeHistorique: (dossierId: string, id: string) =>
    document<Historique>('historique', 'dossiers', dossierId, 'historique', id),

  documents: (dossierId: string) => col<DocumentDossier>('documents', 'dossiers', dossierId, 'documents'),
  document: (dossierId: string, id: string) =>
    document<DocumentDossier>('documents', 'dossiers', dossierId, 'documents', id),

  notes: (dossierId: string) => col<Note>('notes', 'dossiers', dossierId, 'notes'),
  note: (dossierId: string, id: string) => document<Note>('notes', 'dossiers', dossierId, 'notes', id),

  objectifs: (dossierId: string) => col<Objectif>('objectifs', 'dossiers', dossierId, 'objectifs'),
  objectif: (dossierId: string, id: string) =>
    document<Objectif>('objectifs', 'dossiers', dossierId, 'objectifs', id),

  etapes: (dossierId: string) => col<Etape>('etapes', 'dossiers', dossierId, 'etapes'),
  etape: (dossierId: string, id: string) => document<Etape>('etapes', 'dossiers', dossierId, 'etapes', id),

  planRevisions: (dossierId: string) =>
    col<PlanRevision>('planRevisions', 'dossiers', dossierId, 'planRevisions'),
  planRevision: (dossierId: string, id: string) =>
    document<PlanRevision>('planRevisions', 'dossiers', dossierId, 'planRevisions', id),

  orientations: (dossierId: string) =>
    col<Orientation>('orientations', 'dossiers', dossierId, 'orientations'),
  orientation: (dossierId: string, id: string) =>
    document<Orientation>('orientations', 'dossiers', dossierId, 'orientations', id),

  messages: (dossierId: string) => col<Message>('messages', 'dossiers', dossierId, 'messages'),
  message: (dossierId: string, id: string) =>
    document<Message>('messages', 'dossiers', dossierId, 'messages', id),

  /** `dossiers/{id}/interne/controle` (contrôle des doublons, écrit par l'API). */
  controleDoublons: (dossierId: string) =>
    document<ControleDoublons>('interne', 'dossiers', dossierId, 'interne', 'controle'),

  // --- Collections de premier niveau -------------------------------------
  rendezVous: () => col<RendezVous>('rendezVous', 'rendezVous'),
  unRendezVous: (id: string) => document<RendezVous>('rendezVous', 'rendezVous', id),
  creneaux: () => col<Creneau>('creneaux', 'creneaux'),
  creneau: (id: string) => document<Creneau>('creneaux', 'creneaux', id),
  salles: () => col<Salle>('salles', 'salles'),
  salle: (id: string) => document<Salle>('salles', 'salles', id),
  partenaires: () => col<Partenaire>('partenaires', 'partenaires'),
  partenaire: (id: string) => document<Partenaire>('partenaires', 'partenaires', id),
  taches: () => col<Tache>('taches', 'taches'),
  tache: (id: string) => document<Tache>('taches', 'taches', id),
  notifications: () => col<Notification>('notifications', 'notifications'),
  notification: (id: string) => document<Notification>('notifications', 'notifications', id),
  audit: () => col<EntreeAudit>('audit', 'audit'),
  courriels: () => col<Courriel>('courriels', 'courriels'),

  /**
   * `statistiques/{id}` : `global`, `pole_{domaine}`, `intervenant_{uid}` (agrégats calculés par l'API).
   */
  statistiques: (id: 'global' | `pole_${string}` | `intervenant_${string}`) =>
    document<StatistiquesGlobales & DocumentData>('statistiques', 'statistiques', id),
};
