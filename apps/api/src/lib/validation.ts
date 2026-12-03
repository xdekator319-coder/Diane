/**
 * Validation des entrées : corps JSON borné en taille puis analysé par un schéma zod de @diane/shared.
 * Les `ZodError` sont converties en `requete_invalide` (400) par `gererErreur`.
 */
import type { Context } from 'hono';
import type { z } from 'zod';

import { ErreurHttp } from './erreurs';

/** Taille maximale par défaut d'un corps JSON (les signatures PNG font ≤ 150 Ko). */
export const TAILLE_MAX_JSON = 256 * 1024;

/** Lit un flux en refusant tout dépassement de `max` octets (pendant la lecture). */
export async function lireFluxBorne(
  flux: ReadableStream<Uint8Array> | null,
  max: number,
  erreur: () => Error,
): Promise<Uint8Array> {
  if (!flux) return new Uint8Array(0);
  const lecteur = flux.getReader();
  const morceaux: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await lecteur.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await lecteur.cancel().catch(() => undefined);
      throw erreur();
    }
    morceaux.push(value);
  }
  const res = new Uint8Array(total);
  let pos = 0;
  for (const m of morceaux) {
    res.set(m, pos);
    pos += m.byteLength;
  }
  return res;
}

/** Corps JSON validé. Corps vide → `{}`. */
export async function lireJson<S extends z.ZodType>(
  c: Context,
  schema: S,
  max = TAILLE_MAX_JSON,
): Promise<z.output<S>> {
  const longueur = Number(c.req.header('content-length') ?? '0');
  if (longueur > max) throw new ErreurHttp('requete_invalide', 'Le corps de la requête est trop volumineux.');
  const octets = await lireFluxBorne(
    c.req.raw.body,
    max,
    () => new ErreurHttp('requete_invalide', 'Le corps de la requête est trop volumineux.'),
  );
  const texte = new TextDecoder().decode(octets).trim();
  if (texte && !/^application\/json\b/i.test(c.req.header('content-type') ?? '')) {
    throw new ErreurHttp('requete_invalide', 'Le corps doit être au format JSON.');
  }
  const brut: unknown = texte ? JSON.parse(texte) : {};
  return schema.parse(brut);
}

/** Paramètres de chemin validés. */
export function lireParametres<S extends z.ZodType>(c: Context, schema: S): z.output<S> {
  return schema.parse(c.req.param());
}

/** Paramètres de requête validés. */
export function lireRequete<S extends z.ZodType>(c: Context, schema: S): z.output<S> {
  return schema.parse(c.req.query());
}
