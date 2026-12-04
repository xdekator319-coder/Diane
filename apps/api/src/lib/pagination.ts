/**
 * Lecture paginée « jusqu'au bout » (T-04, T-05) : une requête filtrée par égalités, triée par `__name__`,
 * relue par pages jusqu'à la dernière. Aucune borne silencieuse : au-delà de `maxPages` pages, l'appel échoue
 * (503) au lieu de renvoyer un résultat tronqué. Le tri sur le seul `__name__` après des égalités est servi par
 * les index simples (aucun index composite).
 *
 * Coût : une sous-requête par page (au moins une).
 */
import { ErreurHttp } from './erreurs';
import type { DocFs, Firestore, Requete } from './firestore';

/** Taille de page par défaut. */
export const PAGE_LECTURE_COMPLETE = 300;
/** Nombre maximal de pages par défaut (au-delà : refus, jamais de troncature). */
export const MAX_PAGES_LECTURE_COMPLETE = 10;

export async function requeteComplete(
  fs: Firestore,
  q: Omit<Requete, 'tri' | 'apres' | 'limite'>,
  o: { parent?: string; page?: number; maxPages?: number } = {},
): Promise<DocFs[]> {
  const page = o.page ?? PAGE_LECTURE_COMPLETE;
  const maxPages = o.maxPages ?? MAX_PAGES_LECTURE_COMPLETE;
  const res: DocFs[] = [];
  let apres: string | null = null;
  for (let n = 0; n < maxPages; n++) {
    const lot = await fs.requete(
      { ...q, tri: [{ champ: '__name__' }], limite: page, ...(apres ? { apres: [apres] } : {}) },
      o.parent ? { parent: o.parent } : {},
    );
    res.push(...lot);
    if (lot.length < page) return res;
    apres = lot.at(-1)!.chemin;
  }
  throw new ErreurHttp(
    'service_indisponible',
    'Trop de documents à traiter en une fois : l’opération n’a pas été effectuée. Contactez l’administration.',
  );
}
