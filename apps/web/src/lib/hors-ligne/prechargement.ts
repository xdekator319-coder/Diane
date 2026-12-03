'use client';

/**
 * Pré-chargement d'un dossier pour un usage hors-ligne (terrain).
 *
 * `prechargerDossier(dossierId, acteur)` lit le dossier puis chaque sous-collection que l'acteur a le
 * droit de lire (selon `peut()` et avec les filtres exigés par les règles) : les documents entrent
 * dans le cache persistant Firestore et restent consultables sans réseau.
 * La liste des dossiers « disponibles hors-ligne » de l'appareil est mémorisée (localStorage, par
 * utilisateur, identifiants et numéros seulement — aucune donnée nominative) et purgée à la déconnexion.
 *
 * Limite : le cache Firestore est soumis à une éviction LRU (40 Mo par défaut). Un dossier pré-chargé
 * il y a longtemps peut devoir être rechargé : la date de pré-chargement est affichée à cet effet.
 */
import { useSyncExternalStore } from 'react';
import { peut, type Acteur, type ContextePermission } from '@diane/shared';
import { getDoc, getDocs, query, where, type Query } from 'firebase/firestore';

import { refs } from '@/lib/firestore/refs';

export interface DossierHorsLigne {
  id: string;
  numero: string;
  /** Millisecondes. */
  prechargeLe: number;
}

export interface ResultatPrechargement {
  ok: boolean;
  /** Nombre de documents mis en cache (dossier compris). */
  documents: number;
  /** Sous-collections non chargées (refus ou erreur). */
  echecs: string[];
}

const PREFIXE = 'diane.dossiersHorsLigne.';
const abonnes = new Set<() => void>();
const cacheLecture = new Map<string, { brut: string | null; valeur: DossierHorsLigne[] }>();
const VIDE: DossierHorsLigne[] = [];

function lire(uid: string): DossierHorsLigne[] {
  if (typeof localStorage === 'undefined') return VIDE;
  const brut = localStorage.getItem(PREFIXE + uid);
  const enCache = cacheLecture.get(uid);
  if (enCache && enCache.brut === brut) return enCache.valeur;
  let valeur: DossierHorsLigne[] = VIDE;
  try {
    const analyse: unknown = brut ? JSON.parse(brut) : [];
    if (Array.isArray(analyse)) valeur = analyse as DossierHorsLigne[];
  } catch {
    valeur = VIDE;
  }
  cacheLecture.set(uid, { brut, valeur });
  return valeur;
}

function ecrire(uid: string, liste: DossierHorsLigne[]): void {
  localStorage.setItem(PREFIXE + uid, JSON.stringify(liste));
  for (const a of abonnes) a();
}

/** Liste des dossiers marqués « disponibles hors-ligne » pour cet utilisateur sur cet appareil. */
export function dossiersHorsLigne(uid: string): DossierHorsLigne[] {
  return lire(uid);
}

/** Retire un dossier de la liste (le cache Firestore l'évincera progressivement). */
export function retirerDossierHorsLigne(uid: string, dossierId: string): void {
  ecrire(
    uid,
    lire(uid).filter((d) => d.id !== dossierId),
  );
}

/** Efface toutes les listes de l'appareil (déconnexion). */
export function oublierDossiersHorsLigne(): void {
  if (typeof localStorage === 'undefined') return;
  for (let i = localStorage.length - 1; i >= 0; i--) {
    const cle = localStorage.key(i);
    if (cle?.startsWith(PREFIXE)) localStorage.removeItem(cle);
  }
  cacheLecture.clear();
  for (const a of abonnes) a();
}

function abonner(rappel: () => void): () => void {
  abonnes.add(rappel);
  const surStockage = (e: StorageEvent) => {
    if (e.key === null || e.key.startsWith(PREFIXE)) rappel();
  };
  window.addEventListener('storage', surStockage);
  return () => {
    abonnes.delete(rappel);
    window.removeEventListener('storage', surStockage);
  };
}

