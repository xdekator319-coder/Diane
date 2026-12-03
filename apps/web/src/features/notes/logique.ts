/**
 * Logique pure du journal des notes (sans accès aux données ni au DOM) : testée dans `logique.test.ts`.
 */
import {
  dateCivile,
  DELAI_MODIFICATION_NOTE_HEURES,
  DOMAINES,
  enMillisecondes,
  LIBELLES_MODALITE_NOTE,
  normaliser,
  type AvecId,
  type Capacite,
  type ConfidentialiteNote,
  type ContextePermission,
  type Domaine,
  type Horodatage,
  type ModaliteNote,
  type Note,
} from '@diane/shared';

import { formaterDateHeure } from '@/lib/dates';

export type NoteAvecId = AvecId<Note>;

/** Délai de modification d'une note par son auteur, en millisecondes. */
export const DELAI_MODIFICATION_MS = DELAI_MODIFICATION_NOTE_HEURES * 3600 * 1000;

/** Nombre maximal de membres d'un cercle de confidentialité (règles Firestore). */
export const TAILLE_MAX_CERCLE = 50;

/** Tolérance d'horloge pour la date d'une note (une note ne peut pas être datée dans le futur). */
export const TOLERANCE_FUTUR_MS = 5 * 60 * 1000;

// ---------------------------------------------------------------------------
// Lecture : quelles requêtes lancer (firebase/REQUETES.md §2 « notes — DEUX requêtes »)
// ---------------------------------------------------------------------------

/**
 * Requêtes de lecture autorisées pour l'acteur courant sur un dossier.
 * - `libre` : une seule requête sans filtre (superadmin, admin `notes == 3`) ;
 * - sinon `equipe` (`confidentialite == 'equipe'`) et/ou `confidentielles`
 *   (`confidentialite == 'confidentielle'` + `cercle array-contains uid`).
 */
export interface LectureNotes {
  libre: boolean;
  equipe: boolean;
  confidentielles: boolean;
}

type FonctionPeut = (capacite: Capacite, contexte?: ContextePermission) => boolean;

/** Déduit les requêtes à lancer de `peut()` (aucune requête qu'une règle refuserait). */
export function lectureNotes(
  peut: FonctionPeut,
  dossier: { equipeIds: readonly string[]; beneficiaireUid: string | null },
  uid: string,
): LectureNotes {
  // Lire une note confidentielle dont on n'est NI l'auteur NI membre du cercle = accès complet.
  const libre = peut('note.lire', {
    dossier,
    note: { confidentialite: 'confidentielle', cercle: [], auteurId: '' },
  });
  if (libre) return { libre: true, equipe: false, confidentielles: false };
  return {
    libre: false,
    equipe: peut('note.lire', { dossier, note: { confidentialite: 'equipe', cercle: [], auteurId: '' } }),
    // S-08 : membre du cercle, SANS exception d'auteur (l'auteur sorti de l'équipe perd l'accès à ses
    // propres notes confidentielles) : la requête n'est lancée que si elle est permise à tout membre du
    // cercle ; pour un intervenant hors équipe, elle serait refusée en bloc.
    confidentielles: peut('note.lire', {
      dossier,
      note: { confidentialite: 'confidentielle', cercle: [uid], auteurId: '' },
    }),
  };
}

/** Vrai si au moins une requête est autorisée. */
export function lectureAutorisee(l: LectureNotes): boolean {
  return l.libre || l.equipe || l.confidentielles;
}

// ---------------------------------------------------------------------------
// Fusion, tri, regroupement
// ---------------------------------------------------------------------------

function ms(h: Horodatage | null | undefined): number {
  return h ? enMillisecondes(h) : 0;
}

/** Comparateur : du plus récent au plus ancien (date de l'intervention, puis création, puis id). */
export function comparerNotes(a: NoteAvecId, b: NoteAvecId): number {
  return ms(b.date) - ms(a.date) || ms(b.creeLe) - ms(a.creeLe) || a.id.localeCompare(b.id);
}

/** Fusionne les résultats des requêtes (sans doublon, une note pouvant apparaître deux fois) et trie. */
export function fusionnerNotes(listes: readonly (readonly NoteAvecId[])[]): NoteAvecId[] {
  const parId = new Map<string, NoteAvecId>();
  for (const liste of listes) for (const n of liste) parId.set(n.id, n);
  return [...parId.values()].sort(comparerNotes);
}

/** Jour civil local (`AAAA-MM-JJ`) d'une note. */
export function jourDeNote(note: Pick<Note, 'date'>): string {
  return dateCivile(new Date(ms(note.date)));
}

export interface GroupeJour {
  jour: string;
  notes: NoteAvecId[];
}

/** Regroupe des notes déjà triées par jour, en conservant l'ordre. */
export function grouperParJour(notes: readonly NoteAvecId[]): GroupeJour[] {
  const groupes: GroupeJour[] = [];
  for (const n of notes) {
    const jour = jourDeNote(n);
    const dernier = groupes[groupes.length - 1];
    if (dernier && dernier.jour === jour) dernier.notes.push(n);
    else groupes.push({ jour, notes: [n] });
  }
  return groupes;
}

// ---------------------------------------------------------------------------
// Recherche avancée (côté client, sur le résultat chargé)
// ---------------------------------------------------------------------------

export interface FiltresNotes {
  /** Bornes de période incluses (`AAAA-MM-JJ`). */
  du?: string;
  au?: string;
  auteurId?: string;
  modalite?: ModaliteNote;
  thematique?: Domaine;
  confidentialite?: ConfidentialiteNote;
  motsCles?: string;
}

