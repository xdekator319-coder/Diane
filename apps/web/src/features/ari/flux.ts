/**
 * Lecture du flux SSE de `POST /api/ari/conversation` et préparation de l'historique envoyé (fonctions pures).
 */
import {
  AnalyseurSse,
  evenementAriSchema,
  LIMITES_ARI,
  type EvenementAri,
  type MessageAri,
} from '@diane/shared';

/** Analyse le champ `data` d'un événement ; `null` si invalide (ignoré). */
export function analyserEvenementAri(donnees: string): EvenementAri | null {
  let brut: unknown;
  try {
    brut = JSON.parse(donnees);
  } catch {
    return null;
  }
  const r = evenementAriSchema.safeParse(brut);
  return r.success ? r.data : null;
}

/** Produit les événements Ari d'un corps de réponse SSE, au fil de l'eau. */
export async function* lireEvenementsAri(flux: ReadableStream<Uint8Array>): AsyncGenerator<EvenementAri> {
  const analyseur = new AnalyseurSse();
  const decodeur = new TextDecoder();
  const lecteur = flux.getReader();
  const convertir = function* (evts: ReturnType<AnalyseurSse['pousser']>) {
    for (const e of evts) {
      const ev = analyserEvenementAri(e.donnees);
      if (ev) yield ev;
    }
  };
  try {
    for (;;) {
      const { done, value } = await lecteur.read();
      if (done) break;
      yield* convertir(analyseur.pousser(decodeur.decode(value, { stream: true })));
    }
    yield* convertir(analyseur.pousser(decodeur.decode()));
    yield* convertir(analyseur.terminer());
  } finally {
    lecteur.releaseLock();
  }
}

/**
 * Historique conforme aux bornes du serveur : on abandonne les messages les plus anciens tant que le nombre
 * de messages ou le total de caractères dépasse la limite (le dernier message, celui de l'utilisateur,
 * est toujours conservé ; s'il est trop long à lui seul, il est tronqué).
 */
export function preparerHistorique(messages: readonly MessageAri[]): MessageAri[] {
  const res = messages
    .filter((m) => m.contenu.trim().length > 0)
    .map((m) => ({ role: m.role, contenu: m.contenu.slice(0, 8000) }));
  const total = () => res.reduce((n, m) => n + m.contenu.length, 0);
  while (
    res.length > 1 &&
    (res.length > LIMITES_ARI.messagesMax || total() > LIMITES_ARI.caracteresMessagesMax)
  ) {
    res.shift();
  }
  // L'historique commence par un message de l'utilisateur (cohérence pour les fournisseurs).
  while (res.length > 1 && res[0]!.role !== 'user') res.shift();
  const dernier = res[res.length - 1];
  if (dernier && dernier.contenu.length > LIMITES_ARI.caracteresMessagesMax) {
    dernier.contenu = dernier.contenu.slice(0, LIMITES_ARI.caracteresMessagesMax);
  }
  return res;
}
