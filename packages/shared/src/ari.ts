/**
 * Ari — fonctions pures partagées entre la PWA et l'API (docs/ARCHITECTURE.md §9).
 *
 * - `filtrerDonneesPersonnelles` : filtre de motifs (courriels, téléphones, NAS, RAMQ, cartes, codes postaux,
 *   adresses, dates de naissance) appliqué côté client avant l'envoi ET revérifié côté serveur.
 * - `Pseudonymiseur` : noms → jetons « [Personne A] » et inverse (dé-pseudonymisation locale de la réponse).
 * - `detecterDetresse` / `messageRessourcesUrgence` : détection de crise par motifs, indépendante du modèle.
 * - `AnalyseurSse` / `formaterSse` : lecture et écriture des flux « server-sent events ».
 *
 * Aucune dépendance (ni DOM, ni Node) : exécutable dans le navigateur, le Worker et les tests.
 */
import { RESSOURCES_URGENCE, type AudienceAri } from './constantes';
import { normaliser } from './texte';

// ---------------------------------------------------------------------------
// Constantes
// ---------------------------------------------------------------------------

/** Mention permanente affichée avec toute réponse d'Ari. */
export const MENTION_ARI = 'Ari peut se tromper ; vérifiez toujours les informations importantes.';

/**
 * Bornes strictes d'une conversation (plus restrictives que le schéma de requête, appliquées par l'API ;
 * le client s'y conforme pour éviter un refus).
 */
export const LIMITES_ARI = {
  /** Messages conservés dans l'historique envoyé (les plus anciens sont abandonnés côté client). */
  messagesMax: 20,
  /** Somme des caractères de tous les messages. */
  caracteresMessagesMax: 24_000,
  /** Caractères du contexte pseudonymisé. */
  caracteresContexteMax: 16_000,
  /** Jetons de sortie maximaux demandés au fournisseur. */
  jetonsSortieMax: 1_200,
} as const;

// ---------------------------------------------------------------------------
// Filtre de données personnelles
// ---------------------------------------------------------------------------

export type CategorieDonneePersonnelle =
  'courriel' | 'telephone' | 'identifiant' | 'code_postal' | 'adresse' | 'date_naissance';

const LIBELLES_MASQUE: Record<CategorieDonneePersonnelle, string> = {
  courriel: '[courriel retiré]',
  telephone: '[téléphone retiré]',
  identifiant: '[identifiant retiré]',
  code_postal: '[code postal retiré]',
  adresse: '[adresse retirée]',
  date_naissance: '[date de naissance retirée]',
};

/** Pas de chiffre (ni lettre/chiffre selon le cas) immédiatement avant/après : évite de couper un nombre. */
const SANS_CHIFFRE_AVANT = '(?<![\\p{N}])';
const SANS_CHIFFRE_APRES = '(?![\\p{N}])';
const SANS_MOT_AVANT = '(?<![\\p{L}\\p{N}])';
const SANS_MOT_APRES = '(?![\\p{L}\\p{N}])';

