'use client';

/**
 * Hooks de lecture temps réel : `useDocument(ref)` et `useCollection(requete)`.
 *
 * - Abonnement `onSnapshot` avec les métadonnées (`includeMetadataChanges`) : on sait si les données
 *   viennent du cache local (`depuisCache`) et si des écritures locales attendent (`ecrituresEnAttente`).
 * - `null` = abonnement désactivé (ex. tant qu'un identifiant n'est pas connu, ou si `peut()` refuse).
 * - Erreurs traduites (`erreur.message` en français) ; `accesRefuse` vrai pour `permission-denied`.
 *
 * STABILITÉ : une référence ou une requête est un nouvel objet à chaque rendu. Les hooks les comparent
 * avec `refEqual` / `queryEqual` et ne se réabonnent que si elles changent réellement. Il est tout de
 * même recommandé de construire les requêtes dans un `useMemo` (coût de construction, lisibilité) :
 *
 * ```tsx
 * const requete = useMemo(
 *   () => (uid ? query(refs.taches(), where('assigneIds', 'array-contains', uid), orderBy('echeance')) : null),
 *   [uid],
 * );
 * const { donnees: taches, chargement, erreur } = useCollection(requete);
 * ```
 */
import { useEffect, useState } from 'react';
import {
  onSnapshot,
  queryEqual,
  refEqual,
  type DocumentReference,
  type DocumentData,
  type Query,
} from 'firebase/firestore';

import { traduireErreurFirestore, type ErreurDonnees } from '@/lib/firestore/erreurs';
import { signalerEcrituresEnAttente } from '@/lib/hors-ligne/ecritures';

interface EtatCommun {
  /** Premier instantané pas encore reçu. */
  chargement: boolean;
  erreur: ErreurDonnees | null;
  /** Raccourci : `erreur?.code === 'acces_refuse'`. */
  accesRefuse: boolean;
  /** Les données viennent du cache local (hors-ligne ou en attente du serveur). */
  depuisCache: boolean;
  /** Des écritures locales ne sont pas encore confirmées par le serveur. */
  ecrituresEnAttente: boolean;
}

export interface EtatDocument<T> extends EtatCommun {
  /** Document (avec `id` si la référence vient de `refs`), ou `null` s'il n'existe pas / pas encore chargé. */
  donnees: T | null;
  /** Le document existe (faux tant que `chargement`). */
  existe: boolean;
}

export interface EtatCollection<T> extends EtatCommun {
  donnees: T[];
}

/** Garde la même instance tant que la nouvelle valeur est « égale » à l'ancienne. */
function useStable<V>(valeur: V | null, egal: (a: V, b: V) => boolean): V | null {
  const [stable, setStable] = useState<V | null>(valeur);
  const identique =
    stable === valeur || (stable !== null && valeur !== null && egal(stable, valeur));
  if (!identique) {
    // Mise à jour d'état pendant le rendu : motif React documenté (« état dérivé »), sans effet.
    setStable(valeur);
    return valeur;
  }
  return stable;
}

const ETAT_INACTIF: EtatCommun = {
  chargement: false,
  erreur: null,
  accesRefuse: false,
  depuisCache: false,
  ecrituresEnAttente: false,
};

const DOCUMENT_INACTIF: EtatDocument<never> = { ...ETAT_INACTIF, donnees: null, existe: false };
const COLLECTION_VIDE: never[] = [];
const COLLECTION_INACTIVE: EtatCollection<never> = { ...ETAT_INACTIF, donnees: COLLECTION_VIDE };

/** Abonnement temps réel à un document. `ref === null` désactive l'abonnement. */
export function useDocument<T, D extends DocumentData = DocumentData>(
  ref: DocumentReference<T, D> | null,
): EtatDocument<T> {
  const stable = useStable(ref, refEqual);
  const [etat, setEtat] = useState<{ pour: DocumentReference<T, D>; valeur: EtatDocument<T> } | null>(
    null,
  );

  useEffect(() => {
    if (!stable) return;
    return onSnapshot(
      stable,
      { includeMetadataChanges: true },
      (instantane) => {
        const enAttente = instantane.metadata.hasPendingWrites;
        if (enAttente) signalerEcrituresEnAttente();
        setEtat({
          pour: stable,
          valeur: {
            donnees: instantane.exists() ? instantane.data() : null,
            existe: instantane.exists(),
            chargement: false,
            erreur: null,
            accesRefuse: false,
            depuisCache: instantane.metadata.fromCache,
            ecrituresEnAttente: enAttente,
          },
        });
      },
      (e) => {
        const erreur = traduireErreurFirestore(e);
        setEtat({
          pour: stable,
          valeur: {
            ...ETAT_INACTIF,
            donnees: null,
            existe: false,
            erreur,
            accesRefuse: erreur.code === 'acces_refuse',
          },
        });
      },
    );
  }, [stable]);

  if (!stable) return DOCUMENT_INACTIF;
  if (!etat || etat.pour !== stable) return { ...DOCUMENT_INACTIF, chargement: true };
  return etat.valeur;
}

/** Abonnement temps réel à une requête (ou collection). `requete === null` désactive l'abonnement. */
export function useCollection<T, D extends DocumentData = DocumentData>(
  requete: Query<T, D> | null,
): EtatCollection<T> {
  const stable = useStable(requete, queryEqual);
  const [etat, setEtat] = useState<{ pour: Query<T, D>; valeur: EtatCollection<T> } | null>(null);

  useEffect(() => {
    if (!stable) return;
    return onSnapshot(
      stable,
      { includeMetadataChanges: true },
      (instantane) => {
        const enAttente = instantane.metadata.hasPendingWrites;
        if (enAttente) signalerEcrituresEnAttente();
        setEtat({
          pour: stable,
          valeur: {
            donnees: instantane.docs.map((d) => d.data()),
            chargement: false,
            erreur: null,
            accesRefuse: false,
            depuisCache: instantane.metadata.fromCache,
            ecrituresEnAttente: enAttente,
          },
        });
      },
      (e) => {
        const erreur = traduireErreurFirestore(e);
        setEtat({
          pour: stable,
          valeur: {
            ...ETAT_INACTIF,
            donnees: COLLECTION_VIDE,
            erreur,
            accesRefuse: erreur.code === 'acces_refuse',
          },
        });
      },
    );
  }, [stable]);

  if (!stable) return COLLECTION_INACTIVE;
  if (!etat || etat.pour !== stable) return { ...COLLECTION_INACTIVE, chargement: true };
  return etat.valeur;
}
