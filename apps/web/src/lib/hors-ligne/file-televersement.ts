'use client';

/**
 * File de téléversement hors-ligne (ARCHITECTURE §7).
 *
 * Un fichier choisi sans réseau (numérisation sur le terrain) est CHIFFRÉ (AES-GCM 256, clé non
 * extractible) puis stocké dans IndexedDB. Ses libellés sensibles (nom du fichier, message d'erreur)
 * sont chiffrés eux aussi ; seuls des champs techniques restent en clair (voir `stockage-file.ts`,
 * qui décrit aussi la migration douce de l'ancien format).
 *
 * La file est vidée automatiquement :
 * - au retour du réseau (événement `online`) et quand la page redevient visible ;
 * - au démarrage d'une session authentifiée (`demarrerFileTeleversement`, appelé par la coquille) ;
 * - juste après une mise en file si l'appareil est en ligne ;
 * - périodiquement tant qu'il reste des échecs transitoires (recul exponentiel plafonné, `reprise.ts`).
 *
 * Un seul vidage à la fois (verrou Web Locks entre onglets) ; une relance pendant un vidage est
 * mémorisée et enchaînée dès la fin du vidage courant. Les onglets se préviennent des changements par
 * `BroadcastChannel` (`diffusion.ts`, messages sans donnée).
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
import { creerDiffusionFile, type DiffusionFile } from '@/lib/hors-ligne/diffusion';
import { creerPlanificateurReprise, type PlanificateurReprise } from '@/lib/hors-ligne/reprise';
import {
  champsTechniques,
  chiffrerLibelles,
  construireElementV2,
  contexteContenu,
  dechiffrerLibelles,
  estEnEchecTransitoire,
  estFormatHistorique,
  lireLibelles,
  migrerElement,
  NOM_ILLISIBLE,
  type ElementClair,
  type ElementStocke,
  type ElementStockeV2,
  type LibellesElement,
} from '@/lib/hors-ligne/stockage-file';

/** Élément exposé à l'interface (sans le contenu, libellés déchiffrés). */
export type ElementFile = ElementClair;

/** Nombre maximal de tentatives automatiques pour une erreur « introuvable » (métadonnées pas encore synchronisées). */
const MAX_TENTATIVES_INTROUVABLE = 5;
const CODES_DEFINITIFS = new Set([
  'acces_refuse',
  'type_fichier_refuse',
  'fichier_trop_volumineux',
  'requete_invalide',
  'module_inactif',
  'compte_inactif',
  // N-11 : dossier clos, refusé ou archivé (409), ou plafond quotidien de dépôts atteint (429). Une
  // reprise automatique échouerait de la même façon : l'élément attend une relance manuelle ou un abandon.
  'conflit',
  'quota_depasse',
]);
/** Précisions ajoutées au message du serveur pour les blocages N-11. */
const CONSEILS: Partial<Record<string, string>> = {
  conflit: 'Retirez ce fichier de la file, ou relancez-le si le dossier a été rouvert.',
  quota_depasse: 'Relancez l’envoi demain.',
};
const NOM_VERROU = 'diane-file-televersement';
const MESSAGE_ILLISIBLE =
  'Le fichier local est illisible (clé de l’appareil renouvelée). Téléversez-le de nouveau.';

let magasinFile: UseStore | undefined;
function magasin(): UseStore {
  magasinFile ??= createStore('diane-televersements', 'file');
  return magasinFile;
}

const enLigne = () => typeof navigator === 'undefined' || navigator.onLine;
const ignorer = () => undefined;

async function lireTous(): Promise<ElementStocke[]> {
  const tous = await values<ElementStocke | undefined>(magasin());
  return tous.filter((e): e is ElementStocke => !!e).sort((a, b) => a.ajouteLe - b.ajouteLe);
}

/**
 * Classe l'erreur d'une tentative : message (français), blocage définitif, et interruption du vidage
 * (réseau perdu : inutile de tenter les éléments suivants).
 */
