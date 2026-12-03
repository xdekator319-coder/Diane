/**
 * Aides d'écriture Firestore.
 *
 * RÈGLE D'OR (hors-ligne) : n'attendez jamais (`await`) une écriture Firestore pour faire avancer
 * l'interface. La promesse ne se résout qu'à l'accusé du serveur : hors-ligne, elle reste en attente
 * jusqu'au retour du réseau, alors que l'écriture est déjà appliquée au cache local (et visible
 * dans les `useCollection`/`useDocument`). Les aides ci-dessous renvoient donc immédiatement l'`id` et
 * une promesse `confirmation` facultative (pour afficher « synchronisé » ou une erreur de règles).
 */
import type { AvecId } from '@diane/shared';
import {
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  type CollectionReference,
  type DocumentData,
  type DocumentReference,
  type FieldValue,
  type UpdateData,
  type WithFieldValue,
  type WriteBatch,
} from 'firebase/firestore';
import { toast } from 'sonner';

import { obtenirFirestore } from '@/lib/firebase';
import { traduireErreurFirestore } from '@/lib/firestore/erreurs';
import { suivreEcriture } from '@/lib/hors-ligne/ecritures';

/** Champs d'audit d'un document créé : `creeLe`, `creePar`, `modifieLe`, `modifiePar` (horodatages serveur). */
export function champsCreation(uid: string): {
  creeLe: FieldValue;
  creePar: string;
  modifieLe: FieldValue;
  modifiePar: string;
} {
  return { creeLe: serverTimestamp(), creePar: uid, modifieLe: serverTimestamp(), modifiePar: uid };
}

/** Champs d'audit d'une modification : `modifieLe`, `modifiePar`. */
export function champsModification(uid: string): { modifieLe: FieldValue; modifiePar: string } {
  return { modifieLe: serverTimestamp(), modifiePar: uid };
}

/** Nouveau lot d'écritures atomique (max. 500 opérations). Validez-le avec `validerLot(lot)`. */
export function nouveauLot(): WriteBatch {
  return writeBatch(obtenirFirestore());
}

/** Résultat d'une écriture non bloquante. */
export interface ResultatEcriture {
  id: string;
  /** Se résout à la confirmation du serveur (jamais hors-ligne avant le retour du réseau). */
  confirmation: Promise<void>;
}

/** Options communes. */
export interface OptionsEcriture {
  /** Ajoute l'opération à ce lot au lieu d'écrire immédiatement (c'est alors à vous de `validerLot`). */
  lot?: WriteBatch;
  /**
   * Message affiché (toast) si le serveur refuse l'écriture. Défaut : message générique.
   * `false` : aucun toast (gérez `confirmation` vous-même).
   */
  messageErreur?: string | false;
}

function signalerRefus(e: unknown, message: string | false | undefined): never {
  const erreur = traduireErreurFirestore(e);
  if (message !== false) {
    toast.error(message ?? 'La modification n’a pas pu être enregistrée.', {
      description: erreur.code === 'acces_refuse' ? 'Action non autorisée.' : erreur.message,
    });
  }
  throw e;
}

/** Ref « brute » (sans convertisseur) pour écrire des `FieldValue` sans le champ `id`. */
function brute<T extends DocumentData>(ref: DocumentReference<AvecId<T>, T> | DocumentReference<T, T>) {
  return ref.withConverter(null) as unknown as DocumentReference<T, T>;
}

/**
 * Crée un document avec un identifiant généré côté client (compatible hors-ligne).
 * ```ts
 * const { id } = creerDocument(refs.notes(dossierId), { ...saisie, ...champsCreation(uid) }, { lot });
 * ```
 */
export function creerDocument<T extends DocumentData>(
  collection: CollectionReference<AvecId<T>, T>,
  donnees: WithFieldValue<T>,
  options: OptionsEcriture & { id?: string } = {},
): ResultatEcriture {
  const ref = options.id ? doc(collection, options.id) : doc(collection);
  if (options.lot) {
    options.lot.set(brute<T>(ref), donnees);
    return { id: ref.id, confirmation: Promise.resolve() };
  }
  const confirmation = suivreEcriture(setDoc(brute<T>(ref), donnees)).catch((e: unknown) =>
    signalerRefus(e, options.messageErreur),
  );
  confirmation.catch(() => undefined); // évite « unhandled rejection » si l'appelant ignore la promesse
  return { id: ref.id, confirmation };
}

/**
 * Met à jour des champs d'un document existant (chemins pointés autorisés : `'identite.nom'`).
 * ```ts
 * modifierDocument(refs.dossier(id), { statut: 'actif', ...champsModification(uid) });
 * ```
 */
export function modifierDocument<T extends DocumentData>(
  ref: DocumentReference<AvecId<T>, T>,
  modifications: UpdateData<T>,
  options: OptionsEcriture = {},
): ResultatEcriture {
  if (options.lot) {
    options.lot.update(brute<T>(ref), modifications);
    return { id: ref.id, confirmation: Promise.resolve() };
  }
  const confirmation = suivreEcriture(updateDoc(brute<T>(ref), modifications)).catch((e: unknown) =>
    signalerRefus(e, options.messageErreur),
  );
  confirmation.catch(() => undefined);
  return { id: ref.id, confirmation };
}

/** Valide un lot sans bloquer l'interface (même logique que `creerDocument`). */
export function validerLot(
  lot: WriteBatch,
  options: Pick<OptionsEcriture, 'messageErreur'> = {},
): Promise<void> {
  const confirmation = suivreEcriture(lot.commit()).catch((e: unknown) =>
    signalerRefus(e, options.messageErreur),
  );
  confirmation.catch(() => undefined);
  return confirmation;
}
