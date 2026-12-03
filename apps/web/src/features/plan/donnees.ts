/**
 * Couche d'écriture du plan d'accompagnement (règles : firebase/REQUETES.md §2 « objectifs, etapes, planRevisions »).
 * Écritures NON bloquantes, chaque mutation journalisée dans le même lot (sans contenu dans `details`).
 */
import type { Etape, Objectif, PlanRevision, StatutEtape, StatutObjectif } from '@diane/shared';
import { deleteField, serverTimestamp, type UpdateData, type WriteBatch } from 'firebase/firestore';

import { journaliser } from '@/lib/audit';
import {
  champsCreation,
  champsModification,
  creerDocument,
  modifierDocument,
  nouveauLot,
  refs,
  validerLot,
} from '@/lib/firestore';

import type { InstantanePlan, ValeursEtape, ValeursObjectif } from './logique';

const MESSAGE_ERREUR = 'La modification du plan n’a pas pu être enregistrée.';

function champsObjectif(v: ValeursObjectif) {
  return {
    titre: v.titre.trim(),
    domaine: v.domaine,
    horizon: v.horizon,
    statut: v.statut,
    partageBeneficiaire: v.partageBeneficiaire,
  };
}

function champsEtape(v: ValeursEtape) {
  // Le responsable n'est identifié (uid) que pour un membre de l'équipe ; nom libre pour un partenaire.
  const avecMembre = v.responsableType === 'intervenant' || v.responsableType === 'benevole';
  return {
    titre: v.titre.trim(),
    responsableType: v.responsableType,
    statut: v.statut,
    partageBeneficiaire: v.partageBeneficiaire,
    responsableId: avecMembre ? v.responsableId || undefined : undefined,
    responsableNom: v.responsableType === 'beneficiaire' ? undefined : v.responsableNom?.trim() || undefined,
    description: v.description?.trim() || undefined,
    echeance: v.echeance || undefined,
    ressources: v.ressources?.trim() || undefined,
  };
}

/** Champs facultatifs : absents à la création, supprimés (`deleteField`) à la modification. */
function facultatifsCreation<T extends Record<string, unknown>>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
}
function facultatifsModification<T extends Record<string, unknown>>(o: T) {
  return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v === undefined ? deleteField() : v]));
}

function ajouterEtape(
  lot: WriteBatch,
  dossierId: string,
  objectifId: string,
  valeurs: ValeursEtape,
  ordre: number,
  uid: string,
): string {
  const { titre, responsableType, statut, partageBeneficiaire, ...facultatifs } = champsEtape(valeurs);
  const { id } = creerDocument<Etape>(
    refs.etapes(dossierId),
    {
      objectifId,
      titre,
      responsableType,
      statut,
      partageBeneficiaire,
      ordre,
      ...facultatifsCreation(facultatifs),
      ...champsCreation(uid),
    },
    { lot },
  );
  journaliser({ action: 'creation', cible: { type: 'etape', id, dossierId } }, lot);
  return id;
}

// ---------------------------------------------------------------------------
// Objectifs
// ---------------------------------------------------------------------------

/** Crée un objectif et, le cas échéant, ses étapes (ex. suggestion retenue), dans un même lot. */
export function creerObjectif(params: {
  dossierId: string;
  valeurs: ValeursObjectif;
  ordre: number;
  uid: string;
  etapes?: ValeursEtape[];
}): string {
  const { dossierId, valeurs, ordre, uid, etapes = [] } = params;
  const lot = nouveauLot();
  const description = valeurs.description?.trim();
  const { id } = creerDocument<Objectif>(
    refs.objectifs(dossierId),
    { ...champsObjectif(valeurs), ...(description ? { description } : {}), ordre, ...champsCreation(uid) },
    { lot },
  );
  journaliser({ action: 'creation', cible: { type: 'objectif', id, dossierId } }, lot);
  etapes.forEach((e, i) => ajouterEtape(lot, dossierId, id, e, i + 1, uid));
  validerLot(lot, { messageErreur: 'L’objectif n’a pas pu être enregistré.' });
  return id;
}

/**
 * Modifie un objectif. Si son partage avec la personne est retiré, `etapesARetirerDuPartage`
 * (ses étapes partagées) cessent aussi d'être partagées, dans le même lot.
 */
export function modifierObjectif(params: {
  dossierId: string;
  objectifId: string;
  valeurs: ValeursObjectif;
  uid: string;
  etapesARetirerDuPartage?: string[];
}): void {
  const { dossierId, objectifId, valeurs, uid, etapesARetirerDuPartage = [] } = params;
  const lot = nouveauLot();
  const modifications: UpdateData<Objectif> = {
    ...champsObjectif(valeurs),
    description: valeurs.description?.trim() || deleteField(),
    ...champsModification(uid),
  };
  modifierDocument(refs.objectif(dossierId, objectifId), modifications, { lot });
  journaliser({ action: 'modification', cible: { type: 'objectif', id: objectifId, dossierId } }, lot);
  for (const etapeId of etapesARetirerDuPartage) {
    modifierDocument(
      refs.etape(dossierId, etapeId),
      { partageBeneficiaire: false, ...champsModification(uid) },
      { lot },
    );
    journaliser(
      { action: 'modification', cible: { type: 'etape', id: etapeId, dossierId }, details: 'partage:retire' },
      lot,
    );
  }
  validerLot(lot, { messageErreur: MESSAGE_ERREUR });
}

