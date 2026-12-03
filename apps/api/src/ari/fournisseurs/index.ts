/**
 * Choix du fournisseur d'Ari d'après `config/ari` et les secrets/liaisons présents.
 *
 * Règle : fournisseur configuré si utilisable ; sinon repli sur `workers-ai` (liaison `AI`), signalé dans
 * `/api/ari/statut` (`repli: true`) ; sans liaison `AI` non plus → Ari indisponible.
 */
import type { ConfigAriSaisie, FournisseurAri } from '@diane/shared';

import type { Env } from '../../env';
import { fournisseurAnthropic } from './anthropic';
import { fournisseurGemini } from './gemini';
import type { FournisseurIA, IdFournisseur } from './types';
import { fournisseurWorkersAi } from './workers-ai';

export * from './types';
export { MODELE_ANTHROPIC_DEFAUT, MODELES_ANTHROPIC, fournisseurAnthropic } from './anthropic';
export { MODELE_GEMINI_DEFAUT, fournisseurGemini } from './gemini';
export { MODELE_WORKERS_AI_DEFAUT, fournisseurWorkersAi } from './workers-ai';

/** Fabrique (remplaçable dans les tests par des fournisseurs simulés). */
export type FabriqueFournisseur = (id: IdFournisseur, env: Env, modele: string | undefined) => FournisseurIA;

export const fabriqueParDefaut: FabriqueFournisseur = (id, env, modele) => {
  switch (id) {
    case 'workers-ai':
      return fournisseurWorkersAi(env.AI, modele);
    case 'gemini':
      return fournisseurGemini(env.GEMINI_API_KEY ?? '', modele);
    case 'anthropic':
      return fournisseurAnthropic(env.ANTHROPIC_API_KEY ?? '', modele);
  }
};

/** Fournisseurs réellement utilisables par ce Worker (`aucun` toujours présent). */
export function fournisseursDisponibles(env: Env): FournisseurAri[] {
  const res: FournisseurAri[] = [];
  if (env.AI) res.push('workers-ai');
  if (env.GEMINI_API_KEY) res.push('gemini');
  if (env.ANTHROPIC_API_KEY) res.push('anthropic');
  res.push('aucun');
  return res;
}

export interface ChoixFournisseur {
  /** `null` : aucun fournisseur utilisable (ou Ari configurée sur « aucun »). */
  id: IdFournisseur | null;
  /** Modèle demandé au fournisseur retenu (`undefined` : défaut du fournisseur). */
  modele: string | undefined;
  /** Le fournisseur configuré est inutilisable : repli sur `workers-ai`. */
  repli: boolean;
}

export function choisirFournisseur(
  env: Env,
  config: Pick<ConfigAriSaisie, 'fournisseur' | 'modele'> & {
    acceptationExterne?: Pick<NonNullable<ConfigAriSaisie['acceptationExterne']>, 'fournisseur'>;
  },
): ChoixFournisseur {
  const dispo = fournisseursDisponibles(env);
  const voulu = config.fournisseur;
  if (voulu === 'aucun' || !(['workers-ai', 'gemini', 'anthropic'] as const).includes(voulu)) {
    return { id: null, modele: undefined, repli: false };
  }
  // S-11 / N-14 : un fournisseur externe (hors infrastructure) exige l'acceptation explicite du super
  // administrateur POUR CE fournisseur (`config/ari.acceptationExterne.fournisseur`) ; sinon repli sur
  // Workers AI. Une acceptation donnée pour un autre fournisseur ne vaut pas.
  if (voulu !== 'workers-ai' && config.acceptationExterne?.fournisseur !== voulu) {
    return dispo.includes('workers-ai')
      ? { id: 'workers-ai', modele: undefined, repli: true }
      : { id: null, modele: undefined, repli: true };
  }
  if (dispo.includes(voulu)) return { id: voulu, modele: config.modele, repli: false };
  // Le modèle configuré visait un autre fournisseur : celui par défaut de Workers AI s'applique.
  if (voulu !== 'workers-ai' && dispo.includes('workers-ai')) {
    return { id: 'workers-ai', modele: undefined, repli: true };
  }
  return { id: null, modele: undefined, repli: voulu !== 'workers-ai' };
}
