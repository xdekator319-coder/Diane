/**
 * Détection des doublons avant création (logique pure, testée).
 *
 * Requêtes ciblées (toutes autorisées au personnel qui lit librement les dossiers) :
 * - `cleDoublon == normaliser(nom)|normaliser(prenom)|dateNaissance` ;
 * - `recherche array-contains` : nom complet (« prenomnom »), date de naissance, chiffres de chaque téléphone ;
 * - `coordonnees.courriel == courriel`.
 * Les candidats sont ensuite notés par `scoreDoublon` (@diane/shared) ; seuls ceux qui atteignent
 * `SEUIL_DOUBLON` sont proposés.
 */
import {
  chiffres,
  cleDoublon,
  estDoublonPotentiel,
  normaliser,
  scoreDoublon,
  type AvecId,
  type Dossier,
  type EntreeDoublon,
} from '@diane/shared';

/** Critères des requêtes ciblées. */
export interface CriteresDoublons {
  cle: string;
  jetons: string[];
  courriel: string | null;
}

/** Jeton de recherche d'un numéro de téléphone (10 derniers chiffres, ou le numéro complet s'il est plus court). */
export function jetonTelephone(numero: string): string | null {
  const c = chiffres(numero);
  if (c.length < 7) return null;
  return c.length > 10 ? c.slice(-10) : c;
}

export function criteresDoublons(candidat: EntreeDoublon): CriteresDoublons {
  const jetons = new Set<string>();
  const nom = normaliser(candidat.nom).replace(/ /g, '');
  const prenom = normaliser(candidat.prenom).replace(/ /g, '');
  if (nom && prenom) jetons.add(prenom + nom);
  if (candidat.dateNaissance) jetons.add(candidat.dateNaissance);
  for (const t of candidat.telephones ?? []) {
    const j = jetonTelephone(t);
    if (j) jetons.add(j);
  }
  const courriel = candidat.courriel?.trim().toLowerCase() || null;
  return { cle: cleDoublon(candidat), jetons: [...jetons], courriel };
}

/** Entrée de comparaison d'un dossier existant. */
export function entreeDoublonDossier(d: Pick<Dossier, 'identite' | 'coordonnees'>): EntreeDoublon {
  return {
    nom: d.identite.nom,
    prenom: d.identite.prenom,
    dateNaissance: d.identite.dateNaissance ?? null,
    telephones: d.coordonnees.telephones.map((t) => t.numero),
    courriel: d.coordonnees.courriel ?? null,
  };
}

export interface CorrespondanceDoublon {
  dossier: AvecId<Dossier>;
  score: number;
  motifs: string[];
}

/**
 * Note les dossiers candidats (dédoublonnés par identifiant), écarte les dossiers refusés
 * (pré-dossiers rejetés ou fusionnés) et trie par score décroissant.
 */
export function correspondancesDoublons(
  candidat: EntreeDoublon,
  dossiers: readonly AvecId<Dossier>[],
): CorrespondanceDoublon[] {
  const vus = new Map<string, CorrespondanceDoublon>();
  for (const d of dossiers) {
    if (vus.has(d.id) || d.statut === 'refuse') continue;
    const r = scoreDoublon(candidat, entreeDoublonDossier(d));
    if (estDoublonPotentiel(r)) vus.set(d.id, { dossier: d, score: r.score, motifs: r.motifs });
  }
  return [...vus.values()].sort(
    (a, b) => b.score - a.score || a.dossier.numero.localeCompare(b.dossier.numero),
  );
}

/** Détail d'audit d'une création malgré des doublons (identifiants techniques seulement + justification). */
export function detailAuditDoublons(numeros: readonly string[], justification: string): string {
  const liste = numeros.slice(0, 10).join(', ');
  const suite = numeros.length > 10 ? ` (+${numeros.length - 10})` : '';
  return `Création malgré ${numeros.length} doublon(s) potentiel(s) : ${liste}${suite}. Justification : ${justification.trim()}`.slice(
    0,
    2000,
  );
}