export function classerErreurTeleversement(
  e: unknown,
  tentatives: number,
): { message: string; bloque: boolean; interrompre: boolean } {
  if (e instanceof ErreurApi) {
    const conseil = CONSEILS[e.code];
    return {
      message: conseil ? `${e.message} ${conseil}` : e.message,
      bloque:
        CODES_DEFINITIFS.has(e.code) ||
        (e.code === 'introuvable' && tentatives >= MAX_TENTATIVES_INTROUVABLE),
      interrompre: e.code === 'hors_ligne' || e.code === 'reseau',
    };
  }
  if (e instanceof DOMException && e.name === 'OperationError') {
    // Déchiffrement impossible (clé perdue ou contenu altéré) : irrécupérable.
    return { message: MESSAGE_ILLISIBLE, bloque: true, interrompre: false };
  }
  return { message: 'Le téléversement a échoué.', bloque: false, interrompre: false };
}

// --- Petit magasin réactif ------------------------------------------------

let instantane: { elements: ElementFile[]; enCours: boolean } = { elements: [], enCours: false };
const abonnes = new Set<() => void>();

function publier(partiel: Partial<typeof instantane>): void {
  instantane = { ...instantane, ...partiel };
  for (const a of abonnes) a();
}

// --- Reprise périodique et diffusion entre onglets (actives après `demarrerFileTeleversement`) ---

let reprise: PlanificateurReprise | null = null;
let diffusion: DiffusionFile | null = null;

/** Prévient les autres onglets que la file a changé (aucune donnée transmise). */
function signalerChangement(): void {
  diffusion?.signaler();
}

let numeroLecture = 0;
const migrationsEnCours = new Set<string>();

/** Relit IndexedDB, déchiffre les libellés, migre l'ancien format et notifie les abonnés. */
async function rafraichir(): Promise<void> {
  const numero = ++numeroLecture;
  try {
    const tous = await lireTous();
    let elements: ElementFile[] = [];
    if (tous.length > 0) {
      const cle = await obtenirCle();
      elements = await Promise.all(
        tous.map(async (e) => ({ ...champsTechniques(e), ...(await lireLibelles(cle, e)) })),
      );
      const historiques = tous.filter(estFormatHistorique);
      if (historiques.length > 0)
        void migrerFormatHistorique(
          cle,
          historiques.map((e) => e.id),
        ).catch(ignorer);
    }
    // Une lecture plus récente a pu se terminer avant celle-ci : on ne publie pas d'état périmé.
    if (numero === numeroLecture) publier({ elements });
  } catch {
    /* IndexedDB indisponible (navigation privée stricte) : file vide */
  }
  reprise?.evaluer();
}

/**
 * Réécrit au format 2 (libellés chiffrés) les éléments encore au format historique.
 * Relecture juste avant l'écriture : un élément retiré ou déjà migré entre-temps est laissé tel quel.
 */
async function migrerFormatHistorique(cle: CryptoKey, ids: string[]): Promise<number> {
  let migres = 0;
  for (const id of ids) {
    if (migrationsEnCours.has(id)) continue;
    migrationsEnCours.add(id);
    try {
      const actuel = await get<ElementStocke>(id, magasin());
      if (!actuel || !estFormatHistorique(actuel)) continue;
      const migre = await migrerElement(cle, actuel);
      const verifie = await get<ElementStocke>(id, magasin());
      if (!verifie || !estFormatHistorique(verifie) || verifie.tentatives !== actuel.tentatives) continue;
      await set(id, migre, magasin());
      migres += 1;
    } finally {
      migrationsEnCours.delete(id);
    }
  }
  if (migres > 0) signalerChangement();
  return migres;
}

/**
 * Écrit l'état d'un élément au format 2 en conservant son contenu chiffré. Les libellés sont chiffrés
 * AVANT la relecture : l'écriture suit immédiatement celle-ci, ce qui évite de recréer un élément
 * retiré entre-temps (abandon pendant un envoi).
 */