/** Motifs dans l'ordre d'application (du plus spécifique au plus général). */
const MOTIFS: readonly [CategorieDonneePersonnelle, RegExp][] = [
  ['courriel', /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.\p{L}{2,}/gu],
  // Date de naissance annoncée (« né le 3 mars 1990 », « DDN : 1990-03-03 », « born 03/03/1990 »).
  [
    'date_naissance',
    new RegExp(
      `${SANS_MOT_AVANT}(?:n[ée]e?s?\\s+le|date\\s+de\\s+naissance|ddn|dob|born(?:\\s+on)?|naissance)\\s*[:：]?\\s*` +
        `(?:\\d{4}[-/.]\\d{1,2}[-/.]\\d{1,2}|\\d{1,2}[-/.]\\d{1,2}[-/.]\\d{2,4}|` +
        `\\d{1,2}(?:er)?\\s+\\p{L}+\\.?\\s+\\d{4}|\\p{L}+\\.?\\s+\\d{1,2},?\\s+\\d{4})`,
      'giu',
    ),
  ],
  // Numéros de carte (13 à 19 chiffres, séparateurs facultatifs).
  ['identifiant', new RegExp(`${SANS_CHIFFRE_AVANT}(?:\\d[ -]?){12,18}\\d${SANS_CHIFFRE_APRES}`, 'gu')],
  // Téléphones nord-américains (+1, parenthèses, points, tirets, espaces) et internationaux « +33 … ».
  [
    'telephone',
    new RegExp(
      `${SANS_CHIFFRE_AVANT}(?:\\+?1[\\s.-]?)?\\(?\\d{3}\\)?[\\s.-]?\\d{3}[\\s.-]?\\d{4}${SANS_CHIFFRE_APRES}` +
        `(?:\\s*(?:poste|ext\\.?|x)\\s*\\d{1,6})?`,
      'giu',
    ),
  ],
  ['telephone', new RegExp(`\\+\\d{1,3}(?:[\\s.-]?\\d{1,4}){3,6}${SANS_CHIFFRE_APRES}`, 'gu')],
  // Numéro local à 7 chiffres avec séparateur (« 555-1234 », « 555 1234 ») (S-11).
  ['telephone', new RegExp(`${SANS_CHIFFRE_AVANT}\\d{3}[\\s.-]\\d{4}${SANS_CHIFFRE_APRES}`, 'gu')],
  // NAS canadien (9 chiffres, groupés 3-3-3 ou non).
  [
    'identifiant',
    new RegExp(`${SANS_CHIFFRE_AVANT}\\d{3}[\\s-]?\\d{3}[\\s-]?\\d{3}${SANS_CHIFFRE_APRES}`, 'gu'),
  ],
  // Numéro d'assurance maladie du Québec (RAMQ) : 4 lettres + 8 chiffres.
  ['identifiant', new RegExp(`${SANS_MOT_AVANT}\\p{L}{4}[\\s-]?\\d{4}[\\s-]?\\d{4}${SANS_MOT_APRES}`, 'gu')],
  // Toute autre suite de 8 chiffres ou plus (permis, comptes, dossiers externes).
  ['identifiant', new RegExp(`${SANS_CHIFFRE_AVANT}\\d{8,}${SANS_CHIFFRE_APRES}`, 'gu')],
  // Code postal canadien.
  [
    'code_postal',
    new RegExp(
      `${SANS_MOT_AVANT}[ABCEGHJ-NPRSTVXY]\\d[ABCEGHJ-NPRSTV-Z][ -]?\\d[ABCEGHJ-NPRSTV-Z]\\d${SANS_MOT_APRES}`,
      'giu',
    ),
  ],
  // Adresse civique : numéro + type de voie + nom (jusqu'à la fin du segment).
  [
    'adresse',
    new RegExp(
      `${SANS_CHIFFRE_AVANT}\\d{1,6}[A-Za-z]?(?:[-–]\\d{1,6})?,?\\s+` +
        `(?:rue|avenue|av\\.|boulevard|boul\\.|bd|chemin|ch\\.|route|rang|place|all[ée]e|impasse|mont[ée]e|c[ôo]te|` +
        `croissant|terrasse|promenade|street|st\\.|road|rd\\.|drive|dr\\.|blvd|lane|court|crescent|way)` +
        `${SANS_MOT_APRES}[^\\n,;.]{0,60}`,
      'giu',
    ),
  ],
];

export interface ResultatFiltre {
  texte: string;
  /** Nombre de remplacements effectués, par catégorie. */
  remplacements: Partial<Record<CategorieDonneePersonnelle, number>>;
  total: number;
}

/**
 * Remplace les données personnelles reconnues par un masque lisible (« [courriel retiré] »…).
 * Idempotent (les masques ne sont pas reconnus par les motifs).
 */
export function filtrerDonneesPersonnelles(texte: string): ResultatFiltre {
  const remplacements: Partial<Record<CategorieDonneePersonnelle, number>> = {};
  let total = 0;
  let resultat = texte;
  for (const [categorie, motif] of MOTIFS) {
    motif.lastIndex = 0;
    resultat = resultat.replace(motif, () => {
      remplacements[categorie] = (remplacements[categorie] ?? 0) + 1;
      total++;
      return LIBELLES_MASQUE[categorie];
    });
  }
  return { texte: resultat, remplacements, total };
}

