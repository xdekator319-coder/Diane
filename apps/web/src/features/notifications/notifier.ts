/**
 * Création d'une notification interne par un client (personnel), conforme aux règles :
 * liste fermée de champs, `emetteurId` = utilisateur connecté, `lu: false`, `creeLe: serverTimestamp()`,
 * type ≠ `systeme` (réservé à l'API), lien = chemin interne. Écriture non bloquante, journalisée.
 *
 * Ne mettez JAMAIS de contenu clinique, de motif ni de texte de message dans `titre` / `corps` :
 * une notification est un signal (« Rendez-vous manqué », « Nouveau message »), le détail se lit dans
 * le dossier, avec les droits du destinataire.
 */
import { notificationSaisieSchema, type TypeNotification } from '@diane/shared';
import { serverTimestamp, type WriteBatch } from 'firebase/firestore';

import { journaliser } from '@/lib/audit';
import { obtenirAuth } from '@/lib/firebase';
import { creerDocument, nouveauLot, refs, validerLot } from '@/lib/firestore';

import { estLienInterne } from './logique';

/** Types qu'un client peut émettre (`systeme` est réservé à l'API). */
export type TypeNotificationClient = Exclude<TypeNotification, 'systeme'>;

export interface NouvelleNotification {
  destinataireId: string;
  type: TypeNotificationClient;
  /** ≤ 200 caractères (tronqué au besoin). */
  titre: string;
  /** ≤ 2 000 caractères (tronqué au besoin). */
  corps?: string;
  /** Chemin interne commençant par un seul `/` (ex. `lienFicheDossier(id, 'rendez-vous')`). */
  lien?: string;
  dossierId?: string;
}

export interface OptionsNotifier {
  /** Ajoute la notification (et son entrée d'audit) à ce lot ; l'appelant le valide. */
  lot?: WriteBatch;
  /** Message d'erreur affiché si le serveur refuse (sans lot). `false` : silencieux. */
  messageErreur?: string | false;
}

/**
 * Crée une notification pour `destinataireId`. Renvoie l'identifiant créé, ou `null` si aucune
 * session n'est ouverte. Lève une `Error` si les données sont invalides (erreur de programmation).
 * ```ts
 * notifier({ destinataireId: dossier.referentId, type: 'rdv_manque', titre: 'Rendez-vous manqué',
 *            lien: lienFicheDossier(dossier.id, 'rendez-vous'), dossierId: dossier.id });
 * ```
 */
export function notifier(notification: NouvelleNotification, options: OptionsNotifier = {}): string | null {
  const uid = obtenirAuth().currentUser?.uid;
  if (!uid) return null;

  const saisie = notificationSaisieSchema.safeParse({
    destinataireId: notification.destinataireId,
    type: notification.type,
    titre: notification.titre.trim().slice(0, 200),
    ...(notification.corps?.trim() ? { corps: notification.corps.trim().slice(0, 2000) } : {}),
    ...(notification.lien ? { lien: notification.lien } : {}),
    ...(notification.dossierId ? { dossierId: notification.dossierId } : {}),
  });
  if (
    !saisie.success ||
    saisie.data.type === 'systeme' ||
    (saisie.data.lien && !estLienInterne(saisie.data.lien))
  ) {
    throw new Error('Notification invalide : destinataire, type, titre ou lien interne incorrect.');
  }

  const lot = options.lot ?? nouveauLot();
  const { id } = creerDocument(
    refs.notifications(),
    { ...saisie.data, emetteurId: uid, lu: false, creeLe: serverTimestamp() },
    { lot },
  );
  journaliser(
    {
      action: 'creation',
      cible: {
        type: 'notification',
        id,
        ...(saisie.data.dossierId ? { dossierId: saisie.data.dossierId } : {}),
      },
      details: `Notification « ${saisie.data.type} »`,
    },
    lot,
  );
  if (!options.lot) {
    validerLot(lot, { messageErreur: options.messageErreur ?? 'La notification n’a pas pu être envoyée.' });
  }
  return id;
}
