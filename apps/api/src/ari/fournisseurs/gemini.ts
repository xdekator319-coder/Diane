/**
 * Fournisseur Google Gemini (API Generative Language, secret `GEMINI_API_KEY`), en flux SSE
 * (`:streamGenerateContent?alt=sse`). Modèle par défaut : `gemini-3.5-flash-lite` (stable, économique) ;
 * remplaçable par `config/ari.modele` (`gemini-…`).
 *
 * La clé est transmise dans l'en-tête `x-goog-api-key` (jamais dans l'URL, jamais journalisée).
 */
import {
  ErreurFournisseur,
  estObjet,
  jsonOuNull,
  lireFluxSse,
  type FournisseurIA,
  type RequeteGeneration,
} from './types';

export const MODELE_GEMINI_DEFAUT = 'gemini-3.5-flash-lite';

export const modeleGeminiValide = (m: string | undefined): m is string =>
  !!m && /^gemini-[a-z0-9.-]{1,60}$/.test(m);

const URL_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

/** Texte d'un fragment `GenerateContentResponse`. */
export function texteFragmentGemini(donnees: unknown): { texte: string; bloque: boolean } {
  if (!estObjet(donnees)) return { texte: '', bloque: false };
  const retour = donnees.promptFeedback;
  if (estObjet(retour) && typeof retour.blockReason === 'string') return { texte: '', bloque: true };
  const candidat = Array.isArray(donnees.candidates) ? donnees.candidates[0] : undefined;
  if (!estObjet(candidat)) return { texte: '', bloque: false };
  const bloque = candidat.finishReason === 'SAFETY' || candidat.finishReason === 'PROHIBITED_CONTENT';
  const contenu = candidat.content;
  const parties = estObjet(contenu) && Array.isArray(contenu.parts) ? contenu.parts : [];
  const texte = parties
    .map((p) => (estObjet(p) && typeof p.text === 'string' && p.thought !== true ? p.text : ''))
    .join('');
  return { texte, bloque };
}

export function fournisseurGemini(cle: string, modele?: string): FournisseurIA {
  const m = modeleGeminiValide(modele) ? modele : MODELE_GEMINI_DEFAUT;
  return {
    id: 'gemini',
    modele: m,
    async *generer(r: RequeteGeneration) {
      let rep: Response;
      try {
        rep = await fetch(`${URL_BASE}/${encodeURIComponent(m)}:streamGenerateContent?alt=sse`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-goog-api-key': cle },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: r.systeme }] },
            contents: r.messages.map((x) => ({
              role: x.role === 'assistant' ? 'model' : 'user',
              parts: [{ text: x.contenu }],
            })),
            generationConfig: { maxOutputTokens: r.jetonsMax, temperature: 0.3 },
          }),
          signal: r.signal,
        });
      } catch {
        throw new ErreurFournisseur('gemini', 'http');
      }
      if (!rep.ok || !rep.body) {
        await rep.body?.cancel().catch(() => undefined);
        throw new ErreurFournisseur('gemini', 'http', rep.status);
      }
      let produit = false;
      for await (const ev of lireFluxSse(rep.body)) {
        const { texte, bloque } = texteFragmentGemini(jsonOuNull(ev.donnees));
        if (texte) {
          produit = true;
          yield texte;
        }
        if (bloque && !produit) throw new ErreurFournisseur('gemini', 'refus');
      }
    },
  };
}
