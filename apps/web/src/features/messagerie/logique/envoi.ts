'use client';

/**
 * Envoi d'un message (compatible hors-ligne : Firestore le met en file) et notifications associées,
 * créées après confirmation du serveur :
 * - personne accompagnée → chaque membre de l'équipe du dossier (règle : destinataire ∈ `equipeIds`) ;
 * - équipe → la personne, si elle a un accès au portail et que la messagerie y est ouverte.
 * Les notifications ne contiennent jamais le texte du message.
 */
import type { Dossier } from '@diane/shared';
import { serverTimestamp } from 'firebase/firestore';

import { lienFicheDossier } from '@/components/commun';
import { journaliser } from '@/lib/audit';
import { creerDocument, nouveauLot, refs, validerLot } from '@/lib/firestore';

/** Nombre maximal de notifications créées pour un message (équipe très large). */
const MAX_NOTIFICATIONS = 10;

export interface EnvoiMessage {
  dossier: Pick<Dossier, 'numero' | 'equipeIds' | 'beneficiaireUid'> & { id: string };
  auteur: { uid: string; cote: 'beneficiaire' | 'personnel'; nom: string };
  contenu: string;
  /** Module « messagerie » du portail ouvert. */
  messagerieActive: boolean;
}

function notifier(e: EnvoiMessage): void {
  const base = {
    type: 'message' as const,
    lu: false,
    creeLe: serverTimestamp(),
    emetteurId: e.auteur.uid,
    dossierId: e.dossier.id,
  };
  if (e.auteur.cote === 'beneficiaire') {
    if (!e.messagerieActive) return;
    for (const destinataireId of e.dossier.equipeIds
      .filter((u) => u !== e.auteur.uid)
      .slice(0, MAX_NOTIFICATIONS)) {
      creerDocument(
        refs.notifications(),
        {
          ...base,
          destinataireId,
          titre: 'Nouveau message sur le portail',
          corps: `Dossier ${e.dossier.numero}`,
          lien: lienFicheDossier(e.dossier.id, 'messages'),
        },
        { messageErreur: false },
      );
    }
    return;
  }
  const beneficiaire = e.dossier.beneficiaireUid;
  if (!beneficiaire || !e.messagerieActive || beneficiaire === e.auteur.uid) return;
  creerDocument(
    refs.notifications(),
    {
      ...base,
      destinataireId: beneficiaire,
      titre: 'Vous avez un nouveau message',
      corps: 'Votre équipe vous a écrit. Ouvrez vos messages pour le lire.',
      lien: '/portail/messages/',
    },
    { messageErreur: false },
  );
}

/**
 * Écrit le message (et son entrée d'audit) dans un lot. Renvoie la confirmation du serveur ;
 * les notifications partent après celle-ci. Un refus est signalé par un message (toast).
 */
export function envoyerMessage(e: EnvoiMessage): Promise<void> {
  const lot = nouveauLot();
  const { id } = creerDocument(
    refs.messages(e.dossier.id),
    {
      contenu: e.contenu.trim(),
      auteurId: e.auteur.uid,
      auteurRole: e.auteur.cote,
      auteurNom: e.auteur.nom.slice(0, 200),
      creeLe: serverTimestamp(),
      luPar: [e.auteur.uid],
    },
    { lot },
  );
  journaliser(
    {
      action: 'creation',
      cible: { type: 'message', id, dossierId: e.dossier.id },
      details:
        e.auteur.cote === 'beneficiaire'
          ? 'Message envoyé depuis le portail'
          : 'Message envoyé à la personne',
    },
    lot,
  );
  const confirmation = validerLot(lot, { messageErreur: 'Le message n’a pas pu être envoyé.' });
  return confirmation.then(() => notifier(e));
}
