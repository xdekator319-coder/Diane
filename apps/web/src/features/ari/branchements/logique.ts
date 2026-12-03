/**
 * Logique PURE des branchements d'Ari dans les modules (notes, plan, fiche de liaison, messagerie) : construction
 * des demandes et contextes (protégés : valeurs identifiantes connues masquées, noms remplacés par des jetons,
 * filtre de motifs), analyse tolérante des objectifs proposés, nettoyage du texte à insérer.
 *
 * Les textes renvoyés sont déjà protégés : `ActionAri` les repasse dans le même `Pseudonymiseur` (opération
 * idempotente) avant l'envoi. La table de correspondance reste sur l'appareil.
 */
import {
  DOMAINES,
  HORIZONS_OBJECTIF,
  LIBELLES_DOMAINE,
  LIBELLES_DOMAINE_EVALUATION,
  LIBELLES_HORIZON_OBJECTIF,
  LIBELLES_TYPE_RESPONSABLE_ETAPE,
  LIBELLES_URGENCE,
  messageRessourcesUrgence,
  Pseudonymiseur,
  TYPES_RESPONSABLE_ETAPE,
  type Domaine,
  type DomaineEvaluation,
  type Dossier,
  type Urgence,
} from '@diane/shared';

import type { SuggestionEtape, SuggestionObjectif } from '@/features/plan';

import type { ContexteActionAri } from '../ActionAri';

// ---------------------------------------------------------------------------
// Protection des données (valeurs connues + noms + motifs)
// ---------------------------------------------------------------------------

/** Personnes et coordonnées connues du dossier (uniquement ce que l'utilisateur peut déjà lire). */
export interface PersonnesDossier {
  identite: Pick<Dossier['identite'], 'prenom' | 'nom'> & {
    nomUsage?: string | null;
    dateNaissance?: string | null;
  };
  coordonnees?: {
    telephones?: readonly { numero: string }[];
    courriel?: string | null;
    adresse?: { ligne1: string; ligne2?: string | null; codePostal?: string | null } | null;
  } | null;
  foyer?: readonly { prenom: string; nom?: string | null; dateNaissance?: string | null }[];
  contacts?: readonly {
    nom: string;
    prenom?: string | null;
    telephone?: string | null;
    courriel?: string | null;
  }[];
  /** Membres du personnel (référent·e, rédacteur·rice) : jetons « [Intervenant·e A] ». */
  personnel?: readonly { prenom: string; nom: string }[];
}

type Masque =
  | '[téléphone retiré]'
  | '[courriel retiré]'
  | '[adresse retirée]'
  | '[code postal retiré]'
  | '[date de naissance retirée]';

const echapper = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Séparateurs tolérés entre les chiffres d'un numéro (classe courte : voir la note de `motifValeur`). */
const SEPARATEURS_NUMERO = '[\\s\\u00a0().\\-\\u2013\\u2011/]{0,3}';
/** Dates civiles (AAAA-MM-JJ, JJ-MM-AAAA…) : jamais traitées comme un numéro de téléphone. */
const DATE_CIVILE = /^(?:\d{4}[-/.]\d{2}[-/.]\d{2}|\d{2}[-/.]\d{2}[-/.]\d{4})$/;

/**
 * Motif tolérant pour une valeur connue (séparateurs libres entre les chiffres d'un numéro).
 *
 * Coût : l'ancien motif de numéro (`[^\\p{L}\\p{N}]{0,3}` entre chaque chiffre, préfixe « 1 » facultatif) se
 * compilait en plusieurs centaines de millisecondes dès que la valeur commençait par « 1 » — le cas de toute date de
 * naissance « 19xx-… », prise à tort pour un numéro. Les dates passent donc par le motif littéral, et le motif de
 * numéro n'utilise qu'une classe de séparateurs courte, sans préfixe ambigu.
 */
