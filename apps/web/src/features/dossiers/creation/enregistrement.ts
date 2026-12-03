'use client';

import { serverTimestamp } from 'firebase/firestore';

import { journaliser } from '@/lib/audit';
import { champsCreation, creerDocument, nouveauLot, refs, validerLot } from '@/lib/firestore';

import type { NouveauDossier } from './formulaire';

/**
 * Crée le dossier et son entrée d'audit dans un même lot, sans attendre le serveur (compatible hors-ligne).
 * `ouvertLe` = heure serveur (exigé par les règles : `ouvertLe == request.time`).
 * `detailAudit` ne contient jamais de renseignement personnel (identifiants techniques, justification).
 * Retourne l'identifiant du nouveau dossier et la promesse de confirmation par le serveur.
 */
export function enregistrerNouveauDossier(
  donnees: NouveauDossier,
  uid: string,
  detailAudit: string,
): { id: string; confirmation: Promise<void> } {
  const lot = nouveauLot();
  const { id } = creerDocument(
    refs.dossiers(),
    { ...donnees, ouvertLe: serverTimestamp(), ...champsCreation(uid) },
    { lot },
  );
  journaliser(
    { action: 'creation', cible: { type: 'dossier', id, dossierId: id }, details: detailAudit },
    lot,
  );
  const confirmation = validerLot(lot, {
    messageErreur: `Le dossier ${donnees.numero} n’a pas pu être créé.`,
  });
  return { id, confirmation };
}