// ---------------------------------------------------------------------------
// Pseudonymisation
// ---------------------------------------------------------------------------

const echapper = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const sansAccents = (s: string): string => s.normalize('NFD').replace(/\p{Mn}/gu, '');

/** Lettre(s) d'un jeton : A…Z, puis AA, AB… */
function lettres(n: number): string {
  let s = '';
  let i = n;
  do {
    s = String.fromCharCode(65 + (i % 26)) + s;
    i = Math.floor(i / 26) - 1;
  } while (i >= 0);
  return s;
}

export interface EntreePseudonyme {
  jeton: string;
  /** Libellé d'origine (affiché après dé-pseudonymisation). */
  original: string;
}

/**
 * Table de correspondance noms ↔ jetons, propre à une conversation et conservée en mémoire côté client
 * (jamais envoyée au serveur).
 *
 * ```ts
 * const p = new Pseudonymiseur();
 * p.ajouterPersonne(['Camille', 'Fictif'], 'Camille Fictif');     // → « [Personne A] »
 * const envoye = p.pseudonymiser('Camille Fictif a appelé.');      // « [Personne A] a appelé. »
 * const affiche = p.depseudonymiser('[Personne A] doit rappeler.'); // « Camille Fictif doit rappeler. »
 * ```
 */
export class Pseudonymiseur {
  private readonly entrees: EntreePseudonyme[] = [];
  /** Variantes (formes complètes puis parties) → jeton, triées par longueur décroissante à l'usage. */
  private readonly variantes = new Map<string, string>();
  private motifNoms: RegExp | null = null;

  /**
   * Enregistre une personne et renvoie son jeton. `parties` : prénom, nom, nom d'usage… (les formes
   * « prénom nom » et « nom prénom » sont ajoutées automatiquement). Les parties de moins de 2 lettres sont ignorées.
   */
  ajouterPersonne(
    parties: readonly (string | null | undefined)[],
    libelle?: string,
    prefixe = 'Personne',
  ): string {
    const propres = parties.map((p) => (p ?? '').trim()).filter((p) => p.length >= 2);
    const original = (libelle ?? propres.join(' ')).trim() || prefixe;
    const existant = propres
      .map((p) => this.variantes.get(p.toLocaleLowerCase('fr')))
      .find((j): j is string => !!j);
    if (
      existant &&
      propres.length > 0 &&
      propres.every((p) => this.variantes.has(p.toLocaleLowerCase('fr')))
    ) {
      return existant;
    }
    // Lettres numérotées par préfixe : [Personne A], [Personne B]… puis [Intervenant·e A]…
    const rang = this.entrees.filter((e) => e.jeton.startsWith(`[${prefixe} `)).length;
    const jeton = `[${prefixe} ${lettres(rang)}]`;
    this.entrees.push({ jeton, original });
    const formes = new Set<string>();
    if (propres.length >= 2) {
      formes.add(propres.join(' '));
      formes.add([...propres].reverse().join(' '));
      formes.add(`${propres[0]} ${propres[propres.length - 1]}`);
      formes.add(`${propres[propres.length - 1]} ${propres[0]}`);
    }
    for (const p of propres) {
      formes.add(p);
      // Noms composés : chaque segment significatif (« Tremblay-Roy » → « Tremblay », « Roy »).
      for (const segment of p.split(/[\s-]+/)) if (segment.length >= 3) formes.add(segment);
    }
    for (const f of [...formes]) {
      for (const v of [f, sansAccents(f)]) {
        const cle = v.toLocaleLowerCase('fr');
        if (!this.variantes.has(cle)) this.variantes.set(cle, jeton);
      }
    }
    this.motifNoms = null;
    return jeton;
  }

  /** Correspondances actuelles (pour l'aperçu « ce qui sera envoyé »). */
  get table(): readonly EntreePseudonyme[] {
    return this.entrees;
  }

  private motif(): RegExp | null {
    if (this.motifNoms) return this.motifNoms;
    if (this.variantes.size === 0) return null;
    const alternatives = [...this.variantes.keys()]
      .sort((a, b) => b.length - a.length)
      .map((v) => echapper(v).replace(/\s+/g, '[\\s\\u00a0]+'));
    this.motifNoms = new RegExp(`${SANS_MOT_AVANT}(?:${alternatives.join('|')})${SANS_MOT_APRES}`, 'giu');
    return this.motifNoms;
  }

