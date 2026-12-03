/**
 * Couche d'écriture des notes (règles : firebase/REQUETES.md §2 « notes »).
 * Écritures NON bloquantes (hors-ligne : mises en file), journalisées dans le même lot.
 * Aucun contenu de note n'est écrit dans le journal d'audit.
 */
import { enMillisecondes, type DossierAvecId, type Note, type NoteSaisie } from '@diane/shared';
import { deleteField, Timestamp, type UpdateData } from 'firebase/firestore';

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

import { cercleEffectif, nouveauDernierContact, thematiquesNormalisees } from './logique';

/** Auteur d'une note (le nom est figé dans la note à sa création). */
export interface AuteurNote {
  uid: string;
  nom: string;
}

function champsSaisis(saisie: NoteSaisie, auteurId: string) {
  return {
    date: Timestamp.fromDate(saisie.date),
    modalite: saisie.modalite,
    thematiques: thematiquesNormalisees(saisie.thematiques),
    contenu: saisie.contenu.trim(),
    confidentialite: saisie.confidentialite,
    cercle: cercleEffectif(saisie.confidentialite, saisie.cercle, auteurId),
  };
}

/**
 * Crée une note (+ entrée d'audit, même lot). Si `majDernierContact`, met aussi à jour
 * `dossier.dernierContactLe` dans une écriture SÉPARÉE et silencieuse : un refus éventuel
 * ne doit jamais faire perdre la note.
 * Renvoie l'identifiant de la note (disponible immédiatement, même hors-ligne).
 */
export function creerNote(params: {
  dossier: DossierAvecId;
  saisie: NoteSaisie;
  auteur: AuteurNote;
  majDernierContact: boolean;
}): string {
  const { dossier, saisie, auteur, majDernierContact } = params;
  const lot = nouveauLot();
  const donnees = {
    auteurId: auteur.uid,
    auteurNom: auteur.nom.slice(0, 200),
    ...champsSaisis(saisie, auteur.uid),
    ...(saisie.dureeMin !== undefined ? { dureeMin: saisie.dureeMin } : {}),
    ...(saisie.brouillonAri ? { brouillonAri: true } : {}),
    ...champsCreation(auteur.uid),
  };
  const { id } = creerDocument<Note>(refs.notes(dossier.id), donnees, { lot });
  journaliser({ action: 'creation', cible: { type: 'note', id, dossierId: dossier.id } }, lot);
  validerLot(lot, { messageErreur: 'La note n’a pas pu être enregistrée.' });

  if (majDernierContact) {
    const actuel = dossier.dernierContactLe ? enMillisecondes(dossier.dernierContactLe) : null;
    const nouveau = nouveauDernierContact(actuel, saisie.date.getTime(), Date.now());
    if (nouveau !== null) {
      const lotDossier = nouveauLot();
      modifierDocument(
        refs.dossier(dossier.id),
        { dernierContactLe: Timestamp.fromMillis(nouveau), ...champsModification(auteur.uid) },
        { lot: lotDossier },
      );
      journaliser(
        {
          action: 'modification',
          cible: { type: 'dossier', id: dossier.id, dossierId: dossier.id },
          details: 'dernierContactLe',
        },
        lotDossier,
      );
      validerLot(lotDossier, { messageErreur: false });
    }
  }
  return id;
}

/** Modifie une note (auteur, dans les 24 h — revérifié par les règles). */
export function modifierNote(params: {
  dossierId: string;
  noteId: string;
  saisie: NoteSaisie;
  uid: string;
}): void {
  const { dossierId, noteId, saisie, uid } = params;
  const lot = nouveauLot();
  const modifications: UpdateData<Note> = {
    ...champsSaisis(saisie, uid),
    dureeMin: saisie.dureeMin !== undefined ? saisie.dureeMin : deleteField(),
    ...(saisie.brouillonAri ? { brouillonAri: true } : {}),
    ...champsModification(uid),
  };
  modifierDocument(refs.note(dossierId, noteId), modifications, { lot });
  journaliser({ action: 'modification', cible: { type: 'note', id: noteId, dossierId } }, lot);
  validerLot(lot, { messageErreur: 'La modification de la note n’a pas pu être enregistrée.' });
}
