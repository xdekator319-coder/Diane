/**
 * Garde-fous serveur d'Ari, appliqués AVANT tout appel au modèle :
 * - bornes strictes (nombre de messages, taille totale, taille du contexte) ;
 * - revérification du filtre de données personnelles (le client pseudonymise déjà ; on ne lui fait pas confiance) ;
 * - détection de détresse par motifs sur le dernier message de l'utilisateur.
 */
import { detecterDetresse, filtrerDonneesPersonnelles, LIMITES_ARI, type MessageAri } from '@diane/shared';

import { ErreurHttp } from '../lib/erreurs';

export function verifierBornes(messages: readonly MessageAri[], contexte: string | undefined): void {
  if (messages.length > LIMITES_ARI.messagesMax) {
    throw new ErreurHttp(
      'requete_invalide',
      `La conversation est trop longue (${LIMITES_ARI.messagesMax} messages au plus). Commencez une nouvelle conversation.`,
    );
  }
  const total = messages.reduce((n, m) => n + m.contenu.length, 0);
  if (total > LIMITES_ARI.caracteresMessagesMax) {
    throw new ErreurHttp(
      'requete_invalide',
      'La conversation est trop volumineuse. Commencez une nouvelle conversation ou raccourcissez votre message.',
    );
  }
  if (contexte && contexte.length > LIMITES_ARI.caracteresContexteMax) {
    throw new ErreurHttp('requete_invalide', 'Le contexte transmis à Ari est trop volumineux.');
  }
}

export interface EntreesFiltrees {
  messages: MessageAri[];
  contexte: string | undefined;
  /** Nombre total de données personnelles masquées par le serveur (journalisé, sans le contenu). */
  masquages: number;
}

/** Applique le filtre de motifs à tous les messages et au contexte. */
export function filtrerEntrees(
  messages: readonly MessageAri[],
  contexte: string | undefined,
): EntreesFiltrees {
  let masquages = 0;
  const filtrer = (t: string): string => {
    const r = filtrerDonneesPersonnelles(t);
    masquages += r.total;
    return r.texte;
  };
  return {
    messages: messages.map((m) => ({ role: m.role, contenu: filtrer(m.contenu) })),
    contexte: contexte ? filtrer(contexte) : undefined,
    masquages,
  };
}

/** Détresse évoquée dans le dernier message de l'utilisateur. */
export function detresseDansDernierMessage(messages: readonly MessageAri[]): boolean {
  const dernier = [...messages].reverse().find((m) => m.role === 'user');
  return !!dernier && detecterDetresse(dernier.contenu);
}