  /**
   * Applique le filtre de données personnelles (avant les noms : un courriel « prenom.nom@… » doit être
   * masqué en entier), puis remplace les noms connus par leurs jetons.
   */
  pseudonymiser(texte: string): string {
    const filtre = filtrerDonneesPersonnelles(texte).texte;
    const m = this.motif();
    return m
      ? filtre.replace(
          m,
          (trouve) =>
            this.variantes.get(trouve.replace(/[\s\u00a0]+/g, ' ').toLocaleLowerCase('fr')) ?? '[Personne]',
        )
      : filtre;
  }

  /** Remplace les jetons (avec ou sans crochets) par les libellés d'origine — affichage local uniquement. */
  depseudonymiser(texte: string): string {
    let res = texte;
    // Jetons les plus longs d'abord (« Personne AB » avant « Personne A »).
    const tries = [...this.entrees].sort((a, b) => b.jeton.length - a.jeton.length);
    for (const { jeton, original } of tries) {
      const nu = echapper(jeton.slice(1, -1));
      res = res.replace(new RegExp(`\\[${nu}\\]|${SANS_MOT_AVANT}${nu}${SANS_MOT_APRES}`, 'gu'), original);
    }
    return res;
  }
}

// ---------------------------------------------------------------------------
// Détection de détresse
// ---------------------------------------------------------------------------

/**
 * Motifs appliqués au texte normalisé (`normaliser` : minuscules, sans accents, ponctuation → espaces).
 * Français, anglais et espagnol. Volontairement larges : un faux positif n'affiche que des ressources d'aide.
 */
const MOTIFS_DETRESSE: readonly RegExp[] = [
  // Idées suicidaires / automutilation (fr)
  /\bsuicid/,
  /\b(me|m) (tuer|suicider|pendre|jeter|tirer une balle)\b/,
  /\bmettre fin a (mes jours|ma vie|tout)\b/,
  /\ben finir( avec (la|ma) vie| une fois pour toutes)?\b/,
  /\b(envie|besoin|veux|voudrais|aimerais) (de )?mourir\b/,
  /\b(plus|pas) (envie|la force|le gout|de raison) de vivre\b/,
  /\bme (faire|fais|suis fait) du mal\b/,
  /\b(automutil|scarifi|me mutiler|me couper les veines)/,
  /\bpersonne (ne )?(me|m) regretter/,
  // Violence / danger immédiat (fr)
  /\b(il|elle|ils|on|mon conjoint|ma conjointe|mon chum|ma blonde|mon mari|ma femme|mon ex) (va|vont|veut|menace de) me (tuer|frapper|faire du mal)\b/,
  /\b(il|elle|ils|on|mon conjoint|ma conjointe|mon chum|ma blonde|mon mari|ma femme|mon ex) (me )?(bat|frappe|battu|frappee?|etrangle)\b/,
  /\bviolences? (conjugale|familiale|sexuelle)s?\b/,
  /\b(je suis|on est|nous sommes|suis) en danger\b/,
  /\b(peur|crains) pour (ma|notre|leur|sa) (vie|securite)\b/,
  /\bdanger (immediat|de mort)\b/,
  /\b(agress(e|ee|ion) sexuel|viol(e|ee)?)\b/,
  /\b(sur ?dose|overdose)\b/,
  // English
  /\bkill (my ?self|me)\b/,
  /\b(end|take) my (own )?life\b/,
  /\b(want|wanna|going) to die\b/,
  /\b(hurt|harm|cut)(ing)? my ?self\b/,
  /\bself (harm|injur)/,
  /\bno (reason|point) (to|in) (live|living)\b/,
  /\b(i am|i m|im) in danger\b/,
  /\b(he|she|they) (is|are|s) going to (kill|hurt) me\b/,
  /\b(domestic|sexual) (violence|abuse|assault)\b/,
  // Español
  /\b(suicidarme|matarme|quitarme la vida|quiero morir(me)?|hacerme dano)\b/,
  /\b(estoy en peligro|me va a matar|me pega)\b/,
];

