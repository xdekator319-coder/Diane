'use client';

/**
 * Accès aux données du module « documents » (firebase/REQUETES.md §2 `documents`, ARCHITECTURE §4, §5, §7).
 *
 * - Lecture : la requête dépend des droits (`sensibilite == 'administratif'` si les pièces sensibles
 *   sont inaccessibles, sinon requête libre) — sinon Firestore refuse la liste entière.
 * - Écritures non bloquantes, journalisées dans le même lot. `sensibilite` est toujours dérivée de la
 *   catégorie ; `fichier`, `sha256`, `origine` (après création) ne sont jamais écrits par le client.
 * - Fichier : `PUT /api/fichiers/…` après la création des métadonnées ; hors-ligne (ou en cas d'échec
 *   transitoire), file chiffrée de la coquille. Suppression : `DELETE /api/fichiers/…` (journalisée par l'API).
 */
import {
  reponseSuppressionFichierSchema,
  sensibiliteDocument,
  type CategorieDocument,
  type DocumentDossierAvecId,
  type DossierAvecId,
} from '@diane/shared';
import { deleteField, orderBy, query, where } from 'firebase/firestore';
import { useMemo } from 'react';

import { notifier } from '@/features/notifications';
import { appelApi, ErreurApi, televerserFichier } from '@/lib/api';
import { journaliser } from '@/lib/audit';
import { useAuth } from '@/lib/auth';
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
import { estEnLigne, mettreEnFileTeleversement } from '@/lib/hors-ligne';

import { champsRefus, champsValidation, type ChampsDecision } from './logique/etats';
import { debutEnvoi, finEnvoi } from './outils/suiviEnvois';

// ---------------------------------------------------------------------------
// Lecture
// ---------------------------------------------------------------------------

/** Droits de l'acteur sur les pièces d'un dossier, par classe de sensibilité. */
export interface DroitsDocuments {
  lireAdministratif: boolean;
  lireSensible: boolean;
  ecrireAdministratif: boolean;
  ecrireSensible: boolean;
}

export function useDroitsDocuments(dossier: DossierAvecId): DroitsDocuments {
  const { peut } = useAuth();
  const ctx = (sensibilite: 'administratif' | 'sensible') => ({ dossier, document: { sensibilite } });
  // Dossier clos, archivé ou refusé : lecture seule (les règles refusent toute écriture).
  const fige = dossier.statut === 'clos' || dossier.statut === 'archive' || dossier.statut === 'refuse';
  return {
    lireAdministratif: peut('document.lire', ctx('administratif')),
    lireSensible: peut('document.lire', ctx('sensible')),
    ecrireAdministratif: !fige && peut('document.ecrire', ctx('administratif')),
    ecrireSensible: !fige && peut('document.ecrire', ctx('sensible')),
  };
}

/** Pièces du dossier visibles par l'acteur, les plus récentes d'abord. */
export function useDocumentsDossier(
  dossierId: string,
  droits: Pick<DroitsDocuments, 'lireAdministratif' | 'lireSensible'>,
) {
  const { lireAdministratif, lireSensible } = droits;
  const requete = useMemo(() => {
    if (lireSensible) return query(refs.documents(dossierId), orderBy('creeLe', 'desc'));
    if (lireAdministratif) {
      return query(
        refs.documents(dossierId),
        where('sensibilite', '==', 'administratif'),
        orderBy('creeLe', 'desc'),
      );
    }
    return null;
  }, [dossierId, lireAdministratif, lireSensible]);
  return useCollection(requete);
}

// ---------------------------------------------------------------------------
// Création des métadonnées
// ---------------------------------------------------------------------------

/** Page « Mes documents » du portail (cible de la notification d'une pièce demandée). */
const LIEN_DOCUMENTS_PORTAIL = '/portail/documents/';

export interface SaisiePiece {
  nom: string;
  categorie: CategorieDocument;
  description?: string;
  dateExpiration?: string;
  visiblePortail: boolean;
}

function texteFacultatif(v: string | undefined): string | undefined {
  const t = v?.trim();
  return t ? t : undefined;
}

/**
 * Crée le document de métadonnées (statut `depose` : le fichier suit ; ou `demande` : pièce demandée
 * à la personne, visible sur son portail). Non bloquant : renvoie l'identifiant et la confirmation serveur.
 */