async function ecrireEtat(
  cle: CryptoKey,
  id: string,
  champs: { tentatives?: number; bloque: boolean },
  libelles: LibellesElement,
): Promise<void> {
  const cible = await get<ElementStocke>(id, magasin());
  if (!cible) return;
  const chiffres = await chiffrerLibelles(cle, cible, libelles);
  const actuel = await get<ElementStocke>(id, magasin());
  if (!actuel) return;
  const element: ElementStockeV2 = {
    v: 2,
    ...champsTechniques(actuel),
    tentatives: champs.tentatives ?? actuel.tentatives,
    bloque: champs.bloque,
    libelles: chiffres,
    iv: actuel.iv,
    donnees: actuel.donnees,
  };
  await set(id, element, magasin());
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
  const chiffre = await chiffrer(cle, contenu, contexteContenu(entree));
  const id = `${entree.dossierId}/${entree.documentId}`;
  const element = await construireElementV2(
    cle,
    {
      id,
      dossierId: entree.dossierId,
      documentId: entree.documentId,
      type: entree.blob.type || 'application/octet-stream',
      taille: entree.blob.size,
      ajouteLe: Date.now(),
      tentatives: 0,
      bloque: false,
    },
    { nom: entree.nom, erreur: null },
    chiffre,
  );
  await set(id, element, magasin());
  await rafraichir();
  signalerChangement();
  // Un vidage en cours a déjà lu la file : on demande une repasse pour inclure ce nouvel élément.
  if (enLigne()) void demanderPassage(false).catch(ignorer);
  return id;
}

let vidageEnCours: Promise<void> | null = null;
/** Repasse demandée pendant un vidage (`null` : aucune ; sinon, inclure les éléments bloqués ?). */
let repasseDemandee: boolean | null = null;

/**
 * Envoie les éléments en attente (un seul vidage à la fois, y compris entre onglets si possible).
 * Avec `inclureBloques` (relance manuelle) pendant un vidage en cours, une repasse est enchaînée dès
 * la fin de celui-ci : la promesse renvoyée ne se résout qu'après cette repasse.
 */
export function viderFileTeleversement(options: { inclureBloques?: boolean } = {}): Promise<void> {
  const inclureBloques = options.inclureBloques === true;
  if (vidageEnCours) {
    if (inclureBloques) repasseDemandee = true;
    return vidageEnCours;
  }
  vidageEnCours = (async () => {
    publier({ enCours: true });
    let inclure = inclureBloques;
    try {
      for (;;) {
        const succes = await executerPassage(inclure);
        if (succes > 0) reprise?.signalerSucces();
        if (repasseDemandee === null) break;
        inclure = repasseDemandee;
        repasseDemandee = null;
      }
    } finally {
      repasseDemandee = null;
      vidageEnCours = null;
      publier({ enCours: false });
      await rafraichir();
    }
  })();
  return vidageEnCours;
}

/** Demande un passage : lance un vidage, ou mémorise une repasse si un vidage est en cours. */
function demanderPassage(inclureBloques: boolean): Promise<void> {
  if (vidageEnCours) {
    repasseDemandee = (repasseDemandee ?? false) || inclureBloques;
    return vidageEnCours;
  }
  return viderFileTeleversement({ inclureBloques });
}

/**
 * Un passage sous verrou inter-onglets. Passage automatique : abandonné si un autre onglet vide déjà
 * la file (`ifAvailable`). Relance manuelle : attend la fin du vidage de l'autre onglet.
 */
async function executerPassage(inclureBloques: boolean): Promise<number> {
  if (typeof navigator !== 'undefined' && navigator.locks) {
    return await navigator.locks.request(
      NOM_VERROU,
      inclureBloques ? {} : { ifAvailable: true },
      (verrou): Promise<number> => (verrou ? vider(inclureBloques) : Promise.resolve(0)),
    );
  }
  return vider(inclureBloques);
}

/** Envoie les éléments éligibles ; renvoie le nombre d'envois réussis. */
async function vider(inclureBloques: boolean): Promise<number> {
  if (!enLigne()) return 0;
  const elements = (await lireTous()).filter((e) => inclureBloques || !e.bloque);
  if (elements.length === 0) return 0;
  // Les métadonnées Firestore doivent être synchronisées avant l'envoi (délai borné).
  try {
    await Promise.race([waitForPendingWrites(obtenirFirestore()), new Promise((r) => setTimeout(r, 15_000))]);
  } catch {
    /* on tente quand même */
  }
  const cle = await obtenirCle();
  let succes = 0;
  for (const { id } of elements) {
    if (!enLigne()) return succes;
    // Relecture : l'élément a pu être retiré, relancé ou migré depuis la lecture de la file.
    const element = await get<ElementStocke>(id, magasin());
    if (!element || (element.bloque && !inclureBloques)) continue;
    let nom = NOM_ILLISIBLE;
    try {
      const libelles = estFormatHistorique(element)
        ? { nom: element.nom, erreur: element.erreur }
        : await dechiffrerLibelles(cle, element);
      nom = libelles.nom;
      const contenu = await dechiffrer(
        cle,
        { iv: element.iv, donnees: element.donnees },
        contexteContenu(element),
      );
      await televerserFichier(
        element.dossierId,
        element.documentId,
        new Blob([contenu], { type: element.type }),
        nom,
      );
      await del(id, magasin());
      succes += 1;
      signalerChangement();
    } catch (e) {
      const tentatives = element.tentatives + 1;
      const { message, bloque, interrompre } = classerErreurTeleversement(e, tentatives);
      await ecrireEtat(cle, id, { tentatives, bloque }, { nom, erreur: message });
      signalerChangement();
      if (interrompre) return succes;
    }
  }
  return succes;
}

