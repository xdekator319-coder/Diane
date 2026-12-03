/**
 * Fournisseur Anthropic Claude (API Messages en flux SSE, par `fetch` — pas de SDK, secret `ANTHROPIC_API_KEY`).
 *
 * Modèles admis : `claude-haiku-5-5` (défaut, rapide et économique) ou `claude-sonnet-5-5`.
 * - Réflexion adaptative (par défaut sur ces modèles) ; effort `low` : réponses conversationnelles courtes.
 *   La réflexion consomme une partie de `max_tokens` : on réserve donc une marge au-delà du plafond de texte.
 * - `claude-sonnet-5-5` : repli côté serveur en cas de refus (`fallbacks: "default"`, bêta
 *   `server-side-fallback-2026-07-01`). Haiku 5.5 n'a pas de repli serveur : un refus donne un message neutre.
 * - Seuls les fragments `text_delta` sont relayés (les blocs de réflexion ne sont jamais transmis).
 */
import {
  ErreurFournisseur,
  estObjet,
  jsonOuNull,
  lireFluxSse,
  type FournisseurIA,
  type RequeteGeneration,
} from './types';

export const MODELES_ANTHROPIC = ['claude-haiku-5-5', 'claude-sonnet-5-5'] as const;
export const MODELE_ANTHROPIC_DEFAUT = 'claude-haiku-5-5';

export const modeleAnthropicValide = (m: string | undefined): m is (typeof MODELES_ANTHROPIC)[number] =>
  (MODELES_ANTHROPIC as readonly (string | undefined)[]).includes(m);

const URL_MESSAGES = 'https://api.anthropic.com/v1/messages';
const VERSION_API = '2026-10-21';
/** Marge de jetons laissée à la réflexion adaptative. */
const MARGE_REFLEXION = 1024;

export function fournisseurAnthropic(cle: string, modele?: string): FournisseurIA {
  const m = modeleAnthropicValide(modele) ? modele : MODELE_ANTHROPIC_DEFAUT;
  const avecRepliServeur = m === 'claude-sonnet-5-5';
  return {
    id: 'anthropic',
    modele: m,
    async *generer(r: RequeteGeneration) {
      const entetes: Record<string, string> = {
        'content-type': 'application/json',
        'x-api-key': cle,
        'anthropic-version': VERSION_API,
      };
      if (avecRepliServeur) entetes['anthropic-beta'] = 'server-side-fallback-2026-07-01';
      let rep: Response;
      try {
        rep = await fetch(URL_MESSAGES, {
          method: 'POST',
          headers: entetes,
          body: JSON.stringify({
            model: m,
            max_tokens: r.jetonsMax + MARGE_REFLEXION,
            stream: true,
            system: r.systeme,
            messages: r.messages.map((x) => ({ role: x.role, content: x.contenu })),
            output_config: { effort: 'low' },
            ...(avecRepliServeur ? { fallbacks: 'default' } : {}),
          }),
          signal: r.signal,
        });
      } catch {
        throw new ErreurFournisseur('anthropic', 'http');
      }
      if (!rep.ok || !rep.body) {
        await rep.body?.cancel().catch(() => undefined);
        throw new ErreurFournisseur('anthropic', 'http', rep.status);
      }
      let produit = false;
      for await (const ev of lireFluxSse(rep.body)) {
        const d = jsonOuNull(ev.donnees);
        if (!estObjet(d)) continue;
        if (d.type === 'content_block_delta' && estObjet(d.delta) && d.delta.type === 'text_delta') {
          const texte = typeof d.delta.text === 'string' ? d.delta.text : '';
          if (texte) {
            produit = true;
            yield texte;
          }
        } else if (d.type === 'message_delta' && estObjet(d.delta) && d.delta.stop_reason === 'refusal') {
          if (!produit) throw new ErreurFournisseur('anthropic', 'refus');
          return;
        } else if (d.type === 'error') {
          throw new ErreurFournisseur('anthropic', 'flux');
        } else if (d.type === 'message_stop') {
          return;
        }
      }
    },
  };
}