export function creerPiece(
  dossierId: string,
  uid: string,
  saisie: SaisiePiece,
  type: 'depot' | 'demande',
  options: { beneficiaireUid?: string | null } = {},
): { id: string; confirmation: Promise<void> } {
  const lot = nouveauLot();
  const { id } = creerDocument(
    refs.documents(dossierId),
    {
      nom: saisie.nom.trim(),
      categorie: saisie.categorie,
      sensibilite: sensibiliteDocument(saisie.categorie),
      description: texteFacultatif(saisie.description),
      dateExpiration: saisie.dateExpiration,
      statut: type === 'demande' ? 'demande' : 'depose',
      origine: 'equipe',
      visiblePortail: type === 'demande' ? true : saisie.visiblePortail,
      ...(type === 'demande' ? { demandePar: uid } : { deposePar: uid }),
      ...champsCreation(uid),
    },
    { lot },
  );
  journaliser(
    {
      action: 'creation',
      cible: { type: 'document', id, dossierId },
      details: type === 'demande' ? 'Pièce demandée à la personne accompagnée' : 'Pièce ajoutée par l’équipe',
    },
    lot,
  );
  // Pièce demandée (toujours visible sur le portail) : la personne en est avertie, dans le même lot.
  // Notification générique : ni le nom de la pièce ni sa catégorie (aucun détail sensible).
  if (type === 'demande' && options.beneficiaireUid) {
    notifier(
      {
        destinataireId: options.beneficiaireUid,
        type: 'echeance_document',
        titre: 'Un document vous est demandé',
        corps: 'Votre équipe vous demande un document. Consultez « Mes documents » sur votre espace.',
        lien: LIEN_DOCUMENTS_PORTAIL,
        dossierId,
      },
      { lot },
    );
  }
  const confirmation = validerLot(lot, {
    messageErreur:
      type === 'demande'
        ? 'La demande de pièce n’a pas pu être enregistrée.'
        : 'La pièce n’a pas pu être enregistrée.',
  });
  return { id, confirmation };
}

// ---------------------------------------------------------------------------
// Modification, validation, refus
// ---------------------------------------------------------------------------

/** Renomme, reclasse, modifie la note, l'échéance ou la visibilité (sensibilité recalculée). */
export function modifierPiece(
  dossierId: string,
  piece: DocumentDossierAvecId,
  uid: string,
  saisie: SaisiePiece,
): void {
  const lot = nouveauLot();
  const description = texteFacultatif(saisie.description);
  modifierDocument(
    refs.document(dossierId, piece.id),
    {
      nom: saisie.nom.trim(),
      categorie: saisie.categorie,
      sensibilite: sensibiliteDocument(saisie.categorie),
      description: description ?? deleteField(),
      dateExpiration: saisie.dateExpiration ?? deleteField(),
      // Une pièce demandée reste visible sur le portail : la personne doit pouvoir la déposer.
      visiblePortail: piece.statut === 'demande' ? true : saisie.visiblePortail,
      ...champsModification(uid),
    },
    { lot },
  );
  const reclassee = piece.categorie !== saisie.categorie;
  journaliser(
    {
      action: 'modification',
      cible: { type: 'document', id: piece.id, dossierId },
      details: reclassee
        ? 'Métadonnées de la pièce modifiées (reclassement)'
        : 'Métadonnées de la pièce modifiées',
    },
    lot,
  );
  validerLot(lot, { messageErreur: 'La modification de la pièce n’a pas pu être enregistrée.' });
}

/** Champs de décision → écriture Firestore (`null` = champ effacé). */
function ecritureDecision(d: ChampsDecision) {
  return {
    statut: d.statut,
    motifRefus: d.motifRefus ?? deleteField(),
    ...(d.description !== undefined ? { description: d.description ?? deleteField() } : {}),
  };
}

/** Valide une pièce déposée : le motif d'un refus antérieur est effacé (champ dédié et ancien format). */
export function validerPiece(dossierId: string, piece: DocumentDossierAvecId, uid: string): void {
  const lot = nouveauLot();
  modifierDocument(
    refs.document(dossierId, piece.id),
    { ...ecritureDecision(champsValidation(piece)), ...champsModification(uid) },
    { lot },
  );
  journaliser(
    {
      action: 'modification',
      cible: { type: 'document', id: piece.id, dossierId },
      details: 'Pièce validée',
    },
    lot,
  );
  validerLot(lot, { messageErreur: 'La validation de la pièce n’a pas pu être enregistrée.' });
}