/** Hook : dossiers disponibles hors-ligne de l'utilisateur (`uid` null → liste vide). */
export function useDossiersHorsLigne(uid: string | null): DossierHorsLigne[] {
  return useSyncExternalStore(
    abonner,
    () => (uid ? lire(uid) : VIDE),
    () => VIDE,
  );
}

/**
 * Pré-charge un dossier et ses sous-collections autorisées dans le cache local.
 * À appeler en ligne (sinon seules les données déjà en cache sont relues).
 */
export async function prechargerDossier(
  dossierId: string,
  acteur: Acteur,
  configuration?: ContextePermission['config'],
): Promise<ResultatPrechargement> {
  const instantane = await getDoc(refs.dossier(dossierId));
  if (!instantane.exists()) return { ok: false, documents: 0, echecs: ['dossier'] };
  const dossier = instantane.data();
  const ctx: ContextePermission = {
    dossier: { equipeIds: dossier.equipeIds, beneficiaireUid: dossier.beneficiaireUid },
    config: configuration,
  };
  const p = (c: Parameters<typeof peut>[1], extra: Partial<ContextePermission> = {}) =>
    peut(acteur, c, { ...ctx, ...extra });

  const requetes: [string, Query][] = [];
  const ajouter = (nom: string, q: Query) => requetes.push([nom, q]);

  if (p('dossier.lireBase')) {
    ajouter('contacts', refs.contacts(dossierId));
    ajouter('foyer', refs.foyer(dossierId));
    ajouter('consentements', refs.consentements(dossierId));
  }
  if (p('dossier.lireSensible')) {
    ajouter('evaluations', refs.evaluations(dossierId));
    ajouter('historique', refs.historique(dossierId));
  }
  if (p('document.lire', { document: { sensibilite: 'administratif' } })) {
    ajouter(
      'documents (administratifs)',
      query(refs.documents(dossierId), where('sensibilite', '==', 'administratif')),
    );
  }
  if (p('document.lire', { document: { sensibilite: 'sensible' } })) {
    ajouter(
      'documents (sensibles)',
      query(refs.documents(dossierId), where('sensibilite', '==', 'sensible')),
    );
  }
  if (p('note.lire', { note: { confidentialite: 'equipe', cercle: [], auteurId: '' } })) {
    ajouter('notes', query(refs.notes(dossierId), where('confidentialite', '==', 'equipe')));
  }
  // Notes confidentielles : seulement celles dont l'acteur fait partie du cercle (filtre exigé par les règles).
  if (p('note.lire', { note: { confidentialite: 'confidentielle', cercle: [acteur.uid], auteurId: '' } })) {
    ajouter(
      'notes confidentielles',
      query(
        refs.notes(dossierId),
        where('confidentialite', '==', 'confidentielle'),
        where('cercle', 'array-contains', acteur.uid),
      ),
    );
  }
  if (p('plan.lire')) {
    ajouter('objectifs', refs.objectifs(dossierId));
    ajouter('etapes', refs.etapes(dossierId));
    ajouter('planRevisions', refs.planRevisions(dossierId));
  }
  if (p('orientation.lire')) ajouter('orientations', refs.orientations(dossierId));
  if (p('message.lire')) ajouter('messages', refs.messages(dossierId));
  if (p('agenda.lire')) {
    ajouter('rendez-vous', query(refs.rendezVous(), where('dossierId', '==', dossierId)));
  }

  const resultats = await Promise.allSettled(requetes.map(([, q]) => getDocs(q)));
  let documents = 1;
  const echecs: string[] = [];
  resultats.forEach((r, i) => {
    if (r.status === 'fulfilled') documents += r.value.size;
    else echecs.push(requetes[i]![0]);
  });

  const liste = lire(acteur.uid).filter((d) => d.id !== dossierId);
  liste.push({ id: dossierId, numero: dossier.numero, prechargeLe: Date.now() });
  ecrire(acteur.uid, liste);

  return { ok: echecs.length === 0, documents, echecs };
}
