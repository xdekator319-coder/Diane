'use client';

/**
 * Dépôt d'une pièce par la personne.
 *
 * - Dossier `actif` ou `en_attente` : la personne crée la fiche (règles : document `origine: 'portail'`,
 *   `statut: 'demande'` sans fichier), puis `PUT /api/fichiers/…` passe le statut à `depose`. La fiche doit
 *   être CONFIRMÉE par le serveur avant l'envoi du fichier : l'API la relit avec le jeton de la personne.
 * - Pré-dossier (R-06) : les règles interdisent au titulaire de créer la fiche. Un identifiant neuf est
 *   généré et le fichier part directement par `PUT /api/fichiers/…` avec le titre et la catégorie dans les
 *   en-têtes `ENTETE_PIECE_NOM` / `ENTETE_PIECE_CATEGORIE` : l'API crée la fiche (au plus
 *   `PLAFOND_PIECES_PRE_DOSSIER` pièces par pré-dossier).
 *
 * Aucun de ces dépôts ne passe par la file de téléversement hors ligne (réservée au personnel) : la
 * connexion est exigée, et une erreur est rendue à la personne sans nouvelle tentative automatique.
 */
import {
  ENTETE_PIECE_CATEGORIE,
  ENTETE_PIECE_NOM,
  nouvellePiecePortailSchema,
  PLAFOND_PIECES_PRE_DOSSIER,
  sensibiliteDocument,
  type CategorieDocument,
  type StatutDossier,
} from '@diane/shared';
import { doc } from 'firebase/firestore';

import { ErreurApi, televerserFichier } from '@/lib/api';
import { journaliser } from '@/lib/audit';
import { champsCreation, creerDocument, nouveauLot, refs, validerLot } from '@/lib/firestore';
import { estEnLigne } from '@/lib/hors-ligne';

import { ErreurPortail } from './erreurs';

export interface NouvellePiece {
  uid: string;
  dossierId: string;
  /** Statut du dossier : décide qui crée la fiche (la personne, ou l'API sur un pré-dossier). */
  statutDossier: StatutDossier | null | undefined;
  categorie: CategorieDocument;
  nom: string;
  fichier: File;
}

/** Titre envoyé pour une nouvelle pièce (jamais vide, 200 caractères au plus). */
export function titrePiece(nom: string): string {
  return nom.trim().slice(0, 200) || 'Document';
}

/** En-têtes de création d'une pièce par l'API (R-06) ; `null` si le titre ou la catégorie sont refusés. */
export function entetesNouvellePiece(
  nom: string,
  categorie: CategorieDocument,
): Record<string, string> | null {
  const lu = nouvellePiecePortailSchema.safeParse({ nom: titrePiece(nom), categorie });
  if (!lu.success) return null;
  return {
    [ENTETE_PIECE_NOM]: encodeURIComponent(lu.data.nom),
    [ENTETE_PIECE_CATEGORIE]: lu.data.categorie,
  };
}

/** Erreur d'un dépôt sur un pré-dossier, rédigée pour la personne (les autres erreurs passent telles quelles). */
export function erreurDepotPreDossier(e: unknown): unknown {
  if (!(e instanceof ErreurApi)) return e;
  switch (e.code) {
    case 'quota_depasse':
      return new ErreurPortail(
        e.code,
        `Vous avez atteint la limite des documents que vous pouvez envoyer en ligne avec votre demande (${PLAFOND_PIECES_PRE_DOSSIER} au total, et un nombre limité par jour). Notre équipe vous recontactera ; si un document est urgent, appelez-nous.`,
        e.statut,
      );
    case 'introuvable':
      return new ErreurPortail(
        e.code,
        'Votre demande n’accepte plus de nouveaux documents en ligne : elle a peut-être déjà été traitée par notre équipe, ou l’envoi de documents est fermé. Rechargez la page ; appelez-nous si besoin.',
        e.statut,
      );
    case 'requete_invalide':
      return new ErreurPortail(
        e.code,
        'Le nom ou le type de ce document n’a pas été accepté. Choisissez un autre type ou raccourcissez le nom, puis réessayez.',
        e.statut,
      );
    default:
      return e;
  }
}

/** Crée une nouvelle pièce et envoie son fichier. Renvoie l'identifiant du document. */
export async function deposerNouvellePiece(p: NouvellePiece): Promise<string> {
  if (!estEnLigne()) throw new ErreurApi('hors_ligne');
  // Statut inconnu (dossier pas encore lu) : on ne devine pas qui doit créer la fiche.
  if (!p.statutDossier) {
    throw new ErreurPortail(
      'service_indisponible',
      'Votre dossier est encore en cours de chargement. Réessayez dans un instant.',
    );
  }
  if (p.statutDossier === 'pre_dossier') {
    const entetes = entetesNouvellePiece(p.nom, p.categorie);
    if (!entetes) throw erreurDepotPreDossier(new ErreurApi('requete_invalide'));
    // Identifiant neuf (généré localement, sans écriture) : l'API crée la fiche avec le fichier.
    const id = doc(refs.documents(p.dossierId)).id;
    try {
      await televerserFichier(p.dossierId, id, p.fichier, p.fichier.name, undefined, entetes);
    } catch (e) {
      throw erreurDepotPreDossier(e);
    }
    return id;
  }
  const lot = nouveauLot();
  const { id } = creerDocument(
    refs.documents(p.dossierId),
    {
      nom: titrePiece(p.nom),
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