/** Relance un élément (ou tous) y compris ceux en erreur définitive. */
export async function relancerTeleversement(id?: string): Promise<void> {
  const cle = await obtenirCle();
  const cibles = id ? [await get<ElementStocke>(id, magasin())] : await lireTous();
  for (const element of cibles) {
    if (!element) continue;
    const { nom } = await lireLibelles(cle, element);
    await ecrireEtat(cle, element.id, { bloque: false }, { nom, erreur: null });
  }
  await rafraichir();
  signalerChangement();
  await demanderPassage(true);
}

/** Retire un élément de la file (abandon). */
export async function retirerDeLaFile(id: string): Promise<void> {
  await del(id, magasin());
  await rafraichir();
  signalerChangement();
}

/** Purge complète (déconnexion) : file et clé de chiffrement. */
export async function purgerFileTeleversement(): Promise<void> {
  try {
    await clear(magasin());
    await oublierCle();
  } finally {
    await rafraichir();
    signalerChangement();
  }
}

/** Reste-t-il des éléments à envoyer (non bloqués) ? */
const aDesElementsAEnvoyer = () => instantane.elements.some((e) => !e.bloque);

let arreter: (() => void) | null = null;

/**
 * Démarre la surveillance (idempotent) : lecture (et migration) de la file, vidage immédiat, au retour
 * du réseau, au retour de la page au premier plan, et reprise périodique des échecs transitoires.
 * Appelé par la coquille une fois la session prête (un jeton est nécessaire pour l'API).
 * Renvoie la promesse du premier passage (lecture + vidage), pour qui doit l'attendre (tests).
 */
export function demarrerFileTeleversement(): Promise<void> {
  if (arreter || typeof window === 'undefined') return Promise.resolve();
  const vidageAuto = () => void viderFileTeleversement().catch(ignorer);
  const surEnLigne = () => vidageAuto();
  const surHorsLigne = () => reprise?.evaluer();
  const surVisibilite = () => {
    if (document.visibilityState !== 'visible') return;
    void rafraichir().then(() => {
      if (enLigne() && aDesElementsAEnvoyer()) vidageAuto();
    });
  };
  reprise = creerPlanificateurReprise({
    declencher: vidageAuto,
    estEnLigne: enLigne,
    aDesEchecsTransitoires: () => instantane.elements.some(estEnEchecTransitoire),
  });
  diffusion = creerDiffusionFile(() => void rafraichir());
  window.addEventListener('online', surEnLigne);
  window.addEventListener('offline', surHorsLigne);
  document.addEventListener('visibilitychange', surVisibilite);
  arreter = () => {
    window.removeEventListener('online', surEnLigne);
    window.removeEventListener('offline', surHorsLigne);
    document.removeEventListener('visibilitychange', surVisibilite);
    reprise?.arreter();
    diffusion?.fermer();
    reprise = null;
    diffusion = null;
    arreter = null;
  };
  return rafraichir()
    .then(() => viderFileTeleversement())
    .catch(ignorer);
}

/** Arrête la surveillance : écouteurs, minuterie de reprise et canal inter-onglets (idempotent). */
export function arreterFileTeleversement(): void {
  arreter?.();
}

/** Relit la file dans IndexedDB et renvoie le nombre d'éléments (même si la surveillance n'est pas démarrée). */
export async function compterFileTeleversement(): Promise<number> {
  await rafraichir();
  return instantane.elements.length;
}

/** Instantané courant de la file (hors React). */
export function etatFileTeleversement(): { elements: ElementFile[]; enCours: boolean } {
  return instantane;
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
