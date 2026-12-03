/**
 * Logique PURE des orientations (§4.4) : transitions de statut, vérification du consentement au partage
 * avec les partenaires, génération du texte de la fiche de liaison (minimisation des données).
 */
import {
  dateCivile,
  dateCivileSchema,
  DOMAINES,
  enMillisecondes,
  LIBELLES_DOMAINE,
  LIBELLES_DOMAINE_EVALUATION,
  type AvecId,
  type ConsentementResume,
  type Domaine,
  type DomaineEvaluation,
  type Dossier,
  type Evaluation,
  type Horodatage,
  type Orientation,
  type StatutOrientation,
} from '@diane/shared';
import { z } from 'zod';

export type OrientationAvecId = AvecId<Orientation>;

// ---------------------------------------------------------------------------
// Statuts
// ---------------------------------------------------------------------------

/** Transitions permises (Acceptée et Refusée sont finales). */
export const TRANSITIONS_ORIENTATION: Record<StatutOrientation, readonly StatutOrientation[]> = {
  envoyee: ['contact_effectue', 'acceptee', 'liste_attente', 'refusee'],
  contact_effectue: ['acceptee', 'liste_attente', 'refusee'],
  liste_attente: ['contact_effectue', 'acceptee', 'refusee'],
  acceptee: [],
  refusee: [],
};

export function estStatutFinal(statut: StatutOrientation): boolean {
  return TRANSITIONS_ORIENTATION[statut].length === 0;
}

export function statutsSuivants(statut: StatutOrientation): readonly StatutOrientation[] {
  return TRANSITIONS_ORIENTATION[statut];
}

export function peutPasserA(de: StatutOrientation, vers: StatutOrientation): boolean {
  return TRANSITIONS_ORIENTATION[de].includes(vers);
}

/** Entrée d'historique (date client : `serverTimestamp()` est interdit dans un tableau). */
export interface EntreeHistoriqueStatut<H> {
  statut: StatutOrientation;
  date: H;
  par: string;
}

/**
 * Historique après un changement de statut, ou `null` si la transition est interdite.
 * L'historique est borné à 100 entrées par les règles : on conserve la première et les plus récentes.
 */
export function historiqueApres<H>(
  historique: readonly EntreeHistoriqueStatut<H>[],
  de: StatutOrientation,
  vers: StatutOrientation,
  entree: { date: H; par: string },
): EntreeHistoriqueStatut<H>[] | null {
  if (!peutPasserA(de, vers)) return null;
  const suite = [...historique, { statut: vers, ...entree }];
  return suite.length <= 100 ? suite : [suite[0]!, ...suite.slice(-99)];
}

/** Historique trié du plus récent au plus ancien. */
export function historiqueChronologique<H extends Horodatage>(
  historique: readonly EntreeHistoriqueStatut<H>[],
): EntreeHistoriqueStatut<H>[] {
  return [...historique].sort((a, b) => enMillisecondes(b.date) - enMillisecondes(a.date));
}

/** Orientations en cours (non finales) puis terminées, les plus récentes d'abord. */
export function classerOrientations<T extends Pick<Orientation, 'statut' | 'dateEnvoi'>>(
  liste: readonly T[],
): { enCours: T[]; terminees: T[] } {
  const tri = (a: T, b: T) => enMillisecondes(b.dateEnvoi) - enMillisecondes(a.dateEnvoi);
  return {
    enCours: liste.filter((o) => !estStatutFinal(o.statut)).sort(tri),
    terminees: liste.filter((o) => estStatutFinal(o.statut)).sort(tri),
  };
}

// ---------------------------------------------------------------------------
// Consentement
// ---------------------------------------------------------------------------

export interface EtatConsentementPartage {
  /** Le partage avec un partenaire externe est couvert par un consentement valide. */
  autorise: boolean;
  /** Raisons du blocage (vides si autorisé). */
  motifs: string[];
}

/**
 * Vérifie que le consentement du dossier permet de transmettre une fiche de liaison à un partenaire :
 * statut `valide`, non expiré à la date du jour, et `partagePartenaires === true`.
 */