function motifValeur(valeur: string): RegExp | null {
  const v = valeur.trim();
  if (v.length < 4) return null;
  const chiffres = v.replace(/\D/g, '');
  if (!DATE_CIVILE.test(v) && chiffres.length >= 7 && chiffres.length >= v.replace(/[\s().+-]/g, '').length) {
    // Numéro : mêmes chiffres, séparateurs quelconques (« 514 555-0199 », « (514) 555 0199 »…).
    // L'indicatif « 1 » déjà présent dans la valeur est retiré : le préfixe facultatif du motif le couvre.
    const local = chiffres.length === 11 && chiffres.startsWith('1') ? chiffres.slice(1) : chiffres;
    return new RegExp(
      `(?<!\\d)(?:\\+?1${SEPARATEURS_NUMERO})?\\(?${[...local].join(SEPARATEURS_NUMERO)}(?!\\d)`,
      'g',
    );
  }
  return new RegExp(`(?<![\\p{L}\\p{N}])${echapper(v).replace(/\s+/g, '\\s+')}(?![\\p{L}\\p{N}])`, 'giu');
}

/** Variantes d'une date civile AAAA-MM-JJ (JJ/MM/AAAA, JJ-MM-AAAA). */
function variantesDate(d: string | null | undefined): string[] {
  const m = d?.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return d ? [d] : [];
  const [, a, mo, j] = m;
  return [d!, `${j}/${mo}/${a}`, `${j}-${mo}-${a}`, `${j}.${mo}.${a}`];
}

/** Valeurs identifiantes connues du dossier, avec leur masque. */
export function valeursIdentifiantes(d: PersonnesDossier): [string, Masque][] {
  const v: [string, Masque][] = [];
  const ajouter = (x: string | null | undefined, m: Masque) => {
    if (x && x.trim().length >= 4) v.push([x.trim(), m]);
  };
  for (const t of d.coordonnees?.telephones ?? []) ajouter(t.numero, '[téléphone retiré]');
  ajouter(d.coordonnees?.courriel, '[courriel retiré]');
  ajouter(d.coordonnees?.adresse?.ligne1, '[adresse retirée]');
  ajouter(d.coordonnees?.adresse?.ligne2, '[adresse retirée]');
  ajouter(d.coordonnees?.adresse?.codePostal, '[code postal retiré]');
  for (const x of variantesDate(d.identite.dateNaissance)) ajouter(x, '[date de naissance retirée]');
  for (const m of d.foyer ?? [])
    for (const x of variantesDate(m.dateNaissance)) ajouter(x, '[date de naissance retirée]');
  for (const c of d.contacts ?? []) {
    ajouter(c.telephone, '[téléphone retiré]');
    ajouter(c.courriel, '[courriel retiré]');
  }
  // Les plus longues d'abord (une adresse contient parfois un code postal).
  return v.sort((a, b) => b[0].length - a[0].length);
}

/** Remplace les valeurs connues par leur masque. */
export function masquerValeurs(texte: string, valeurs: readonly [string, Masque][]): string {
  let res = texte;
  for (const [valeur, masque] of valeurs) {
    const m = motifValeur(valeur);
    if (m) res = res.replace(m, masque);
  }
  return res;
}

export interface Protection {
  pseudonymiseur: Pseudonymiseur;
  /** Masque les valeurs connues, puis applique le filtre de motifs et les jetons de noms. */
  proteger: (texte: string) => string;
}

/** Prépare la protection d'un dossier : la personne accompagnée est toujours « [Personne A] ». */
export function preparerProtection(d: PersonnesDossier): Protection {
  const p = new Pseudonymiseur();
  const id = d.identite;
  p.ajouterPersonne([id.prenom, id.nom, id.nomUsage], `${id.prenom} ${id.nom}`.trim());
  for (const m of d.foyer ?? [])
    p.ajouterPersonne([m.prenom, m.nom], [m.prenom, m.nom].filter(Boolean).join(' '));
  for (const c of d.contacts ?? [])
    p.ajouterPersonne([c.prenom, c.nom], [c.prenom, c.nom].filter(Boolean).join(' '));
  for (const s of d.personnel ?? [])
    p.ajouterPersonne([s.prenom, s.nom], `${s.prenom} ${s.nom}`.trim(), 'Intervenant·e');
  const valeurs = valeursIdentifiantes(d);
  return { pseudonymiseur: p, proteger: (t) => p.pseudonymiser(masquerValeurs(t, valeurs)) };
}

