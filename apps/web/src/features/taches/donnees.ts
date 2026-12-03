'use client';

/**
 * Accès aux données des tâches : requêtes conformes aux règles (voir `logique.ts`) et écritures
 * non bloquantes, journalisées dans le même lot.
 */
import type { Acteur, Role, StatutTache } from '@diane/shared';
import {
  deleteField,
  limit,
  orderBy,
  query,
  serverTimestamp,
  Timestamp,
  where,
  type QueryConstraint,
} from 'firebase/firestore';
import { useMemo } from 'react';

import { journaliser } from '@/lib/audit';
import {
  champsCreation,
  champsModification,
  creerDocument,
  modifierDocument,
  nouveauLot,
  refs,
  useCollection,
  validerLot,
} from '@/lib/firestore';

import {
  lienNotificationTache,
  modificationAssigne,
  type ActionAssigne,
  type DescripteurRequeteTaches,
  type NouvelleTache,
  type TacheAvecId,
} from './logique';

/** Abonnement à la requête décrite (`null` = aucun abonnement). */
export function useTachesRequete(descripteur: DescripteurRequeteTaches | null) {
  const cle = descripteur ? JSON.stringify(descripteur) : null;
  const requete = useMemo(() => {
    if (!cle) return null;
    const d = JSON.parse(cle) as DescripteurRequeteTaches;
    const contraintes: QueryConstraint[] = d.filtres.map((f) => where(f.champ, f.operateur, f.valeur));
    if (d.triModifieLeDesc) contraintes.push(orderBy('modifieLe', 'desc'));
    if (d.limite) contraintes.push(limit(d.limite));
    return query(refs.taches(), ...contraintes);
  }, [cle]);
  return useCollection(requete);
}

/**
 * Crée une tâche (ou mission), notifie chaque assigné (`emetteurId == uid`) et journalise, en un seul lot.
 * Ne copie jamais de données de dossier : seule la saisie du formulaire est écrite.
 */
export function creerTache(
  acteur: Acteur,
  tache: NouvelleTache,
  roleParUid: (uid: string) => Role | undefined,
): string {
  const lot = nouveauLot();
  const { debut, ...reste } = tache;
  const { id } = creerDocument(
    refs.taches(),
    { ...reste, ...(debut ? { debut: Timestamp.fromDate(debut) } : {}), ...champsCreation(acteur.uid) },
    { lot },
  );
  const mission = tache.type === 'mission_benevole';
  for (const destinataireId of tache.assigneIds) {
    if (destinataireId === acteur.uid) continue;
    creerDocument(
      refs.notifications(),
      {
        destinataireId,
        emetteurId: acteur.uid,
        type: 'tache',
        titre: mission ? 'Nouvelle mission bénévole' : 'Nouvelle tâche assignée',
        corps: tache.titre,
        lien: lienNotificationTache(tache.type, roleParUid(destinataireId)),
        lu: false,
        creeLe: serverTimestamp(),
      },
      { lot },
    );
  }
  journaliser(
    {
      action: 'creation',
      cible: {
        type: mission ? 'mission' : 'tache',
        id,
        ...(tache.dossierId ? { dossierId: tache.dossierId } : {}),
      },
    },
    lot,
  );
  validerLot(lot, { messageErreur: 'La tâche n’a pas pu être enregistrée.' });
  return id;
}

/** Avancement par l'assigné : seuls `statut`, `commentaireAssigne` et `termineLe` sont modifiés. */
export function avancerTache(
  acteur: Acteur,
  tache: TacheAvecId,
  action: ActionAssigne,
  commentaire?: string,
): void {
  const m = modificationAssigne(action, commentaire);
  const lot = nouveauLot();
  modifierDocument(
    refs.tache(tache.id),
    {
      statut: m.statut,
      ...(m.termineLe ? { termineLe: serverTimestamp() } : {}),
      ...(m.commentaireAssigne ? { commentaireAssigne: m.commentaireAssigne } : {}),
      ...champsModification(acteur.uid),
    },
    { lot },
  );
  journaliser(
    {
      action: 'modification',
      cible: { type: tache.type === 'mission_benevole' ? 'mission' : 'tache', id: tache.id },
      details: `Statut : ${tache.statut} → ${m.statut}`,
    },
    lot,
  );
  validerLot(lot, { messageErreur: 'Le suivi n’a pas pu être enregistré.' });
}

/** Changement de statut par un gestionnaire (créateur, coordination, admin du pôle). Pas de suppression : « annulée ». */
export function changerStatutTache(acteur: Acteur, tache: TacheAvecId, statut: StatutTache): void {
  const lot = nouveauLot();
  modifierDocument(
    refs.tache(tache.id),
    {
      statut,
      termineLe: statut === 'terminee' ? serverTimestamp() : deleteField(),
      ...champsModification(acteur.uid),
    },
    { lot },
  );
  journaliser(
    {
      action: 'modification',
      cible: {
        type: tache.type === 'mission_benevole' ? 'mission' : 'tache',
        id: tache.id,
        ...(tache.dossierId ? { dossierId: tache.dossierId } : {}),
      },
      details: `Statut : ${tache.statut} → ${statut}`,
    },
    lot,
  );
  validerLot(lot, { messageErreur: 'Le statut n’a pas pu être modifié.' });
}
