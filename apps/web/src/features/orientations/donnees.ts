'use client';

/**
 * Accès aux données des orientations d'un dossier (`dossiers/{id}/orientations`) : lecture triée,
 * création, suivi du statut (historique horodaté), retour d'information, fiche de liaison.
 * Toutes les écritures sont non bloquantes et journalisées dans le même lot.
 */
import type { Acteur, Domaine, StatutOrientation } from '@diane/shared';
import { limit, orderBy, query, Timestamp } from 'firebase/firestore';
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

import { historiqueApres, type OrientationAvecId } from './logique';

/** Orientations du dossier (les plus récentes d'abord). `actif = false` suspend l'abonnement. */
export function useOrientations(dossierId: string, actif: boolean) {
  const requete = useMemo(
    () => (actif ? query(refs.orientations(dossierId), orderBy('dateEnvoi', 'desc')) : null),
    [dossierId, actif],
  );
  return useCollection(requete);
}

/** Dernière évaluation du dossier (besoins), seulement si l'acteur peut lire les données sensibles. */
export function useDerniereEvaluation(dossierId: string, actif: boolean) {
  const requete = useMemo(
    () => (actif ? query(refs.evaluations(dossierId), orderBy('date', 'desc'), limit(1)) : null),
    [dossierId, actif],
  );
  const { donnees } = useCollection(requete);
  return donnees[0] ?? null;
}

export interface NouvelleOrientation {
  partenaireId: string;
  partenaireNom: string;
  motif: string;
  domaine: Domaine;
  dateEnvoi: Date;
}

/** Crée une orientation au statut « Envoyée » (consentement non vérifié tant qu'aucune fiche n'est produite). */
export function creerOrientation(acteur: Acteur, dossierId: string, o: NouvelleOrientation): string {
  const lot = nouveauLot();
  const { id } = creerDocument(
    refs.orientations(dossierId),
    {
      partenaireId: o.partenaireId,
      partenaireNom: o.partenaireNom.slice(0, 200),
      motif: o.motif.trim(),
      domaine: o.domaine,
      statut: 'envoyee',
      consentementVerifie: false,
      dateEnvoi: Timestamp.fromDate(o.dateEnvoi),
      historiqueStatuts: [{ statut: 'envoyee', date: Timestamp.now(), par: acteur.uid }],
      ...champsCreation(acteur.uid),
    },
    { lot },
  );
  journaliser({ action: 'creation', cible: { type: 'orientation', id, dossierId } }, lot);
  validerLot(lot, { messageErreur: 'L’orientation n’a pas pu être enregistrée.' });
  return id;
}

/**
 * Change le statut (transition validée par `historiqueApres`) et ajoute l'entrée horodatée.
 * Renvoie `false` si la transition est interdite.
 */
export function changerStatutOrientation(
  acteur: Acteur,
  dossierId: string,
  orientation: OrientationAvecId,
  statut: StatutOrientation,
  retour?: string,
): boolean {
  const historique = historiqueApres(orientation.historiqueStatuts, orientation.statut, statut, {
    date: Timestamp.now(),
    par: acteur.uid,
  });
  if (!historique) return false;
  const r = retour?.trim();
  const lot = nouveauLot();
  modifierDocument(
    refs.orientation(dossierId, orientation.id),
    {
      statut,
      historiqueStatuts: historique,
      ...(r ? { retour: r.slice(0, 2000) } : {}),
      ...champsModification(acteur.uid),
    },
    { lot },
  );
  journaliser(
    {
      action: 'modification',
      cible: { type: 'orientation', id: orientation.id, dossierId },
      details: `Statut : ${orientation.statut} → ${statut}`,
    },
    lot,
  );
  validerLot(lot, { messageErreur: 'Le statut n’a pas pu être modifié.' });
  return true;
}

/** Enregistre le retour d'information du partenaire. */
export function enregistrerRetour(
  acteur: Acteur,
  dossierId: string,
  orientationId: string,
  retour: string,
): void {
  const lot = nouveauLot();
  modifierDocument(
    refs.orientation(dossierId, orientationId),
    { retour: retour.trim().slice(0, 2000), ...champsModification(acteur.uid) },
    { lot },
  );
  journaliser(
    {
      action: 'modification',
      cible: { type: 'orientation', id: orientationId, dossierId },
      details: 'Retour d’information',
    },
    lot,
  );
  validerLot(lot, { messageErreur: 'Le retour n’a pas pu être enregistré.' });
}

/**
 * Enregistre le texte de la fiche de liaison (consentement vérifié explicitement par l'utilisateur).
 * `export: true` journalise en plus l'export PDF (action `export`).
 */
export function enregistrerFicheLiaison(
  acteur: Acteur,
  dossierId: string,
  orientationId: string,
  texte: string,
  options: { export: boolean },
): void {
  const lot = nouveauLot();
  modifierDocument(
    refs.orientation(dossierId, orientationId),
    { ficheLiaison: texte.slice(0, 20000), consentementVerifie: true, ...champsModification(acteur.uid) },
    { lot },
  );
  const cible = { type: 'orientation', id: orientationId, dossierId };
  journaliser({ action: 'modification', cible, details: 'Fiche de liaison enregistrée' }, lot);
  if (options.export) journaliser({ action: 'export', cible, details: 'Fiche de liaison (PDF)' }, lot);
  validerLot(lot, { messageErreur: 'La fiche de liaison n’a pas pu être enregistrée.' });
}
