/**
 * Détection des doublons potentiels entre deux personnes (pré-demande portail, création de dossier).
 */
import { chiffres, cleDoublon, distanceLevenshtein, normaliser } from './texte';

/** Score à partir duquel deux fiches sont signalées comme doublons potentiels. */
export const SEUIL_DOUBLON = 50;

/** Distance de Levenshtein maximale pour considérer deux noms comme « proches ». */
export const DISTANCE_NOMS_PROCHES = 2;

export interface EntreeDoublon {
  nom: string;
  prenom: string;
  dateNaissance?: string | null;
  telephones?: readonly string[] | null;
  courriel?: string | null;
}

export interface ResultatDoublon {
  /** 0 à 100. */
  score: number;
  /** Motifs lisibles en français. */
  motifs: string[];
}

export const MOTIFS_DOUBLON = {
  cleExacte: 'Même nom, prénom et date de naissance',
  memesNoms: 'Même nom et prénom',
  memesNomsDateInconnue: 'Même nom et prénom (date de naissance non renseignée sur l’une des fiches)',
  nomsProches: 'Nom et prénom très proches avec la même date de naissance',
  inversion: 'Nom et prénom inversés',
  telephone: 'Même numéro de téléphone',
  courriel: 'Même adresse courriel',
} as const;

function telephonesNormalises(t: readonly string[] | null | undefined): Set<string> {
  const res = new Set<string>();
  for (const n of t ?? []) {
    const c = chiffres(n);
    if (c.length >= 7) res.add(c.length > 10 ? c.slice(-10) : c);
  }
  return res;
}

/** Compare deux personnes et retourne un score de similarité (0..100) et les motifs. */
export function scoreDoublon(a: EntreeDoublon, b: EntreeDoublon): ResultatDoublon {
  const motifs: string[] = [];
  let score = 0;

  const nomA = normaliser(a.nom);
  const nomB = normaliser(b.nom);
  const prenomA = normaliser(a.prenom);
  const prenomB = normaliser(b.prenom);
  const memeDdn = !!a.dateNaissance && a.dateNaissance === b.dateNaissance;
  const nomsIdentiques = !!nomA && nomA === nomB && !!prenomA && prenomA === prenomB;

  if (memeDdn && nomsIdentiques && cleDoublon(a) === cleDoublon(b)) {
    score += 90;
    motifs.push(MOTIFS_DOUBLON.cleExacte);
  } else if (nomsIdentiques) {
    // Q-28 : une date de naissance absente (saisie rapide à l'accueil) ne contredit rien → doublon signalé.
    // Seules deux dates présentes ET différentes affaiblissent le rapprochement.
    const datesContradictoires =
      !!a.dateNaissance && !!b.dateNaissance && a.dateNaissance !== b.dateNaissance;
    score += datesContradictoires ? 30 : 60;
    motifs.push(datesContradictoires ? MOTIFS_DOUBLON.memesNoms : MOTIFS_DOUBLON.memesNomsDateInconnue);
  } else if (
    memeDdn &&
    nomA &&
    nomB &&
    prenomA &&
    prenomB &&
    distanceLevenshtein(nomA, nomB) <= DISTANCE_NOMS_PROCHES &&
    distanceLevenshtein(prenomA, prenomB) <= DISTANCE_NOMS_PROCHES
  ) {
    score += 70;
    motifs.push(MOTIFS_DOUBLON.nomsProches);
  }

  if (nomA && prenomA && nomA !== prenomA && nomA === prenomB && prenomA === nomB) {
    score += memeDdn || !a.dateNaissance || !b.dateNaissance ? 60 : 30;
    motifs.push(MOTIFS_DOUBLON.inversion);
  }

  const telA = telephonesNormalises(a.telephones);
  const telB = telephonesNormalises(b.telephones);
  if ([...telA].some((t) => telB.has(t))) {
    score += 40;
    motifs.push(MOTIFS_DOUBLON.telephone);
  }

  const courrielA = a.courriel?.trim().toLowerCase();
  if (courrielA && courrielA === b.courriel?.trim().toLowerCase()) {
    score += 40;
    motifs.push(MOTIFS_DOUBLON.courriel);
  }

  return { score: Math.min(100, score), motifs };
}

/** Vrai si le score atteint le seuil de signalement. */
export function estDoublonPotentiel(r: ResultatDoublon, seuil = SEUIL_DOUBLON): boolean {
  return r.score >= seuil;
}
