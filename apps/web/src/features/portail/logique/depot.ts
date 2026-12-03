'use client';

/**
 * Dépôt d'une pièce par la personne (règles : document `origine: 'portail'`, `statut: 'demande'`
 * sans fichier, puis `PUT /api/fichiers/…` qui passe le statut à `depose`).
 *
 * Le document de métadonnées doit être CONFIRMÉ par le serveur avant l'envoi du fichier : l'API le
 * relit avec le jeton de la personne. D'où la vérification de connexion préalable.
 */
import { sensibiliteDocument, type CategorieDocument } from '@diane/shared';

import { ErreurApi, televerserFichier } from '@/lib/api';
import { journaliser } from '@/lib/audit';
import { champsCreation, creerDocument, nouveauLot, refs, validerLot } from '@/lib/firestore';
import { estEnLigne } from '@/lib/hors-ligne';

export interface NouvellePiece {
  uid: string;
  dossierId: string;
  categorie: CategorieDocument;
  nom: string;
  fichier: File;
}

/** Crée la fiche d'une nouvelle pièce puis envoie son fichier. Renvoie l'identifiant du document. */
export async function deposerNouvellePiece(p: NouvellePiece): Promise<string> {
  if (!estEnLigne()) throw new ErreurApi('hors_ligne');
  const lot = nouveauLot();
  const { id } = creerDocument(
    refs.documents(p.dossierId),
    {
      nom: p.nom.trim().slice(0, 200) || 'Document',
      categorie: p.categorie,
      sensibilite: sensibiliteDocument(p.categorie),
      statut: 'demande',
      origine: 'portail',
      visiblePortail: true,
      deposePar: p.uid,
      ...champsCreation(p.uid),
    },
    { lot },
  );
  journaliser(
    {
      action: 'creation',
      cible: { type: 'document', id, dossierId: p.dossierId },
      details: 'Pièce déposée depuis le portail',
    },
    lot,
  );
  await validerLot(lot, { messageErreur: false });
  await televerserFichier(p.dossierId, id, p.fichier, p.fichier.name);
  return id;
}

/** Envoie le fichier d'une pièce existante (demandée par l'équipe, envoi inachevé ou à refaire). */
export async function fournirPieceExistante(
  dossierId: string,
  documentId: string,
  fichier: File,
): Promise<void> {
  if (!estEnLigne()) throw new ErreurApi('hors_ligne');
  // Téléversement journalisé par l'API (même lot que la mise à jour de la pièce).
  await televerserFichier(dossierId, documentId, fichier, fichier.name);
}