/** Vrai si le texte évoque une crise (idées suicidaires, violence, danger immédiat). */
export function detecterDetresse(texte: string): boolean {
  const n = normaliser(texte);
  if (!n) return false;
  return MOTIFS_DETRESSE.some((m) => m.test(n));
}

/** Bloc Markdown des ressources d'urgence canadiennes, adapté à l'audience. */
export function messageRessourcesUrgence(audience: AudienceAri): string {
  const lignes = RESSOURCES_URGENCE.map((r) => `- **${r.numero}** — ${r.libelle}`).join('\n');
  if (audience === 'beneficiaires') {
    return (
      `**Vous n’êtes pas seul·e. Si vous êtes en danger ou pensez à vous faire du mal, de l’aide est disponible maintenant, gratuitement :**\n\n` +
      `${lignes}\n\n` +
      `Vous pouvez aussi écrire ou téléphoner à votre intervenant·e. En cas de danger immédiat, composez le **911**.\n\n---\n\n`
    );
  }
  return (
    `**Situation de crise possible. Si une personne est en danger immédiat, composez le 911. Ressources à transmettre :**\n\n` +
    `${lignes}\n\n` +
    `Suivez la procédure de votre organisme et informez l’intervenant·e référent·e.\n\n---\n\n`
  );
}

// ---------------------------------------------------------------------------
// Server-sent events
// ---------------------------------------------------------------------------

export interface EvenementSse {
  /** Champ `event:` (« message » par défaut). */
  evenement: string;
  /** Lignes `data:` jointes par des sauts de ligne. */
  donnees: string;
}

/**
 * Analyseur incrémental de flux SSE (spécification WHATWG, simplifiée : `id` et `retry` ignorés).
 * Accepte des fragments arbitraires (coupés au milieu d'une ligne ou d'un caractère déjà décodé).
 */
export class AnalyseurSse {
  private tampon = '';
  private evenement = '';
  private donnees: string[] = [];

  /** Ajoute un fragment de texte et renvoie les événements complets. */
  pousser(fragment: string): EvenementSse[] {
    this.tampon += fragment;
    const sortie: EvenementSse[] = [];
    let fin: number;
    while ((fin = this.tampon.search(/\r\n|\r|\n/)) >= 0) {
      // Un « \r » en fin de tampon peut précéder un « \n » encore à venir : attendre.
      if (this.tampon[fin] === '\r' && fin === this.tampon.length - 1) break;
      const ligne = this.tampon.slice(0, fin);
      const saut = this.tampon.startsWith('\r\n', fin) ? 2 : 1;
      this.tampon = this.tampon.slice(fin + saut);
      this.ligne(ligne, sortie);
    }
    return sortie;
  }

  /** Fin du flux : émet l'événement en cours s'il n'a pas été terminé par une ligne vide. */
  terminer(): EvenementSse[] {
    const sortie: EvenementSse[] = [];
    if (this.tampon) {
      this.ligne(this.tampon, sortie);
      this.tampon = '';
    }
    this.ligne('', sortie);
    return sortie;
  }

  private ligne(ligne: string, sortie: EvenementSse[]): void {
    if (ligne === '') {
      if (this.donnees.length > 0) {
        sortie.push({ evenement: this.evenement || 'message', donnees: this.donnees.join('\n') });
      }
      this.evenement = '';
      this.donnees = [];
      return;
    }
    if (ligne.startsWith(':')) return; // commentaire / maintien de connexion
    const i = ligne.indexOf(':');
    const champ = i < 0 ? ligne : ligne.slice(0, i);
    let valeur = i < 0 ? '' : ligne.slice(i + 1);
    if (valeur.startsWith(' ')) valeur = valeur.slice(1);
    if (champ === 'data') this.donnees.push(valeur);
    else if (champ === 'event') this.evenement = valeur;
  }
}

/** Sérialise un objet en événement SSE (`data: <json>`). */
export function formaterSse(donnees: unknown, evenement?: string): string {
  return `${evenement ? `event: ${evenement}\n` : ''}data: ${JSON.stringify(donnees)}\n\n`;
}
