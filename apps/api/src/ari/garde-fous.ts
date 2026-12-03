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

/** Messages « assistant » conservés au plus dans l'historique transmis au modèle (S-35). */
export const MAX_TOURS_ASSISTANT = 6;
/** Longueur maximale d'un message « assistant » de l'historique (S-35). */
export const MAX_CARACTERES_ASSISTANT = 2_000;
/** Marque posée sur l'historique « assistant » fourni par le client (non signé, donc non fiable). */
export const MARQUE_HISTORIQUE = '[Réponse antérieure d’Ari transmise par l’appareil, non vérifiée]\n';

/**
 * S-35 : l'historique « assistant » vient du client et n'est pas signé. Il est borné (nombre de tours et
 * longueur) et marqué comme non vérifié, pour qu'un client ne puisse pas y loger de fausses consignes.
 */
export function bornerHistorique(messages: readonly MessageAri[]): MessageAri[] {
  let restants = MAX_TOURS_ASSISTANT;
  const res: MessageAri[] = [];
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i]!;
    if (m.role === 'user') {
      res.push(m);
      continue;
    }
    if (restants-- <= 0) continue;
    res.push({
      role: 'assistant',
      contenu: MARQUE_HISTORIQUE + m.contenu.slice(0, MAX_CARACTERES_ASSISTANT),
    });
  }
  return res.reverse();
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
