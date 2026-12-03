/**
 * Erreurs de l'API au format du contrat : `{ "erreur": { "code", "message" } }`.
 */
import { MESSAGES_ERREUR, STATUT_HTTP_ERREUR, type CodeErreur, type ErreurApi } from '@diane/shared';
import type { Context } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { z } from 'zod';

/** Erreur métier levée dans un gestionnaire ; convertie en réponse JSON par `gererErreur`. */
export class ErreurHttp extends Error {
  constructor(
    public readonly code: CodeErreur,
    message?: string,
    public readonly champs?: { chemin: string; message: string }[],
  ) {
    super(message ?? MESSAGES_ERREUR[code]);
    this.name = 'ErreurHttp';
  }

  get statut(): ContentfulStatusCode {
    return STATUT_HTTP_ERREUR[this.code] as ContentfulStatusCode;
  }
}

export function corpsErreur(
  code: CodeErreur,
  message?: string,
  champs?: { chemin: string; message: string }[],
): ErreurApi {
  return { erreur: { code, message: message ?? MESSAGES_ERREUR[code], ...(champs ? { champs } : {}) } };
}

export function reponseErreur(c: Context, code: CodeErreur, message?: string) {
  return c.json(corpsErreur(code, message), STATUT_HTTP_ERREUR[code] as ContentfulStatusCode);
}

/** Gestionnaire global (`app.onError`) : jamais de détail interne dans la réponse. */
export function gererErreur(err: Error, c: Context) {
  if (err instanceof ErreurHttp) {
    return c.json(corpsErreur(err.code, err.message, err.champs), err.statut);
  }
  if (err instanceof z.ZodError) {
    const champs = err.issues.map((i) => ({ chemin: i.path.join('.'), message: i.message }));
    return c.json(corpsErreur('requete_invalide', undefined, champs), 400);
  }
  if (err instanceof SyntaxError) {
    return c.json(corpsErreur('requete_invalide', 'Le corps de la requête n’est pas un JSON valide.'), 400);
  }
  console.error(JSON.stringify({ niveau: 'erreur', message: err.message, pile: err.stack }));
  return c.json(corpsErreur('erreur_interne'), 500);
}
