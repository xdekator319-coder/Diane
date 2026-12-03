'use client';

/**
 * File de téléversement hors-ligne (ARCHITECTURE §7).
 *
 * Un fichier choisi sans réseau (numérisation sur le terrain) est CHIFFRÉ (AES-GCM 256, clé non
 * extractible) puis stocké dans IndexedDB. La file est vidée automatiquement :
 * - au retour du réseau (événement `online`) ;
 * - au démarrage d'une session authentifiée (`demarrerFileTeleversement`, appelé par la coquille) ;
 * - juste après une mise en file si l'appareil est en ligne.
 *
 * Le document de métadonnées Firestore (`dossiers/{id}/documents/{documentId}`) doit avoir été créé
 * AVANT la mise en file (hors-ligne, il est lui-même en file Firestore) : l'API le relit avec le jeton
 * de l'appelant. On attend donc la synchronisation Firestore avant chaque envoi, et `introuvable` est
 * traité comme transitoire (quelques tentatives).
 */
import { useSyncExternalStore } from 'react';
import { waitForPendingWrites } from 'firebase/firestore';
import { clear, createStore, del, get, set, values, type UseStore } from 'idb-keyval';

import { ErreurApi, televerserFichier } from '@/lib/api';
import { obtenirFirestore } from '@/lib/firebase';
import { chiffrer, dechiffrer, obtenirCle, oublierCle } from '@/lib/hors-ligne/chiffrement';

/** Élément stocké (contenu chiffré). */
interface ElementStocke {
  id: string;
  dossierId: string;
  documentId: string;
  nom: string;
  type: string;
  taille: number;
  ajouteLe: number;
  tentatives: number;
  /** Message d'erreur (français) de la dernière tentative. */
  erreur: string | null;
  /** Erreur définitive : plus de tentative automatique (relance manuelle possible). */
  bloque: boolean;
  iv: Uint8Array;
  donnees: ArrayBuffer;
}

/** Élément exposé à l'interface (sans le contenu). */
export type ElementFile = Omit<ElementStocke, 'iv' | 'donnees'>;

/** Nombre maximal de tentatives automatiques pour une erreur « introuvable » (métadonnées pas encore synchronisées). */
const MAX_TENTATIVES_INTROUVABLE = 5;
const CODES_DEFINITIFS = new Set([
  'acces_refuse',
  'type_fichier_refuse',
  'fichier_trop_volumineux',
  'requete_invalide',
  'module_inactif',
  'compte_inactif',
]);

let magasinFile: UseStore | undefined;
function magasin(): UseStore {
  magasinFile ??= createStore('diane-televersements', 'file');
  return magasinFile;
}

const contexte = (e: { dossierId: string; documentId: string }) => `${e.dossierId}/${e.documentId}`;

// --- Petit magasin réactif ------------------------------------------------

let instantane: { elements: ElementFile[]; enCours: boolean } = { elements: [], enCours: false };
const abonnes = new Set<() => void>();

function publier(partiel: Partial<typeof instantane>): void {
  instantane = { ...instantane, ...partiel };
  for (const a of abonnes) a();
}

async function rafraichir(): Promise<void> {
  try {
    const tous = await values<ElementStocke>(magasin());
    publier({
      elements: tous
        .map(({ iv: _iv, donnees: _d, ...meta }) => meta)
        .sort((a, b) => a.ajouteLe - b.ajouteLe),
    });
  } catch {
    /* IndexedDB indisponible (navigation privée stricte) : file vide */
  }
}

// --- API publique ----------------------------------------------------------

/**
 * Met un fichier en file (chiffré). Tente aussitôt l'envoi si l'appareil est en ligne.
 * Renvoie l'identifiant de l'élément.
 */
export async function mettreEnFileTeleversement(entree: {
  dossierId: string;
  documentId: string;
  blob: Blob;
  nom: string;
}): Promise<string> {
  const cle = await obtenirCle();
  const contenu = await entree.blob.arrayBuffer();
  const { iv, donnees } = await chiffrer(cle, contenu, contexte(entree));
  const id = `${entree.dossierId}/${entree.documentId}`;
  const element: ElementStocke = {
    id,
    dossierId: entree.dossierId,
    documentId: entree.documentId,
    nom: entree.nom,
    type: entree.blob.type || 'application/octet-stream',
    taille: entree.blob.size,
    ajouteLe: Date.now(),
    tentatives: 0,
    erreur: null,
    bloque: false,
    iv,
    donnees,
  };
  await set(id, element, magasin());
  await rafraichir();
  if (navigator.onLine) void viderFileTeleversement();
  return id;
}

let vidageEnCours: Promise<void> | null = null;

