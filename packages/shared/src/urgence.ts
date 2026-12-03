/**
 * Calcul de l'urgence globale et synthèse automatique des besoins (cahier des charges §3.3).
 */
import {
  DOMAINES_EVALUATION,
  LIBELLES_DOMAINE_EVALUATION,
  LIBELLES_URGENCE,
  URGENCES,
  URGENCE_RANG,
  type DomaineEvaluation,
  type Urgence,
} from './constantes';

/** Urgence la plus élevée de deux niveaux. */
export function urgenceMax(a: Urgence, b: Urgence): Urgence {
  return URGENCE_RANG[a] >= URGENCE_RANG[b] ? a : b;
}

/** Compare deux urgences (tri décroissant : la plus critique d'abord). */
export function comparerUrgenceDecroissante(a: Urgence | null, b: Urgence | null): number {
  return (b ? URGENCE_RANG[b] : -1) - (a ? URGENCE_RANG[a] : -1);
}

/**
 * Urgence globale à partir des urgences par domaine :
 * - le niveau le plus élevé ;
 * - règle de cumul : deux domaines « élevé » ou plus → au moins « élevé ».
 * Retourne `null` si aucun domaine n'est évalué.
 */
export function urgenceGlobale(
  urgences: Partial<Record<DomaineEvaluation, Urgence | null | undefined>>,
): Urgence | null {
  const niveaux = Object.values(urgences).filter((u): u is Urgence => !!u && URGENCES.includes(u));
  if (niveaux.length === 0) return null;
  let globale = niveaux.reduce(urgenceMax);
  const nbEleves = niveaux.filter((u) => URGENCE_RANG[u] >= URGENCE_RANG.eleve).length;
  if (nbEleves >= 2) globale = urgenceMax(globale, 'eleve');
  return globale;
}

export interface EntreeSynthese {
  domaines: Partial<
    Record<DomaineEvaluation, { niveau: Urgence; besoins: readonly string[]; commentaire?: string | null }>
  >;
}

/**
 * Synthèse automatique des besoins : texte français structuré listant les besoins par domaine,
 * classés par criticité décroissante (puis dans l'ordre standard des domaines).
 */
export function syntheseBesoins(evaluation: EntreeSynthese): string {
  const entrees = DOMAINES_EVALUATION.flatMap((d) => {
    const e = evaluation.domaines[d];
    return e ? [{ domaine: d, ...e }] : [];
  });
  if (entrees.length === 0) return 'Aucun domaine évalué.';

  const globale = urgenceGlobale(Object.fromEntries(entrees.map((e) => [e.domaine, e.niveau])));
  const avecBesoins = entrees
    .filter((e) => e.besoins.length > 0 || URGENCE_RANG[e.niveau] > URGENCE_RANG.faible || e.commentaire)
    .sort(
      (a, b) =>
        URGENCE_RANG[b.niveau] - URGENCE_RANG[a.niveau] ||
        DOMAINES_EVALUATION.indexOf(a.domaine) - DOMAINES_EVALUATION.indexOf(b.domaine),
    );
  const sansBesoin = entrees.filter((e) => !avecBesoins.includes(e));

  const lignes: string[] = [];
  if (globale) lignes.push(`Urgence globale : ${LIBELLES_URGENCE[globale]}`);
  const critiques = avecBesoins.filter((e) => e.niveau === 'critique');
  if (critiques.length > 0) {
    lignes.push(
      `Prise en charge prioritaire recommandée (${critiques
        .map((e) => LIBELLES_DOMAINE_EVALUATION[e.domaine].toLowerCase())
        .join(', ')}).`,
    );
  }

  if (avecBesoins.length > 0) {
    lignes.push('', 'Besoins identifiés, par ordre de priorité :');
    avecBesoins.forEach((e, i) => {
      lignes.push(`${i + 1}. ${LIBELLES_DOMAINE_EVALUATION[e.domaine]} — ${LIBELLES_URGENCE[e.niveau]}`);
      for (const b of e.besoins) lignes.push(`   - ${b.trim()}`);
      if (e.commentaire?.trim()) lignes.push(`   Commentaire : ${e.commentaire.trim()}`);
    });
  }

  if (sansBesoin.length > 0) {
    lignes.push(
      '',
      `Domaines sans besoin signalé : ${sansBesoin.map((e) => LIBELLES_DOMAINE_EVALUATION[e.domaine]).join(', ')}.`,
    );
  }
  return lignes.join('\n');
}
