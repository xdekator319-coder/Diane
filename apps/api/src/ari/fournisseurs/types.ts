/**
 * Interface commune des fournisseurs de modèles d'Ari (docs/ARCHITECTURE.md §9).
 *
 * Un fournisseur ne reçoit que des textes déjà filtrés (pseudonymisés côté client, revérifiés côté serveur) ;
 * il ne dispose d'aucun outil. Ses erreurs ne remontent jamais telles quelles au client (message neutre).
 */
import { AnalyseurSse, type EvenementSse } from '@diane/shared';

export type IdFournisseur = 'workers-ai' | 'gemini' | 'anthropic';

export interface MessageGeneration {
  role: 'user' | 'assistant';
  contenu: string;
}

export interface RequeteGeneration {
  /** Invite système complète (consignes + données non fiables balisées). */
  systeme: string;
  messages: readonly MessageGeneration[];
  /** Jetons de sortie maximaux. */
  jetonsMax: number;
  signal?: AbortSignal;
}

export interface FournisseurIA {
  readonly id: IdFournisseur;
  readonly modele: string;
  /** Produit la réponse par fragments de texte. Lève `ErreurFournisseur` en cas d'échec. */
  generer(requete: RequeteGeneration): AsyncIterable<string>;
}

/** Échec d'un fournisseur (détail technique réservé aux journaux, sans contenu ni secret). */
export class ErreurFournisseur extends Error {
  constructor(
    readonly fournisseur: IdFournisseur,
    /** `http` : statut non 2xx ; `refus` : le modèle a refusé ; `flux` : flux illisible ou interrompu. */
    readonly nature: 'http' | 'refus' | 'flux' | 'configuration',
    readonly statut?: number,
  ) {
    super(`fournisseur ${fournisseur} : ${nature}${statut ? ` ${statut}` : ''}`);
    this.name = 'ErreurFournisseur';
  }
}

/** Lit un corps de réponse SSE et produit les événements au fil de l'eau. */
export async function* lireFluxSse(corps: ReadableStream<Uint8Array>): AsyncGenerator<EvenementSse> {
  const analyseur = new AnalyseurSse();
  const decodeur = new TextDecoder();
  const lecteur = corps.getReader();
  try {
    for (;;) {
      const { done, value } = await lecteur.read();
      if (done) break;
      yield* analyseur.pousser(decodeur.decode(value, { stream: true }));
    }
    yield* analyseur.pousser(decodeur.decode());
    yield* analyseur.terminer();
  } finally {
    lecteur.releaseLock();
  }
}

/** JSON.parse sans exception. */
export function jsonOuNull(texte: string): unknown {
  try {
    return JSON.parse(texte);
  } catch {
    return null;
  }
}

export const estObjet = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