/** Envoie les éléments en attente (un seul vidage à la fois, y compris entre onglets si possible). */
export function viderFileTeleversement(options: { inclureBloques?: boolean } = {}): Promise<void> {
  if (vidageEnCours) return vidageEnCours;
  const executer = async () => {
    publier({ enCours: true });
    try {
      await vider(options.inclureBloques === true);
    } finally {
      publier({ enCours: false });
      await rafraichir();
    }
  };
  const avecVerrou =
    typeof navigator !== 'undefined' && navigator.locks
      ? () => navigator.locks.request('diane-file-televersement', { ifAvailable: true }, (verrou) =>
          verrou ? executer() : undefined,
        )
      : executer;
  vidageEnCours = Promise.resolve(avecVerrou()).finally(() => {
    vidageEnCours = null;
  }) as Promise<void>;
  return vidageEnCours;
}

async function vider(inclureBloques: boolean): Promise<void> {
  if (!navigator.onLine) return;
  const elements = (await values<ElementStocke>(magasin())).sort((a, b) => a.ajouteLe - b.ajouteLe);
  if (elements.length === 0) return;
  // Les métadonnées Firestore doivent être synchronisées avant l'envoi (délai borné).
  try {
    await Promise.race([
      waitForPendingWrites(obtenirFirestore()),
      new Promise((r) => setTimeout(r, 15_000)),
    ]);
  } catch {
    /* on tente quand même */
  }
  const cle = await obtenirCle();
  for (const element of elements) {
    if (!navigator.onLine) return;
    if (element.bloque && !inclureBloques) continue;
    try {
      const contenu = await dechiffrer(cle, { iv: element.iv, donnees: element.donnees }, contexte(element));
      await televerserFichier(
        element.dossierId,
        element.documentId,
        new Blob([contenu], { type: element.type }),
        element.nom,
      );
      await del(element.id, magasin());
    } catch (e) {
      const tentatives = element.tentatives + 1;
      let bloque = false;
      let message = 'Le téléversement a échoué.';
      if (e instanceof ErreurApi) {
        message = e.message;
        bloque =
          CODES_DEFINITIFS.has(e.code) || (e.code === 'introuvable' && tentatives >= MAX_TENTATIVES_INTROUVABLE);
      } else if (e instanceof DOMException && e.name === 'OperationError') {
        // Déchiffrement impossible (clé perdue ou contenu altéré) : irrécupérable.
        message = 'Le fichier local est illisible (clé de l’appareil renouvelée). Téléversez-le de nouveau.';
        bloque = true;
      }
      await set(element.id, { ...element, tentatives, erreur: message, bloque }, magasin());
      if (e instanceof ErreurApi && (e.code === 'hors_ligne' || e.code === 'reseau')) return;
    }
  }
}

/** Relance un élément (ou tous) y compris ceux en erreur définitive. */
export async function relancerTeleversement(id?: string): Promise<void> {
  if (id) {
    const element = await get<ElementStocke>(id, magasin());
    if (element) await set(id, { ...element, bloque: false, erreur: null }, magasin());
  } else {
    for (const element of await values<ElementStocke>(magasin())) {
      await set(element.id, { ...element, bloque: false, erreur: null }, magasin());
    }
  }
  await rafraichir();
  await viderFileTeleversement({ inclureBloques: true });
}

/** Retire un élément de la file (abandon). */
export async function retirerDeLaFile(id: string): Promise<void> {
  await del(id, magasin());
  await rafraichir();
}

/** Purge complète (déconnexion) : file et clé de chiffrement. */
export async function purgerFileTeleversement(): Promise<void> {
  try {
    await clear(magasin());
    await oublierCle();
  } finally {
    await rafraichir();
  }
}

let demarree = false;

/**
 * Démarre la surveillance (idempotent) : lecture de la file, vidage immédiat et au retour du réseau.
 * Appelé par la coquille une fois la session prête (un jeton est nécessaire pour l'API).
 */
export function demarrerFileTeleversement(): void {
  if (demarree || typeof window === 'undefined') return;
  demarree = true;
  window.addEventListener('online', () => void viderFileTeleversement());
  void rafraichir().then(() => viderFileTeleversement());
}

function abonner(rappel: () => void): () => void {
  abonnes.add(rappel);
  return () => abonnes.delete(rappel);
}

const INSTANTANE_SERVEUR = { elements: [] as ElementFile[], enCours: false };

/**
 * Hook : éléments en attente, erreurs et actions.
 * ```tsx
 * const { elements, erreurs, enCours, relancer, retirer } = useFileTeleversement();
 * ```
 */
export function useFileTeleversement() {
  const etat = useSyncExternalStore(
    abonner,
    () => instantane,
    () => INSTANTANE_SERVEUR,
  );
  return {
    elements: etat.elements,
    erreurs: etat.elements.filter((e) => e.erreur !== null),
    enCours: etat.enCours,
    relancer: relancerTeleversement,
    retirer: retirerDeLaFile,
  };
}
