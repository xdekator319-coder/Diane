/**
 * Utilitaires liés au dossier : numéro, sensibilité des pièces, conservation, âge.
 */
import {
  ALPHABET_NUMERO_DOSSIER,
  SENSIBILITE_PAR_CATEGORIE,
  type CategorieDocument,
  type SensibiliteDocument,
} from './constantes';

type CryptoMinimal = { getRandomValues<T extends Uint32Array>(tableau: T): T };

/** Nombre aléatoire dans [0, 1) — cryptographique si disponible (navigateur, Worker, Node ≥ 20). */
function aleatoireDefaut(): number {
  const c = (globalThis as { crypto?: CryptoMinimal }).crypto;
  if (c?.getRandomValues) {
    const t = c.getRandomValues(new Uint32Array(1));
    return (t[0] ?? 0) / 2 ** 32;
  }
  return Math.random();
}

const deuxChiffres = (n: number): string => String(n).padStart(2, '0');

/** Date civile locale `AAAA-MM-JJ` d'un objet `Date`. */
export function dateCivile(date: Date): string {
  return `${date.getFullYear()}-${deuxChiffres(date.getMonth() + 1)}-${deuxChiffres(date.getDate())}`;
}

/** Analyse une date civile `AAAA-MM-JJ` (minuit local). Retourne `null` si invalide. */
export function analyserDateCivile(valeur: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(valeur);
  if (!m) return null;
  const a = Number(m[1]);
  const mo = Number(m[2]) - 1;
  const j = Number(m[3]);
  const d = new Date(a, mo, j);
  return d.getFullYear() === a && d.getMonth() === mo && d.getDate() === j ? d : null;
}

/**
 * Numéro de dossier `D-AAMMJJ-XXXX` (date locale ; suffixe aléatoire sans caractères ambigus).
 * Généré côté client : compatible hors-ligne. `aleatoire` permet des tests déterministes.
 */
export function genererNumeroDossier(
  date: Date = new Date(),
  aleatoire: () => number = aleatoireDefaut,
): string {
  const aammjj = `${deuxChiffres(date.getFullYear() % 100)}${deuxChiffres(date.getMonth() + 1)}${deuxChiffres(
    date.getDate(),
  )}`;
  let suffixe = '';
  for (let i = 0; i < 4; i++) {
    const idx = Math.floor(aleatoire() * ALPHABET_NUMERO_DOSSIER.length) % ALPHABET_NUMERO_DOSSIER.length;
    suffixe += ALPHABET_NUMERO_DOSSIER[idx];
  }
  return `D-${aammjj}-${suffixe}`;
}

/** Expression régulière d'un numéro de dossier valide. */
export const REGEX_NUMERO_DOSSIER = new RegExp(`^D-\\d{6}-[${ALPHABET_NUMERO_DOSSIER}]{4}$`);

/** Sensibilité dérivée de la catégorie (identité, domicile, consentement → administratif ; le reste → sensible). */
export function sensibiliteDocument(categorie: CategorieDocument): SensibiliteDocument {
  return SENSIBILITE_PAR_CATEGORIE[categorie];
}

/**
 * Date de fin de conservation (`AAAA-MM-JJ`) : date de clôture + `annees`.
 * Un 29 février tombe au 28 février d'une année non bissextile.
 */
export function dateConservation(dateCloture: Date | string, annees: number): string {
  const d = typeof dateCloture === 'string' ? analyserDateCivile(dateCloture) : dateCloture;
  if (!d) throw new Error(`Date de clôture invalide : ${String(dateCloture)}`);
  const annee = d.getFullYear() + annees;
  const mois = d.getMonth();
  const dernierJour = new Date(annee, mois + 1, 0).getDate();
  return dateCivile(new Date(annee, mois, Math.min(d.getDate(), dernierJour)));
}

/** Âge révolu à la date de référence ; `null` si la date de naissance est absente ou invalide. */
export function calculerAge(
  dateNaissance: string | null | undefined,
  reference: Date = new Date(),
): number | null {
  if (!dateNaissance) return null;
  const n = analyserDateCivile(dateNaissance);
  if (!n) return null;
  let age = reference.getFullYear() - n.getFullYear();
  const avantAnniversaire =
    reference.getMonth() < n.getMonth() ||
    (reference.getMonth() === n.getMonth() && reference.getDate() < n.getDate());
  if (avantAnniversaire) age--;
  return age >= 0 ? age : null;
}

/** « Prénom Nom » (avec le nom d'usage entre parenthèses s'il diffère). */
export function nomComplet(identite: { nom: string; prenom: string; nomUsage?: string | null }): string {
  const base = `${identite.prenom.trim()} ${identite.nom.trim()}`.trim();
  const usage = identite.nomUsage?.trim();
  return usage && usage.toLowerCase() !== identite.nom.trim().toLowerCase() ? `${base} (${usage})` : base;
}

/**
 * T-01 : l'adresse courriel d'un dossier venu du portail (`canal: 'portail'`) a été saisie par l'auteur de la
 * pré-demande, qui n'est pas forcément la personne. Le portail n'y est ouvert (« Accès au portail ») et les
 * rappels par courriel n'y sont envoyés qu'une fois cette adresse confirmée avec la personne par un membre du
 * personnel (`interne/controle.adressePortail`, écrit par l'API). La confirmation vaut pour une adresse : si le
 * courriel de la fiche change, il est de nouveau à confirmer. Les autres canaux ne sont pas concernés
 * (adresse saisie par le personnel). Comparaison sans casse ni espaces.
 */
export function adressePortailConfirmee(
  canal: unknown,
  courrielFiche: string | null | undefined,
  confirmation: { courriel?: unknown } | null | undefined,
): boolean {
  if (canal !== 'portail') return true;
  const fiche = typeof courrielFiche === 'string' ? courrielFiche.trim().toLowerCase() : '';
  const confirme =
    typeof confirmation?.courriel === 'string' ? confirmation.courriel.trim().toLowerCase() : '';
  return fiche !== '' && fiche === confirme;
}

/**
 * Compte créé en ligne par son titulaire (profil `origine: 'auto_inscription'`). Un tel compte ne porte jamais
 * qu'un pré-dossier ; il n'écrit rien directement dans Firestore (ni message, ni entrée de journal, ni
 * notification) : tout passe par l'API, qui plafonne et journalise. Même condition que les règles Firestore.
 */
export function estCompteAutoInscrit(profil: { origine?: unknown } | null | undefined): boolean {
  return profil?.origine === 'auto_inscription';
}
