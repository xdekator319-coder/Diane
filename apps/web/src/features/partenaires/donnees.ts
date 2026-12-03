'use client';

/**
 * Accès aux données de l'annuaire : lecture complète (personnel sauf bénévole, sans filtre requis),
 * création et modification journalisées. Pas de suppression : désactivation (`actif: false`).
 */
import type { Acteur, PartenaireSaisie } from '@diane/shared';
import { deleteField, orderBy, query } from 'firebase/firestore';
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

import { CHAMPS_FACULTATIFS_PARTENAIRE, jetonsRecherchePartenaire, type PartenaireAvecId } from './logique';

/**
 * Annuaire complet trié par nom (filtrage plein texte côté client).
 * `actif = false` suspend l'abonnement (ex. capacité `partenaire.lire` absente).
 */
export function usePartenaires(actif = true) {
  const requete = useMemo(() => (actif ? query(refs.partenaires(), orderBy('nom')) : null), [actif]);
  return useCollection(requete);
}

/** Crée une fiche partenaire. Renvoie son identifiant. */
export function creerPartenaire(acteur: Acteur, saisie: PartenaireSaisie): string {
  const lot = nouveauLot();
  const { id } = creerDocument(
    refs.partenaires(),
    { ...saisie, recherche: jetonsRecherchePartenaire(saisie), ...champsCreation(acteur.uid) },
    { lot },
  );
  journaliser({ action: 'creation', cible: { type: 'partenaire', id } }, lot);
  validerLot(lot, { messageErreur: 'Le partenaire n’a pas pu être enregistré.' });
  return id;
}

/** Remplace le contenu d'une fiche (les champs facultatifs vidés sont supprimés du document). */
export function modifierPartenaire(acteur: Acteur, id: string, saisie: PartenaireSaisie): void {
  const suppressions = Object.fromEntries(
    CHAMPS_FACULTATIFS_PARTENAIRE.filter((c) => saisie[c] === undefined).map((c) => [c, deleteField()]),
  );
  const definis = Object.fromEntries(Object.entries(saisie).filter(([, v]) => v !== undefined));
  const lot = nouveauLot();
  modifierDocument(
    refs.partenaire(id),
    {
      ...definis,
      ...suppressions,
      recherche: jetonsRecherchePartenaire(saisie),
      ...champsModification(acteur.uid),
    },
    { lot },
  );
  journaliser({ action: 'modification', cible: { type: 'partenaire', id } }, lot);
  validerLot(lot, { messageErreur: 'La fiche partenaire n’a pas pu être modifiée.' });
}

/** Désactive (ou réactive) un partenaire : il reste dans l'historique des orientations. */
export function basculerActifPartenaire(acteur: Acteur, partenaire: PartenaireAvecId, actif: boolean): void {
  const lot = nouveauLot();
  modifierDocument(refs.partenaire(partenaire.id), { actif, ...champsModification(acteur.uid) }, { lot });
  journaliser(
    {
      action: 'modification',
      cible: { type: 'partenaire', id: partenaire.id },
      details: actif ? 'Réactivation' : 'Désactivation',
    },
    lot,
  );
  validerLot(lot, { messageErreur: 'Le changement n’a pas pu être enregistré.' });
}