export function changerStatutObjectif(
  dossierId: string,
  objectifId: string,
  statut: StatutObjectif,
  uid: string,
): void {
  const lot = nouveauLot();
  modifierDocument(refs.objectif(dossierId, objectifId), { statut, ...champsModification(uid) }, { lot });
  journaliser(
    {
      action: 'modification',
      cible: { type: 'objectif', id: objectifId, dossierId },
      details: `statut:${statut}`,
    },
    lot,
  );
  validerLot(lot, { messageErreur: MESSAGE_ERREUR });
}

/** Supprime un objectif et ses étapes (saisie erronée ; un objectif abandonné se marque « Abandonné »). */
export function supprimerObjectif(dossierId: string, objectifId: string, etapeIds: readonly string[]): void {
  const lot = nouveauLot();
  for (const etapeId of etapeIds) {
    lot.delete(refs.etape(dossierId, etapeId));
    journaliser({ action: 'suppression', cible: { type: 'etape', id: etapeId, dossierId } }, lot);
  }
  lot.delete(refs.objectif(dossierId, objectifId));
  journaliser({ action: 'suppression', cible: { type: 'objectif', id: objectifId, dossierId } }, lot);
  validerLot(lot, { messageErreur: 'L’objectif n’a pas pu être supprimé.' });
}

// ---------------------------------------------------------------------------
// Étapes
// ---------------------------------------------------------------------------

export function creerEtape(params: {
  dossierId: string;
  objectifId: string;
  valeurs: ValeursEtape;
  ordre: number;
  uid: string;
}): string {
  const lot = nouveauLot();
  const id = ajouterEtape(lot, params.dossierId, params.objectifId, params.valeurs, params.ordre, params.uid);
  validerLot(lot, { messageErreur: 'L’étape n’a pas pu être enregistrée.' });
  return id;
}

export function modifierEtape(params: {
  dossierId: string;
  etapeId: string;
  valeurs: ValeursEtape;
  uid: string;
}): void {
  const { dossierId, etapeId, valeurs, uid } = params;
  const { titre, responsableType, statut, partageBeneficiaire, ...facultatifs } = champsEtape(valeurs);
  const lot = nouveauLot();
  const modifications = {
    titre,
    responsableType,
    statut,
    partageBeneficiaire,
    ...facultatifsModification(facultatifs),
    ...champsModification(uid),
  } as UpdateData<Etape>;
  modifierDocument(refs.etape(dossierId, etapeId), modifications, { lot });
  journaliser({ action: 'modification', cible: { type: 'etape', id: etapeId, dossierId } }, lot);
  validerLot(lot, { messageErreur: MESSAGE_ERREUR });
}

export function changerStatutEtape(
  dossierId: string,
  etapeId: string,
  statut: StatutEtape,
  uid: string,
): void {
  const lot = nouveauLot();
  modifierDocument(refs.etape(dossierId, etapeId), { statut, ...champsModification(uid) }, { lot });
  journaliser(
    { action: 'modification', cible: { type: 'etape', id: etapeId, dossierId }, details: `statut:${statut}` },
    lot,
  );
  validerLot(lot, { messageErreur: MESSAGE_ERREUR });
}

export function supprimerEtape(dossierId: string, etapeId: string): void {
  const lot = nouveauLot();
  lot.delete(refs.etape(dossierId, etapeId));
  journaliser({ action: 'suppression', cible: { type: 'etape', id: etapeId, dossierId } }, lot);
  validerLot(lot, { messageErreur: 'L’étape n’a pas pu être supprimée.' });
}

/** Réordonne des objectifs ou des étapes (nouveaux `ordre` issus de `deplacement`). */
export function reordonner(
  dossierId: string,
  type: 'objectif' | 'etape',
  changements: readonly { id: string; ordre: number }[],
  uid: string,
): void {
  const lot = nouveauLot();
  for (const { id, ordre } of changements) {
    const modification = { ordre, ...champsModification(uid) };
    if (type === 'objectif') modifierDocument(refs.objectif(dossierId, id), modification, { lot });
    else modifierDocument(refs.etape(dossierId, id), modification, { lot });
    journaliser({ action: 'modification', cible: { type, id, dossierId }, details: 'ordre' }, lot);
  }
  validerLot(lot, { messageErreur: MESSAGE_ERREUR });
}

// ---------------------------------------------------------------------------
// Révisions
// ---------------------------------------------------------------------------

/** Enregistre une révision : instantané complet du plan + commentaire (création seule, jamais modifiée). */
export function enregistrerRevision(params: {
  dossierId: string;
  instantane: InstantanePlan;
  commentaire: string;
  uid: string;
  nom: string;
}): string {
  const { dossierId, instantane, commentaire, uid, nom } = params;
  const lot = nouveauLot();
  const { id } = creerDocument<PlanRevision>(
    refs.planRevisions(dossierId),
    {
      date: serverTimestamp(),
      commentaire: commentaire.trim().slice(0, 2000),
      instantane,
      par: uid,
      // S-17 : `nomCompletProfil` (déjà tronqué comme les règles) ; aucune retouche ici.
      parNom: nom,
    },
    { lot },
  );
  journaliser({ action: 'creation', cible: { type: 'planRevision', id, dossierId } }, lot);
  validerLot(lot, { messageErreur: 'La révision du plan n’a pas pu être enregistrée.' });
  return id;
}
