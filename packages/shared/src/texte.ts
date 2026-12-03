/**
 * Normalisation de texte et jetons de recherche (recherche Firestore par `array-contains`).
 */

const LIGATURES: Record<string, string> = {
  œ: 'oe',
  Œ: 'oe',
  æ: 'ae',
  Æ: 'ae',
  ß: 'ss',
  ø: 'o',
  Ø: 'o',
  ł: 'l',
  Ł: 'l',
  đ: 'd',
  Đ: 'd',
};

/** Minuscules, sans accents ni ligatures, ponctuation remplacée par des espaces, espaces fusionnés. */
export function normaliser(texte: string | null | undefined): string {
  if (!texte) return '';
  return texte
    .replace(/[œŒæÆßøØłŁđĐ]/g, (c) => LIGATURES[c] ?? c)
    .normalize('NFD')
    .replace(/\p{Mn}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Ne garde que les chiffres. */
export function chiffres(texte: string | null | undefined): string {
  return (texte ?? '').replace(/\D/g, '');
}

/** Longueur minimale d'un préfixe indexé. */
export const LONGUEUR_MIN_PREFIXE = 2;

/** Préfixes d'un mot (du plus court au mot entier), à partir de `LONGUEUR_MIN_PREFIXE` caractères. */
export function prefixes(mot: string, min = LONGUEUR_MIN_PREFIXE): string[] {
  const res: string[] = [];
  for (let i = Math.min(min, mot.length); i <= mot.length; i++) res.push(mot.slice(0, i));
  return res;
}

/**
 * Jetons de recherche génériques pour des valeurs textuelles : chaque mot normalisé et ses préfixes,
 * plus l'expression complète normalisée (sans espaces).
 */
export function jetonsTexte(...valeurs: (string | null | undefined)[]): string[] {
  const jetons = new Set<string>();
  for (const v of valeurs) {
    const n = normaliser(v);
    if (!n) continue;
    const mots = n.split(' ');
    for (const mot of mots) for (const p of prefixes(mot)) jetons.add(p);
    if (mots.length > 1) jetons.add(mots.join(''));
  }
  return [...jetons].sort();
}

/** Sous-ensemble d'un dossier utile au calcul des jetons et de la clé de doublon. */
export interface EntreeRechercheDossier {
  numero?: string | null;
  identite: { nom: string; prenom: string; nomUsage?: string | null; dateNaissance?: string | null };
  coordonnees?: { telephones?: readonly { numero: string }[]; courriel?: string | null } | null;
}

/**
 * Jetons de recherche d'un dossier : nom, prénom, nom d'usage (mots et préfixes), numéro de dossier
 * (forme complète normalisée et suffixe), chiffres de téléphone (numéro complet, 10 et 7 derniers chiffres,
 * 4 derniers chiffres) et date de naissance (`AAAA-MM-JJ` et `AAAAMMJJ`).
 */
export function jetonsRecherche(dossier: EntreeRechercheDossier): string[] {
  const { identite } = dossier;
  const jetons = new Set<string>(jetonsTexte(identite.nom, identite.prenom, identite.nomUsage));
  // Nom complet dans les deux sens, sans espace.
  const nom = normaliser(identite.nom).replace(/ /g, '');
  const prenom = normaliser(identite.prenom).replace(/ /g, '');
  if (nom && prenom) {
    jetons.add(prenom + nom);
    jetons.add(nom + prenom);
  }
  if (dossier.numero) {
    const num = dossier.numero.toLowerCase();
    jetons.add(num);
    jetons.add(num.replace(/-/g, ''));
    const suffixe = num.split('-')[2];
    if (suffixe) jetons.add(suffixe);
  }
  for (const t of dossier.coordonnees?.telephones ?? []) {
    const c = chiffres(t.numero);
    if (c.length < 4) continue;
    jetons.add(c);
    if (c.length > 10) jetons.add(c.slice(-10));
    if (c.length >= 7) jetons.add(c.slice(-7));
    jetons.add(c.slice(-4));
  }
  if (identite.dateNaissance) {
    jetons.add(identite.dateNaissance);
    jetons.add(identite.dateNaissance.replace(/-/g, ''));
  }
  return [...jetons].filter(Boolean).sort();
}

/**
 * Jeton à utiliser pour interroger `recherche` (array-contains) à partir d'une saisie libre :
 * le plus long mot normalisé, ou les chiffres si la saisie est un numéro de téléphone.
 */
export function jetonRequete(saisie: string): string | null {
  const brut = saisie.trim();
  if (!brut) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(brut)) return brut;
  if (/^d-\d{6}-[a-z0-9]{4}$/i.test(brut)) return brut.toLowerCase();
  const c = chiffres(brut);
  if (c.length >= 4 && c.length >= brut.replace(/\s/g, '').length - 4)
    return c.length > 10 ? c.slice(-10) : c;
  const mots = normaliser(brut).split(' ').filter(Boolean);
  if (mots.length === 0) return null;
  return mots.reduce((a, b) => (b.length > a.length ? b : a));
}

/** Clé de détection exacte des doublons : `normaliser(nom)|normaliser(prenom)|dateNaissance`. */
export function cleDoublon(identite: { nom: string; prenom: string; dateNaissance?: string | null }): string {
  return `${normaliser(identite.nom)}|${normaliser(identite.prenom)}|${identite.dateNaissance ?? ''}`;
}

/** Distance de Levenshtein (insertion, suppression, substitution). */
export function distanceLevenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let precedente = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const courante = [i];
    for (let j = 1; j <= b.length; j++) {
      const cout = a[i - 1] === b[j - 1] ? 0 : 1;
      courante[j] = Math.min(
        (courante[j - 1] ?? 0) + 1,
        (precedente[j] ?? 0) + 1,
        (precedente[j - 1] ?? 0) + cout,
      );
    }
    precedente = courante;
  }
  return precedente[b.length] ?? 0;
}
