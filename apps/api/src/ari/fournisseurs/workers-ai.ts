/**
 * Fournisseur Cloudflare Workers AI (liaison `AI`, gratuit dans la limite du quota journalier de « neurons »).
 *
 * Modèle par défaut : `@cf/mistralai/mistral-small-3.1-24b-instruct` — modèle d'instruction multilingue
 * (bon niveau en français, anglais, espagnol…), fenêtre de 128 k jetons, catalogue Workers AI (vérifié en
 * décembre 2026). Remplaçable par `config/ari.modele` (tout identifiant `@cf/…` ou `@hf/…` du catalogue).
 *
 * Le flux renvoyé est en SSE ; selon les modèles, chaque `data:` porte `{ "response": "…" }` (format historique)
 * ou `{ "choices": [{ "delta": { "content": "…" } }] }` (format compatible OpenAI). Les deux sont acceptés.
 */
import {
  ErreurFournisseur,
  estObjet,
  jsonOuNull,
  lireFluxSse,
  type FournisseurIA,
  type RequeteGeneration,
} from './types';

export const MODELE_WORKERS_AI_DEFAUT = '@cf/mistralai/mistral-small-3.1-24b-instruct';

/** Identifiant de modèle Workers AI plausible (sinon : modèle par défaut). */
export const modeleWorkersAiValide = (m: string | undefined): m is string =>
  !!m && /^@(cf|hf)\/[\w.-]+\/[\w.:-]+$/.test(m);

/** Signature minimale de la liaison utilisée (le type `Ai` est surchargé par modèle connu). */
interface LiaisonAi {
  run(modele: string, entrees: Record<string, unknown>, options?: Record<string, unknown>): Promise<unknown>;
}

/** Texte d'un fragment Workers AI (deux formats possibles). */
export function texteFragmentWorkersAi(donnees: unknown): string {
  if (!estObjet(donnees)) return '';
  if (typeof donnees.response === 'string') return donnees.response;
  const choix = Array.isArray(donnees.choices) ? donnees.choices[0] : undefined;
  if (estObjet(choix) && estObjet(choix.delta) && typeof choix.delta.content === 'string') {
    return choix.delta.content;
  }
  return '';
}

export function fournisseurWorkersAi(ai: Ai, modele?: string): FournisseurIA {
  const m = modeleWorkersAiValide(modele) ? modele : MODELE_WORKERS_AI_DEFAUT;
  return {
    id: 'workers-ai',
    modele: m,
    async *generer(r: RequeteGeneration) {
      let resultat: unknown;
      try {
        resultat = await (ai as unknown as LiaisonAi).run(
          m,
          {
            messages: [
              { role: 'system', content: r.systeme },
              ...r.messages.map((x) => ({ role: x.role, content: x.contenu })),
            ],
            stream: true,
            max_tokens: r.jetonsMax,
            temperature: 0.3,
          },
          r.signal ? { signal: r.signal } : undefined,
        );
      } catch {
        throw new ErreurFournisseur('workers-ai', 'http');
      }
      if (resultat instanceof ReadableStream) {
        for await (const ev of lireFluxSse(resultat as ReadableStream<Uint8Array>)) {
          if (ev.donnees === '[DONE]') return;
          const texte = texteFragmentWorkersAi(jsonOuNull(ev.donnees));
          if (texte) yield texte;
        }
        return;
      }
      // Certains modèles ignorent `stream` : réponse complète.
      const texte = texteFragmentWorkersAi(resultat);
      if (!texte) throw new ErreurFournisseur('workers-ai', 'flux');
      yield texte;
    },
  };
}