/** Résultat prêt pour `ActionAri.construireContexte` (textes déjà protégés). */
function resultat(pr: Protection, demande: string, contexte?: string): ContexteActionAri {
  return {
    demande: pr.proteger(demande),
    ...(contexte ? { contexte: pr.proteger(contexte) } : {}),
    pseudonymiseur: pr.pseudonymiseur,
  };
}

const RAPPEL_JETONS =
  'Conserve à l’identique les jetons et mentions entre crochets ([Personne A], [Intervenant·e A], [téléphone retiré]…) ; n’ajoute aucun renseignement personnel.';

// ---------------------------------------------------------------------------
// Note de suivi
// ---------------------------------------------------------------------------

/** Note (d'équipe uniquement : l'appelant refuse les notes confidentielles) à structurer. */
export function contexteNote(contenu: string, pr: Protection): ContexteActionAri {
  return resultat(
    pr,
    `Structure et reformule la note de suivi fournie dans les données, pour le dossier de [Personne A] : style professionnel, factuel et non stigmatisant ; distingue les faits des interprétations ; n’invente rien et ne retire aucune information utile. ${RAPPEL_JETONS} Réponds uniquement par la note, en texte simple (titres de rubrique suivis de deux-points, listes à tirets), sans préambule.`,
    `# Note de suivi (brouillon de l’intervenant·e)\n${contenu.trim()}`,
  );
}

// ---------------------------------------------------------------------------
// Plan d'action
// ---------------------------------------------------------------------------

export interface DonneesPlan {
  /** Domaines d'intervention du dossier. */
  domaines: readonly Domaine[];
  /** Niveaux par domaine de la dernière évaluation (`dossier.urgences`, posés à l'enregistrement de l'évaluation). */
  urgences: Partial<Record<DomaineEvaluation, Urgence>>;
  /** Titres des objectifs existants (rien d'autre). */
  titresObjectifs: readonly string[];
}

const court = (t: string, max: number): string => {
  const s = t.replace(/\s+/g, ' ').trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
};

export function contextePlan(d: DonneesPlan, pr: Protection): ContexteActionAri {
  const l: string[] = ['# Dossier (pseudonymisé)'];
  if (d.domaines.length)
    l.push(
      `- Domaines d’intervention : ${d.domaines.map((x) => `${LIBELLES_DOMAINE[x]} (${x})`).join(', ')}`,
    );
  const niveaux = Object.entries(d.urgences) as [DomaineEvaluation, Urgence][];
  l.push('', '## Dernière évaluation : niveau de besoin par domaine');
  if (niveaux.length)
    for (const [k, v] of niveaux) l.push(`- ${LIBELLES_DOMAINE_EVALUATION[k]} : ${LIBELLES_URGENCE[v]}`);
  else l.push('- Aucune évaluation enregistrée.');
  l.push('', '## Objectifs déjà au plan (titres)');
  if (d.titresObjectifs.length) for (const t of d.titresObjectifs.slice(0, 30)) l.push(`- ${court(t, 200)}`);
  else l.push('- Aucun.');

  const demande = [
    'Propose de 1 à 4 NOUVEAUX objectifs SMART pour le plan d’accompagnement de [Personne A] (sans reprendre les objectifs déjà au plan), à co-construire avec elle, chacun avec 2 à 4 étapes concrètes.',
    'Réponds UNIQUEMENT dans le format suivant, un bloc par objectif, séparés par une ligne vide, sans autre texte :',
    '',
    'Objectif : <titre court>',
    `Domaine : <un code parmi ${DOMAINES.join(', ')}>`,
    `Horizon : <${HORIZONS_OBJECTIF.join(', ')}>`,
    'Description : <une ou deux phrases>',
    'Étapes :',
    `- <étape> | responsable : <${TYPES_RESPONSABLE_ETAPE.join(', ')}>`,
    '',
    RAPPEL_JETONS,
  ].join('\n');
  return resultat(pr, demande, l.join('\n'));
}

/** Clé de comparaison : minuscules, sans accents ni ponctuation. */
const cle = (s: string): string =>
  s
    .normalize('NFD')
    .replace(/\p{Mn}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, ' ')
    .trim();