export function etatConsentementPartage(
  consentement: ConsentementResume | null | undefined,
  aujourdhui: string,
): EtatConsentementPartage {
  const motifs: string[] = [];
  if (!consentement || consentement.statut === 'absent') {
    motifs.push('Aucun consentement n’a été recueilli pour ce dossier.');
  } else if (consentement.statut === 'retire') {
    motifs.push('La personne a retiré son consentement.');
  } else if (
    consentement.statut === 'expire' ||
    (consentement.expireLe && consentement.expireLe < aujourdhui)
  ) {
    motifs.push('Le consentement est expiré : il doit être renouvelé.');
  }
  if (consentement && consentement.partagePartenaires !== true) {
    motifs.push(
      'La personne n’a pas autorisé le partage de ses renseignements avec des organismes partenaires.',
    );
  }
  return { autorise: motifs.length === 0, motifs };
}

// ---------------------------------------------------------------------------
// Fiche de liaison
// ---------------------------------------------------------------------------

/** Renseignements de la personne pouvant figurer sur la fiche (chacun sur option). */
export interface PersonneFiche {
  prenom: string;
  nom: string;
  dateNaissance?: string;
  telephone?: string;
  courriel?: string;
  adresse?: string;
  langues: string[];
  interpretariat: boolean;
  langueInterpretariat?: string;
}

/** Inclusions facultatives (minimisation : seul le strict nécessaire est coché par défaut). */
export interface OptionsFicheLiaison {
  dateNaissance: boolean;
  telephone: boolean;
  courriel: boolean;
  adresse: boolean;
  langues: boolean;
}

export const OPTIONS_FICHE_DEFAUT: OptionsFicheLiaison = {
  dateNaissance: false,
  telephone: true,
  courriel: false,
  adresse: false,
  langues: true,
};

export const LIBELLES_OPTIONS_FICHE: Record<keyof OptionsFicheLiaison, string> = {
  dateNaissance: 'Date de naissance',
  telephone: 'Téléphone principal',
  courriel: 'Courriel',
  adresse: 'Adresse postale',
  langues: 'Langues parlées et besoin d’interprétariat',
};

export interface DonneesFicheLiaison {
  /** Date du jour affichée (ex. « 3 décembre 2026 »). */
  date: string;
  organisme: { nom: string; telephone?: string; courriel?: string; adresse?: string };
  /** Intervenant·e référent·e du dossier. */
  referent: string | null;
  /** Personne qui rédige et à joindre pour cette orientation. */
  redacteur: { nom: string; telephone?: string; courriel?: string };
  partenaire: { nom: string; adresse?: string };
  domaine: Domaine;
  motif: string;
  besoins: string;
  personne: PersonneFiche;
}

/** Extrait du dossier les seuls renseignements utiles à une fiche de liaison. */
export function personneDepuisDossier(d: Pick<Dossier, 'identite' | 'coordonnees'>): PersonneFiche {
  const tel = d.coordonnees.telephones.find((t) => t.principal) ?? d.coordonnees.telephones[0];
  const a = d.coordonnees.adresse;
  return {
    prenom: d.identite.prenom,
    nom: d.identite.nomUsage || d.identite.nom,
    dateNaissance: d.identite.dateNaissance,
    telephone: tel?.numero,
    courriel: d.coordonnees.courriel,
    adresse: a
      ? [a.ligne1, a.ligne2, `${a.ville} (${a.province}) ${a.codePostal}`].filter(Boolean).join(', ')
      : undefined,
    langues: d.identite.langues,
    interpretariat: d.identite.interpretariat,
    langueInterpretariat: d.identite.langueInterpretariat,
  };
}

const ORDRE_URGENCE = { faible: 0, modere: 1, eleve: 2, critique: 3 } as const;

/**
 * Besoins de la dernière évaluation (domaines de niveau modéré ou plus), sous forme de liste à puces.
 * Les commentaires et la synthèse de l'évaluation ne sont jamais repris.
 */
export function besoinsDepuisEvaluation(e: Pick<Evaluation, 'domaines'> | null | undefined): string {
  if (!e) return '';
  const lignes: string[] = [];
  for (const [domaine, val] of Object.entries(e.domaines) as [
    DomaineEvaluation,
    Evaluation['domaines'][DomaineEvaluation],
  ][]) {
    if (!val || ORDRE_URGENCE[val.niveau] < ORDRE_URGENCE.modere || val.besoins.length === 0) continue;
    lignes.push(`- ${LIBELLES_DOMAINE_EVALUATION[domaine]} : ${val.besoins.join(' ; ')}`);
  }
  return lignes.join('\n');
}