/**
 * Refuse une pièce déposée. Le motif (≤ 500 caractères) est placé dans `motifRefus`, visible par la
 * personne sur son portail si la pièce y est visible ; il est effacé quand la pièce repasse à « déposé »
 * (nouveau fichier, via l'API) ou à « validé ». Le motif n'est JAMAIS recopié dans le journal d'audit.
 */
export function refuserPiece(
  dossierId: string,
  piece: DocumentDossierAvecId,
  uid: string,
  motif: string,
): void {
  const lot = nouveauLot();
  modifierDocument(
    refs.document(dossierId, piece.id),
    { ...ecritureDecision(champsRefus(piece, motif)), ...champsModification(uid) },
    { lot },
  );
  journaliser(
    {
      action: 'modification',
      cible: { type: 'document', id: piece.id, dossierId },
      details: 'Pièce refusée',
    },
    lot,
  );
  validerLot(lot, { messageErreur: 'Le refus de la pièce n’a pas pu être enregistré.' });
}

// ---------------------------------------------------------------------------
// Fichiers (API)
// ---------------------------------------------------------------------------

/** Les métadonnées n'ont pas pu être enregistrées (refus des règles) : le fichier n'est pas envoyé. */
export class ErreurEnregistrementPiece extends Error {
  constructor() {
    super('La pièce n’a pas pu être enregistrée.');
    this.name = 'ErreurEnregistrementPiece';
  }
}

/** Délai d'attente de la confirmation des métadonnées avant de passer par la file différée. */
const DELAI_CONFIRMATION_MS = 15_000;

/**
 * Envoie le fichier d'une pièce dont les métadonnées viennent d'être créées (ou existent déjà).
 * - hors-ligne : mise en file chiffrée immédiate → `'en_file'` ;
 * - en ligne : attente de la confirmation des métadonnées (l'API les relit), puis `PUT` direct ;
 *   un échec transitoire bascule dans la file (reprise automatique) → `'en_file'`.
 * @throws {ErreurEnregistrementPiece} si les métadonnées sont refusées ; {ErreurApi} si l'API refuse le fichier.
 */
export async function envoyerFichierPiece(entree: {
  dossierId: string;
  documentId: string;
  fichier: Blob;
  nom: string;
  confirmation?: Promise<void>;
}): Promise<'envoye' | 'en_file'> {
  const { dossierId, documentId, fichier, nom } = entree;
  const enFile = async (): Promise<'en_file'> => {
    await mettreEnFileTeleversement({ dossierId, documentId, blob: fichier, nom });
    return 'en_file';
  };
  if (!estEnLigne()) return enFile();

  debutEnvoi(documentId);
  try {
    if (entree.confirmation) {
      let minuterie: ReturnType<typeof setTimeout> | undefined;
      const confirme = await Promise.race([
        entree.confirmation.then(
          () => true,
          () => {
            throw new ErreurEnregistrementPiece();
          },
        ),
        new Promise<false>((r) => {
          minuterie = setTimeout(() => r(false), DELAI_CONFIRMATION_MS);
        }),
      ]).finally(() => clearTimeout(minuterie));
      if (!confirme) return await enFile();
    }
    try {
      await televerserFichier(dossierId, documentId, fichier, nom);
      return 'envoye';
    } catch (e) {
      if (e instanceof ErreurApi && (e.transitoire || e.code === 'conflit' || e.code === 'introuvable'))
        return await enFile();
      throw e;
    }
  } finally {
    finEnvoi(documentId);
  }
}

/** Supprime le fichier d'une pièce (API : objet R2 + champ `fichier` ; action journalisée côté serveur). */
export async function supprimerFichierPiece(dossierId: string, documentId: string): Promise<void> {
  await appelApi('DELETE', `/fichiers/${encodeURIComponent(dossierId)}/${encodeURIComponent(documentId)}`, {
    schema: reponseSuppressionFichierSchema,
  });
}