function normaliserDomaine(v: unknown): Domaine | undefined {
  if (typeof v !== 'string') return undefined;
  const k = cle(v);
  if (!k) return undefined;
  const code = DOMAINES.find((d) => k === d || k.replace(/ /g, '_') === d || k.split(' ').includes(d));
  if (code) return code;
  return DOMAINES.find((d) => {
    const l = cle(LIBELLES_DOMAINE[d]);
    return l === k || l.startsWith(k) || k.startsWith(l);
  });
}

function normaliserHorizon(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined;
  const k = cle(v);
  return HORIZONS_OBJECTIF.find((h) => k === h || k.startsWith(h) || cle(LIBELLES_HORIZON_OBJECTIF[h]) === k);
}

function normaliserResponsable(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined;
  const k = cle(v);
  if (!k) return undefined;
  if (/\b(personne|beneficiaire|usager)/.test(k)) return 'beneficiaire';
  if (/\bbenevole/.test(k)) return 'benevole';
  if (/\bpartenaire/.test(k)) return 'partenaire';
  if (/\bintervenant/.test(k)) return 'intervenant';
  return TYPES_RESPONSABLE_ETAPE.find((t) => cle(LIBELLES_TYPE_RESPONSABLE_ETAPE[t]) === k);
}

/** Texte nettoyé (Markdown d'emphase retiré, espaces normalisés). */
const propre = (s: unknown): string =>
  typeof s === 'string'
    ? s
        .replace(/\*\*|__|`/g, '')
        .replace(/\s+/g, ' ')
        .trim()
    : '';

const MAX_OBJECTIFS = 8;
const MAX_ETAPES = 8;

function etapeDepuisTexte(ligne: string): SuggestionEtape | null {
  const morceaux = ligne.split(/\s*[|;]\s*/);
  let titre = propre(morceaux.shift());
  let responsableType: string | undefined;
  let echeance: string | undefined;
  // « (responsable : x) » en fin de titre.
  const entreParentheses = titre.match(/\(([^)]*)\)\s*$/);
  if (entreParentheses) {
    morceaux.push(...entreParentheses[1]!.split(/\s*[,;]\s*/));
    titre = titre.slice(0, entreParentheses.index).trim();
  }
  for (const m of morceaux) {
    const [k, ...reste] = m.split(/\s*:\s*/);
    const val = reste.join(':');
    const ck = cle(k ?? '');
    if (ck.startsWith('responsable')) responsableType = normaliserResponsable(val) ?? responsableType;
    else if (ck.startsWith('echeance')) echeance = val.match(/\d{4}-\d{2}-\d{2}/)?.[0];
  }
  titre = titre.replace(/[.:]+$/, '').trim();
  return titre
    ? { titre, ...(responsableType ? { responsableType } : {}), ...(echeance ? { echeance } : {}) }
    : null;
}

function depuisJson(brut: unknown): SuggestionObjectif[] {
  const liste = Array.isArray(brut)
    ? brut
    : brut && typeof brut === 'object' && Array.isArray((brut as { objectifs?: unknown }).objectifs)
      ? (brut as { objectifs: unknown[] }).objectifs
      : brut && typeof brut === 'object'
        ? [brut]
        : [];
  const res: SuggestionObjectif[] = [];
  for (const o of liste) {
    if (!o || typeof o !== 'object') continue;
    const r = o as Record<string, unknown>;
    const titre = propre(r.titre ?? r.objectif ?? r.title);
    if (!titre) continue;
    const etapesBrutes = (r.etapes ?? r['étapes'] ?? r.steps) as unknown;
    const etapes: SuggestionEtape[] = [];
    if (Array.isArray(etapesBrutes)) {
      for (const e of etapesBrutes) {
        if (typeof e === 'string') {
          const x = etapeDepuisTexte(e);
          if (x) etapes.push(x);
        } else if (e && typeof e === 'object') {
          const er = e as Record<string, unknown>;
          const t = propre(er.titre ?? er.etape ?? er.title);
          if (!t) continue;
          const resp = normaliserResponsable(er.responsable ?? er.responsableType);
          const ech =
            typeof er.echeance === 'string' ? er.echeance.match(/\d{4}-\d{2}-\d{2}/)?.[0] : undefined;
          etapes.push({
            titre: t,
            ...(resp ? { responsableType: resp } : {}),
            ...(ech ? { echeance: ech } : {}),
          });
        }
      }
    }
    const description = propre(r.description);
    const domaine = normaliserDomaine(r.domaine);
    const horizon = normaliserHorizon(r.horizon);
    res.push({
      titre,
      ...(description ? { description } : {}),
      ...(domaine ? { domaine } : {}),
      ...(horizon ? { horizon } : {}),
      ...(etapes.length ? { etapes: etapes.slice(0, MAX_ETAPES) } : {}),
    });
  }
  return res;
}

function essayerJson(texte: string): SuggestionObjectif[] {
  const candidats: string[] = [];
  for (const m of texte.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)) if (m[1]) candidats.push(m[1]);
  const debut = texte.search(/[[{]/);
  const fin = Math.max(texte.lastIndexOf(']'), texte.lastIndexOf('}'));
  if (debut >= 0 && fin > debut) candidats.push(texte.slice(debut, fin + 1));
  for (const c of candidats) {
    try {
      const r = depuisJson(JSON.parse(c));
      if (r.length) return r;
    } catch {
      /* format suivant */
    }
  }
  return [];
}

/**
 * Analyse tolérante de la réponse d'Ari en objectifs : JSON (balisé ou non) ou blocs « Objectif : … / Domaine : … /
 * Horizon : … / Description : … / Étapes : - … » (Markdown, numérotation et variantes d'accents acceptés).
 * Texte non fiable : les valeurs sont ensuite nettoyées et validées par `objectifDepuisSuggestion`. Liste vide si
 * rien n'est reconnu.
 */
export function analyserSuggestionsObjectifs(texte: string): SuggestionObjectif[] {
  const json = essayerJson(texte);
  if (json.length) return json.slice(0, MAX_OBJECTIFS);

  const res: SuggestionObjectif[] = [];
  let courant: SuggestionObjectif | null = null;
  let dansEtapes = false;
  const fermer = () => {
    if (courant?.titre) res.push(courant);
    courant = null;
    dansEtapes = false;
  };
  for (const brute of texte.split(/\r?\n/)) {
    // Retire titres Markdown, emphase, puces et numérotation de tête.
    const sansMd = brute.replace(/^\s*#{1,6}\s*/, '').replace(/\*\*|__/g, '');
    const puce = /^\s*(?:[-*•–]|\d{1,2}[.)])\s+/.test(sansMd);
    const ligne = sansMd.replace(/^\s*(?:[-*•–]|\d{1,2}[.)])\s+/, '').trim();
    if (!ligne) continue;
    const champ = ligne.match(/^([\p{L} ]{3,20}?)\s*(?:\d{1,2}\s*)?[:：]\s*(.*)$/u);
    const nom = champ ? cle(champ[1]!) : '';
    const valeur = champ ? propre(champ[2]) : '';
    if (champ && /^objectif( smart)?$/.test(nom)) {
      fermer();
      courant = { titre: valeur.replace(/[.]+$/, '') };
    } else if (courant && champ && nom === 'domaine') {
      const d = normaliserDomaine(valeur);
      if (d) courant.domaine = d;
    } else if (courant && champ && nom === 'horizon') {
      const h = normaliserHorizon(valeur);
      if (h) courant.horizon = h;
    } else if (courant && champ && nom === 'description') {
      if (valeur) courant.description = valeur;
      dansEtapes = false;
    } else if (courant && champ && /^etapes?$/.test(nom)) {
      dansEtapes = true;
      if (valeur) {
        const e = etapeDepuisTexte(valeur);
        if (e) courant.etapes = [...(courant.etapes ?? []), e];
      }
    } else if (courant && dansEtapes && puce) {
      const e = etapeDepuisTexte(ligne);
      if (e && (courant.etapes?.length ?? 0) < MAX_ETAPES) courant.etapes = [...(courant.etapes ?? []), e];
    }
  }
  fermer();
  return res.filter((o) => o.titre).slice(0, MAX_OBJECTIFS);
}

// ---------------------------------------------------------------------------
// Fiche de liaison
// ---------------------------------------------------------------------------

export interface DonneesFiche {
  partenaireNom: string;
  domaine: Domaine;
  motif: string;
  /** Texte actuel de la fiche (peut être vide). */
  texte: string;
}

export function contexteFicheLiaison(d: DonneesFiche, pr: Protection): ContexteActionAri {
  const contexte = [
    '# Orientation',
    `- Partenaire : ${court(d.partenaireNom, 200)}`,
    `- Domaine : ${LIBELLES_DOMAINE[d.domaine]}`,
    `- Motif : ${court(d.motif, 1500)}`,
    '',
    '## Texte actuel de la fiche (peut être vide ou incomplet)',
    d.texte.trim() || '(vide)',
  ].join('\n');
  return resultat(
    pr,
    `Rédige un brouillon de fiche de liaison pour orienter [Personne A] vers ce partenaire, à partir des données fournies : reprends la structure par rubriques du texte actuel s’il existe (organisme qui oriente, partenaire, personne orientée, motif, besoins, consentement), clarifie le motif et les besoins, ne transmets que le strict nécessaire et laisse « [à compléter] » là où une information manque. ${RAPPEL_JETONS} Réponds uniquement par le texte de la fiche, en texte simple, sans préambule.`,
    contexte,
  );
}

// ---------------------------------------------------------------------------
// Messages
// ---------------------------------------------------------------------------

/** Reformulation d'un message de l'équipe à la personne accompagnée (texte de l'utilisateur seulement). */
export function contexteMessagePersonnel(texte: string, pr: Protection): ContexteActionAri {
  return resultat(
    pr,
    `Reformule ce message qu’un·e intervenant·e va envoyer à [Personne A] (personne accompagnée), via son espace en ligne : ton clair, simple et bienveillant, niveau de langue accessible (phrases courtes, sans jargon ni sigle), vouvoiement ; garde le sens, les informations et les demandes, n’ajoute aucune promesse. ${RAPPEL_JETONS} Réponds uniquement par le message reformulé, sans préambule ni signature ajoutée.\n\nMessage :\n${texte.trim()}`,
  );
}

/** Aide à la formulation d'un message de la personne accompagnée à son équipe (portail). */
export function contexteMessagePortail(texte: string, pr: Protection): ContexteActionAri {
  return resultat(
    pr,
    `Aide-moi à formuler ce message pour mon intervenant·e : garde mon idée et mes mots autant que possible, rends-le clair, simple et poli. Réponds uniquement par le message proposé, sans explication.\n\nMon brouillon :\n${texte.trim()}`,
  );
}

/** Protection minimale côté portail : le nom de la personne connectée. */
export function protectionPersonne(
  prenom: string | null | undefined,
  nom: string | null | undefined,
): Protection {
  return preparerProtection({ identite: { prenom: prenom ?? '', nom: nom ?? '' } });
}

// ---------------------------------------------------------------------------
// Texte inséré
// ---------------------------------------------------------------------------

/**
 * Prépare la réponse d'Ari pour l'insérer dans un champ : retire le bloc de ressources d'urgence ajouté par le
 * serveur (affiché à part), les clôtures de code et guillemets englobants.
 */
export function nettoyerTexteInsere(texte: string): string {
  let t = texte;
  for (const a of ['beneficiaires', 'intervenants'] as const) {
    const prefixe = messageRessourcesUrgence(a);
    if (t.startsWith(prefixe)) t = t.slice(prefixe.length);
  }
  t = t.trim();
  const cloture = t.match(/^```[\w-]*\n([\s\S]*?)\n?```$/);
  if (cloture) t = cloture[1]!.trim();
  const guillemets = t.match(/^(?:«\s*([\s\S]*?)\s*»|"([\s\S]*?)"|“([\s\S]*?)”)$/);
  if (guillemets) t = (guillemets[1] ?? guillemets[2] ?? guillemets[3] ?? t).trim();
  return t;
}