function ligne(libelle: string, valeur: string | undefined | null): string | null {
  const v = valeur?.trim();
  return v ? `${libelle} : ${v}` : null;
}

/**
 * Texte de la fiche de liaison (éditable avant export). Seuls les renseignements cochés dans
 * `options` sont repris ; nom et prénom sont toujours présents (identification de la personne orientée).
 */
export function genererTexteFicheLiaison(d: DonneesFicheLiaison, options: OptionsFicheLiaison): string {
  const p = d.personne;
  const langues =
    options.langues && (p.langues.length > 0 || p.interpretariat)
      ? [
          p.langues.length > 0 ? `Langues parlées : ${p.langues.join(', ')}` : null,
          p.interpretariat
            ? `Besoin d’interprétariat : oui${p.langueInterpretariat ? ` (${p.langueInterpretariat})` : ''}`
            : null,
        ]
      : [];
  const blocs: (string | null)[][] = [
    ['FICHE DE LIAISON — ORIENTATION', `Date : ${d.date}`],
    [
      'ORGANISME QUI ORIENTE',
      d.organisme.nom,
      ligne('Adresse', d.organisme.adresse),
      ligne('Téléphone', d.organisme.telephone),
      ligne('Courriel', d.organisme.courriel),
      ligne('Intervenant·e référent·e', d.referent),
      ligne('Personne à joindre', d.redacteur.nom),
      ligne('Téléphone', d.redacteur.telephone),
      ligne('Courriel', d.redacteur.courriel),
    ],
    ['ORGANISME PARTENAIRE', d.partenaire.nom, ligne('Adresse', d.partenaire.adresse)],
    [
      'PERSONNE ORIENTÉE',
      `Nom : ${p.prenom} ${p.nom}`.trim(),
      options.dateNaissance ? ligne('Date de naissance', p.dateNaissance) : null,
      options.telephone ? ligne('Téléphone', p.telephone) : null,
      options.courriel ? ligne('Courriel', p.courriel) : null,
      options.adresse ? ligne('Adresse', p.adresse) : null,
      ...langues,
    ],
    ['MOTIF DE L’ORIENTATION', `Domaine : ${LIBELLES_DOMAINE[d.domaine]}`, d.motif.trim()],
    d.besoins.trim() ? ['BESOINS IDENTIFIÉS', d.besoins.trim()] : [],
    [
      'CONSENTEMENT',
      'La personne a consenti à la transmission de ces renseignements à votre organisme, aux seules fins de cette orientation. Merci de ne pas les communiquer à des tiers.',
    ],
    ['Merci de nous informer des suites données à cette orientation.'],
  ];
  return blocs
    .map((b) => b.filter((x): x is string => !!x).join('\n'))
    .filter(Boolean)
    .join('\n\n');
}

/** Remplace les caractères absents des polices standard PDF (WinAnsi) par des équivalents sûrs. */
export function texteCompatiblePdf(texte: string): string {
  return texte
    .replace(/[‘’ʼ]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/…/g, '...')
    .replace(/[   ]/g, ' ')
    .replace(/•/g, '-');
}

/** Nom de fichier du PDF (sans nom de la personne : numéro de dossier seulement). */
export function nomFichierFicheLiaison(numeroDossier: string, maintenant: Date): string {
  return `fiche-liaison-${numeroDossier}-${dateCivile(maintenant)}.pdf`;
}

// ---------------------------------------------------------------------------
// Formulaire de création
// ---------------------------------------------------------------------------

export const formulaireOrientationSchema = z.object({
  partenaireId: z.string().min(1, 'Choisissez un partenaire de l’annuaire.'),
  partenaireNom: z.string().max(200),
  domaine: z.enum(DOMAINES),
  motif: z.string().trim().min(1, 'Le motif est obligatoire.').max(5000),
  dateEnvoi: dateCivileSchema,
});
export type FormulaireOrientation = z.infer<typeof formulaireOrientationSchema>;

/** Domaine proposé : premier domaine commun au partenaire et au dossier, sinon celui du partenaire, puis du dossier. */
export function domaineSuggere(
  domainesPartenaire: readonly Domaine[],
  domainesDossier: readonly Domaine[],
): Domaine {
  return (
    domainesPartenaire.find((d) => domainesDossier.includes(d)) ??
    domainesPartenaire[0] ??
    domainesDossier[0] ??
    'social'
  );
}
