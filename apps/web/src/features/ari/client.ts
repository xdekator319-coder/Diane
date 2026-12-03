/**
 * Accès à l'API d'Ari : `GET /api/ari/statut` (via `appelApi`) et `POST /api/ari/conversation` en flux SSE
 * (`fetch` + lecture incrémentale ; même origine, CSP `connect-src 'self'` — jamais d'appel direct à un fournisseur).
 */
import {
  erreurApiSchema,
  reponseStatutAriSchema,
  type EvenementAri,
  type ReponseStatutAri,
  type RequeteConversationAri,
} from '@diane/shared';

import { appelApi, ErreurApi, erreurDepuisReponse } from '@/lib/api';
import { obtenirAuth } from '@/lib/firebase';

import { lireEvenementsAri } from './flux';

export function lireStatutAri(signal?: AbortSignal): Promise<ReponseStatutAri> {
  return appelApi('GET', '/ari/statut', { schema: reponseStatutAriSchema, signal });
}

async function jeton(forcer: boolean): Promise<string> {
  const u = obtenirAuth().currentUser;
  if (!u) throw new ErreurApi('non_authentifie');
  return u.getIdToken(forcer);
}

async function poster(corps: RequeteConversationAri, signal: AbortSignal | undefined, forcer: boolean) {
  try {
    return await fetch('/api/ari/conversation', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${await jeton(forcer)}`,
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
      },
      body: JSON.stringify(corps),
      signal,
      credentials: 'same-origin',
      cache: 'no-store',
    });
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e;
    if (e instanceof ErreurApi) throw e;
    throw new ErreurApi('reseau');
  }
}

async function corpsJson(r: Response): Promise<unknown> {
  try {
    return await r.json();
  } catch {
    return undefined;
  }
}

/**
 * Envoie une conversation et appelle `surEvenement` pour chaque événement du flux.
 * @throws {ErreurApi} refus avant le flux (403 module coupé, 429 quota, 400 bornes…), réseau, hors-ligne.
 * @throws {DOMException} `AbortError` si `signal` est annulé (arrêt par l'utilisateur).
 */
export async function converserAri(
  corps: RequeteConversationAri,
  surEvenement: (e: EvenementAri) => void,
  signal?: AbortSignal,
): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new ErreurApi('hors_ligne');
  let rep = await poster(corps, signal, false);
  if (rep.status === 403) {
    const brut = await corpsJson(rep.clone());
    const a = erreurApiSchema.safeParse(brut);
    if (a.success && a.data.erreur.code === 'claims_obsoletes') rep = await poster(corps, signal, true);
  }
  if (!rep.ok) throw erreurDepuisReponse(rep.status, await corpsJson(rep));
  if (!rep.body || !rep.headers.get('content-type')?.startsWith('text/event-stream')) {
    throw new ErreurApi('reponse_invalide', undefined, rep.status);
  }
  for await (const e of lireEvenementsAri(rep.body)) surEvenement(e);
}