export const FILTRES_VIDES: FiltresNotes = {};

/** Nombre de filtres actifs (hors mots-clés), pour l'indicateur du bouton « Filtres ». */
export function nombreFiltresActifs(f: FiltresNotes): number {
  return [f.du, f.au, f.auteurId, f.modalite, f.thematique, f.confidentialite].filter(Boolean).length;
}

/** Texte indexé d'une note (insensible aux accents, à la casse et à la ponctuation). */
export function texteIndexe(note: Pick<Note, 'contenu' | 'auteurNom' | 'modalite'>): string {
  return normaliser(`${note.contenu} ${note.auteurNom} ${LIBELLES_MODALITE_NOTE[note.modalite]}`);
}

/** Applique les filtres. Mots-clés : tous les mots doivent figurer (préfixes acceptés). */
export function filtrerNotes(notes: readonly NoteAvecId[], f: FiltresNotes): NoteAvecId[] {
  const mots = normaliser(f.motsCles).split(' ').filter(Boolean);
  return notes.filter((n) => {
    if (f.du || f.au) {
      const jour = jourDeNote(n);
      if (f.du && jour < f.du) return false;
      if (f.au && jour > f.au) return false;
    }
    if (f.auteurId && n.auteurId !== f.auteurId) return false;
    if (f.modalite && n.modalite !== f.modalite) return false;
    if (f.thematique && !n.thematiques.includes(f.thematique)) return false;
    if (f.confidentialite && n.confidentialite !== f.confidentialite) return false;
    if (mots.length > 0) {
      const mots_note = ` ${texteIndexe(n)}`;
      if (!mots.every((m) => mots_note.includes(` ${m}`))) return false;
    }
    return true;
  });
}

/** Auteurs présents dans les notes chargées (pour le filtre « intervenant »), triés par nom. */
export function auteursDesNotes(notes: readonly NoteAvecId[]): { id: string; nom: string }[] {
  const parId = new Map<string, string>();
  for (const n of notes) if (!parId.has(n.auteurId)) parId.set(n.auteurId, n.auteurNom || 'Auteur inconnu');
  return [...parId.entries()]
    .map(([id, nom]) => ({ id, nom }))
    .sort((a, b) => a.nom.localeCompare(b.nom, 'fr-CA'));
}

// ---------------------------------------------------------------------------
// Fenêtre de modification (24 h, auteur seul)
// ---------------------------------------------------------------------------

export interface EtatModification {
  modifiable: boolean;
  /** Temps restant (ms) avant la fin de la fenêtre ; 0 si expirée ou non applicable. */
  resteMs: number;
}

/**
 * L'auteur peut modifier sa note pendant 24 h après sa création (horloge du serveur ; ici estimée).
 * Un `creeLe` absent (écriture locale pas encore horodatée) compte comme « à l'instant ».
 */
export function etatModification(
  note: Pick<Note, 'auteurId' | 'creeLe'>,
  uid: string,
  maintenantMs: number,
): EtatModification {
  if (note.auteurId !== uid) return { modifiable: false, resteMs: 0 };
  const cree = note.creeLe ? enMillisecondes(note.creeLe) : maintenantMs;
  const reste = cree + DELAI_MODIFICATION_MS - maintenantMs;
  return reste > 0 ? { modifiable: true, resteMs: reste } : { modifiable: false, resteMs: 0 };
}

/** « 3 h 12 min », « 45 min », « moins d’une minute ». */
export function formaterDelaiRestant(resteMs: number): string {
  const minutes = Math.floor(resteMs / 60000);
  if (minutes < 1) return 'moins d’une minute';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

// ---------------------------------------------------------------------------
// Écriture
// ---------------------------------------------------------------------------

/**
 * Cercle effectif enregistré : vide pour une note d'équipe ; pour une note confidentielle,
 * l'auteur en tête (exigé par les règles), sans doublon, borné à 50.
 */
export function cercleEffectif(
  confidentialite: ConfidentialiteNote,
  cercle: readonly string[],
  auteurId: string,
): string[] {
  if (confidentialite === 'equipe') return [];
  return [...new Set([auteurId, ...cercle.filter(Boolean)])].slice(0, TAILLE_MAX_CERCLE);
}

/** Thématiques sans doublon, dans l'ordre canonique des domaines. */
export function thematiquesNormalisees(thematiques: readonly Domaine[]): Domaine[] {
  return DOMAINES.filter((d) => thematiques.includes(d));
}

/**
 * Nouvelle valeur de `dossier.dernierContactLe` après une note datée `dateNoteMs`,
 * ou `null` si elle ne doit pas changer (contact plus ancien que le dernier connu).
 * Une date dans le futur est ramenée à maintenant.
 */
export function nouveauDernierContact(
  actuelMs: number | null,
  dateNoteMs: number,
  maintenantMs: number,
): number | null {
  const date = Math.min(dateNoteMs, maintenantMs);
  if (actuelMs !== null && actuelMs >= date) return null;
  return date;
}

/** Une date de note est acceptable si elle n'est pas dans le futur (tolérance d'horloge de 5 min). */
export function dateNoteValide(date: Date, maintenantMs: number): boolean {
  return date.getTime() <= maintenantMs + TOLERANCE_FUTUR_MS;
}

/** En-tête d'un complément : la nouvelle note mentionne la note d'origine (date, heure et auteur). */
export function texteComplement(origine: Pick<Note, 'date' | 'auteurNom'>): string {
  return `Complément à la note du ${formaterDateHeure(origine.date)} (${origine.auteurNom || 'auteur inconnu'}) :

`;
}
