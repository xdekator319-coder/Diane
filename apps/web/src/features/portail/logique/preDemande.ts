/**
 * Logique pure de l'assistant de pré-demande (cahier des charges §3.6) : étapes, brouillon,
 * validation par étape (schémas de `@diane/shared`) et construction du corps de
 * `POST /api/portail/pre-demande` (`requetePreDemandeSchema`).
 */
import {
  analyserDateCivile,
  coordonneesSchema,
  dateCivile,
  DOMAINES,
  DOMAINES_EVALUATION,
  identiteSchema,
  membreFoyerSaisieSchema,
  requetePreDemandeSchema,
  type CategorieDocument,
  type Domaine,
  type DomaineEvaluation,
  type Genre,
  type LienFoyer,
  type PreferenceContact,
  type RequetePreDemande,
  type SituationMatrimoniale,
  type TypeTelephone,
  type Urgence,
} from '@diane/shared';
import type { z } from 'zod';

// ---------------------------------------------------------------------------
// Étapes
// ---------------------------------------------------------------------------

export const ETAPES_PRE_DEMANDE = [
  { id: 'identite', titre: 'Vous', description: 'Quelques informations sur vous.' },
  { id: 'coordonnees', titre: 'Vous joindre', description: 'Comment pouvons-nous vous contacter ?' },
  { id: 'foyer', titre: 'Votre foyer', description: 'Les personnes qui vivent avec vous.' },
  { id: 'besoins', titre: 'Vos besoins', description: 'Ce pour quoi vous aimeriez de l’aide.' },
  {
    id: 'pieces',
    titre: 'Vos documents',
    description: 'Facultatif : vous pourrez aussi les envoyer plus tard.',
  },
  { id: 'consentement', titre: 'Votre accord', description: 'Comment nous protégeons vos informations.' },
  { id: 'recapitulatif', titre: 'Vérifier et envoyer', description: 'Relisez vos réponses avant d’envoyer.' },
] as const;

export type IdEtape = (typeof ETAPES_PRE_DEMANDE)[number]['id'];
export type EtapePreDemande = (typeof ETAPES_PRE_DEMANDE)[number];

/** Étapes proposées : l'étape « documents » n'existe que si le dépôt de pièces est ouvert. */
export function etapesActives(depotPiecesActif: boolean): EtapePreDemande[] {
  return ETAPES_PRE_DEMANDE.filter((e) => e.id !== 'pieces' || depotPiecesActif);
}

/** Pourcentage de progression (étape courante comprise), de 0 à 100. */
export function progression(indexEtape: number, nombreEtapes: number): number {
  if (nombreEtapes <= 0) return 0;
  const i = Math.min(Math.max(indexEtape, 0), nombreEtapes - 1);
  return Math.round(((i + 1) / nombreEtapes) * 100);
}

// ---------------------------------------------------------------------------
// Besoins : domaines ouverts et zones d'expression
// ---------------------------------------------------------------------------

/** Domaines proposés en ligne (`autoInscription.domaines` ; liste vide = tous). */
export function domainesProposes(domainesOuverts: readonly Domaine[]): Domaine[] {
  return domainesOuverts.length === 0 ? [...DOMAINES] : DOMAINES.filter((d) => domainesOuverts.includes(d));
}

/** Zones de besoins (domaines d'évaluation) associées à chaque domaine d'accompagnement. */
export const ZONES_PAR_DOMAINE: Record<Domaine, readonly DomaineEvaluation[]> = {
  social: DOMAINES_EVALUATION,
  logement: ['logement'],
  insertion: ['emploi_formation'],
  aide_materielle: ['alimentation', 'finances_droits'],
  psychosocial: ['sante_psychosocial'],
};

/** Zones de besoins à proposer pour les domaines choisis (ordre canonique, sans doublon). */
export function zonesPourDomaines(domaines: readonly Domaine[]): DomaineEvaluation[] {
  const zones = new Set<DomaineEvaluation>();
  for (const d of domaines) for (const z of ZONES_PAR_DOMAINE[d]) zones.add(z);
  return DOMAINES_EVALUATION.filter((z) => zones.has(z));
}

/** Explications simples des domaines d'accompagnement. */
export const DESCRIPTIONS_DOMAINE: Record<Domaine, { titre: string; description: string }> = {
  social: {
    titre: 'Aide générale',
    description: 'Je ne sais pas par où commencer ou j’ai plusieurs difficultés.',
  },
  logement: { titre: 'Logement', description: 'Trouver ou garder un logement, un hébergement.' },
  insertion: { titre: 'Emploi et formation', description: 'Trouver un travail, suivre une formation.' },
  aide_materielle: {
    titre: 'Nourriture et argent',
    description: 'Aide alimentaire, factures, aide financière, papiers.',
  },
  psychosocial: {
    titre: 'Moral et famille',
    description: 'Parler à quelqu’un, difficultés familiales, santé.',
  },
};

/** Titres simples des zones de besoins. */
export const TITRES_ZONE: Record<DomaineEvaluation, string> = {
  logement: 'Logement',
  alimentation: 'Nourriture',
  finances_droits: 'Argent et papiers',
  emploi_formation: 'Travail et formation',
  sante_psychosocial: 'Santé et moral',
};

/** Besoins fréquents proposés en cases à cocher (phrases à la première personne). */
export const BESOINS_SUGGERES: Record<DomaineEvaluation, readonly string[]> = {
  logement: [
    'Je n’ai pas de logement',
    'Je risque de perdre mon logement',
    'Je cherche un hébergement pour ce soir ou ces jours-ci',
    'Mon logement est trop cher ou en mauvais état',
  ],
  alimentation: [
    'Je manque de nourriture',
    'J’ai besoin d’une aide alimentaire',
    'Je n’ai pas de quoi cuisiner',
  ],
  finances_droits: [
    'Je n’ai pas de revenu',
    'J’ai des dettes ou des factures en retard',
    'J’ai besoin d’aide pour une demande d’aide financière',
    'J’ai besoin d’aide pour des papiers ou des démarches',
  ],
  emploi_formation: [
    'Je cherche un emploi',
    'Je voudrais suivre une formation',
    'J’ai besoin d’aide pour mon CV',
  ],
  sante_psychosocial: [
    'J’ai besoin de parler à quelqu’un',
    'Je me sens seul ou découragé',
    'J’ai des difficultés dans ma famille',
    'J’ai besoin d’aide pour avoir des soins',
  ],
};

/** Choix d'auto-évaluation proposés (le niveau « critique » renvoie aux ressources d'urgence). */
export const CHOIX_PRESSION: readonly { valeur: Urgence; libelle: string }[] = [
  { valeur: 'faible', libelle: 'Ça peut attendre un peu' },
  { valeur: 'modere', libelle: 'C’est assez pressé' },
  { valeur: 'eleve', libelle: 'C’est très pressé' },
];

/** Langues proposées en cases à cocher. */
export const LANGUES_PROPOSEES = ['Français', 'Anglais', 'Espagnol', 'Arabe', 'Créole haïtien'] as const;

// ---------------------------------------------------------------------------
// Brouillon (conservé en mémoire seulement)
// ---------------------------------------------------------------------------

export interface MembreBrouillon {
  cle: string;
  prenom: string;
  nom: string;
  lien: LienFoyer | '';
  dateNaissance: string;
  aCharge: boolean;
}

export interface BesoinBrouillon {
  besoins: string[];
  precisions: string;
  niveau: Urgence | '';
}

/** Pièce choisie pendant l'assistant (fichier déjà vérifié et compressé). */
export interface PieceBrouillon {
  cle: string;
  categorie: CategorieDocument;
  nom: string;
  fichier: File;
}

export interface AdresseBrouillon {
  ligne1: string;
  ligne2: string;
  ville: string;
  province: string;
  codePostal: string;
}

export interface BrouillonPreDemande {
  identite: {
    prenom: string;
    nom: string;
    nomUsage: string;
    dateNaissance: string;
    genre: Genre | '';
    langues: string[];
    autreLangue: string;
    interpretariat: boolean;
    langueInterpretariat: string;
  };
  coordonnees: {
    telephone: string;
    typeTelephone: TypeTelephone;
    courriel: string;
    sansDomicileFixe: boolean;
    adresse: AdresseBrouillon;
    adresseDomiciliation: string;
    preferenceContact: PreferenceContact | '';
  };
  foyer: {
    situationMatrimoniale: SituationMatrimoniale | '';
    membres: MembreBrouillon[];
  };
  besoins: {
    domaines: Domaine[];
    parZone: Partial<Record<DomaineEvaluation, BesoinBrouillon>>;
    message: string;
  };
  pieces: PieceBrouillon[];
  consentement: {
    lu: boolean;
    partageEquipe: boolean;
    partagePartenaires: boolean;
    signataire: string;
    signature: string | null;
  };
}

/** Brouillon initial, pré-rempli avec ce que l'on sait déjà du compte. */
export function brouillonInitial(compte: {
  prenom?: string;
  nom?: string;
  courriel?: string;
}): BrouillonPreDemande {
  const prenom = compte.prenom && compte.prenom !== '—' ? compte.prenom : '';
  const nom = compte.nom && compte.nom !== '—' ? compte.nom : '';
  return {
    identite: {
      prenom,
      nom,
      nomUsage: '',
      dateNaissance: '',
      genre: '',
      langues: ['Français'],
      autreLangue: '',
      interpretariat: false,
      langueInterpretariat: '',
    },
    coordonnees: {
      telephone: '',
      typeTelephone: 'mobile',
      courriel: compte.courriel ?? '',
      sansDomicileFixe: false,
      adresse: { ligne1: '', ligne2: '', ville: '', province: 'QC', codePostal: '' },
      adresseDomiciliation: '',
      preferenceContact: '',
    },
    foyer: { situationMatrimoniale: '', membres: [] },
    besoins: { domaines: [], parZone: {}, message: '' },
    pieces: [],
    consentement: {
      lu: false,
      partageEquipe: true,
      partagePartenaires: false,
      signataire: [prenom, nom].filter(Boolean).join(' '),
      signature: null,
    },
  };
}

// ---------------------------------------------------------------------------
// Construction des sous-objets de la requête
// ---------------------------------------------------------------------------

const vide = (v: string): boolean => v.trim() === '';
const opt = (v: string): string | undefined => (vide(v) ? undefined : v.trim());

/** Retire les clés dont la valeur est `undefined` (objets propres pour l'API). */
function nettoyer<T extends Record<string, unknown>>(objet: T): T {
  return Object.fromEntries(Object.entries(objet).filter(([, v]) => v !== undefined)) as T;
}

function langues(b: BrouillonPreDemande): string[] {
  const autres = b.identite.autreLangue
    .split(/[,;]/)
    .map((l) => l.trim())
    .filter(Boolean);
  return [...new Set([...b.identite.langues, ...autres])].slice(0, 20);
}

function identiteDepuis(b: BrouillonPreDemande) {
  const i = b.identite;
  return nettoyer({
    nom: i.nom.trim(),
    prenom: i.prenom.trim(),
    nomUsage: opt(i.nomUsage),
    dateNaissance: i.dateNaissance.trim(),
    genre: i.genre || undefined,
    langues: langues(b),
    interpretariat: i.interpretariat,
    langueInterpretariat: i.interpretariat ? opt(i.langueInterpretariat) : undefined,
  });
}

/** L'adresse a-t-elle été commencée ? (une adresse vide est simplement omise) */
export function adresseCommencee(a: AdresseBrouillon): boolean {
  return [a.ligne1, a.ligne2, a.ville, a.codePostal].some((v) => !vide(v));
}

function coordonneesDepuis(b: BrouillonPreDemande) {
  const c = b.coordonnees;
  const adresse =
    !c.sansDomicileFixe && adresseCommencee(c.adresse)
      ? nettoyer({
          ligne1: c.adresse.ligne1.trim(),
          ligne2: opt(c.adresse.ligne2),
          ville: c.adresse.ville.trim(),
          province: c.adresse.province.trim(),
          codePostal: c.adresse.codePostal.trim(),
        })
      : undefined;
  return nettoyer({
    telephones: vide(c.telephone)
      ? []
      : [{ numero: c.telephone.trim(), type: c.typeTelephone, principal: true }],
    courriel: opt(c.courriel),
    adresse,
    sansDomicileFixe: c.sansDomicileFixe,
    adresseDomiciliation: c.sansDomicileFixe ? opt(c.adresseDomiciliation) : undefined,
    preferenceContact: c.preferenceContact || undefined,
  });
}

function membreDepuis(m: MembreBrouillon) {
  return nettoyer({
    nom: opt(m.nom),
    prenom: m.prenom.trim(),
    dateNaissance: opt(m.dateNaissance),
    lien: m.lien || undefined,
    aCharge: m.aCharge,
  });
}

function besoinsDepuis(b: BrouillonPreDemande) {
  const zones = zonesPourDomaines(b.besoins.domaines);
  const parDomaine: Partial<
    Record<DomaineEvaluation, { niveau?: Urgence; besoins: string[]; precisions?: string }>
  > = {};
  for (const z of zones) {
    const saisie = b.besoins.parZone[z];
    if (!saisie) continue;
    const besoins = saisie.besoins.map((x) => x.trim()).filter(Boolean);
    const precisions = opt(saisie.precisions);
    if (besoins.length === 0 && !precisions && !saisie.niveau) continue;
    parDomaine[z] = nettoyer({ niveau: saisie.niveau || undefined, besoins, precisions });
  }
  return nettoyer({
    domaines: [...new Set(b.besoins.domaines)],
    parDomaine,
    message: opt(b.besoins.message),
  });
}

/** Corps de `POST /api/portail/pre-demande` (non validé : voir `construireRequete`). */
export function corpsRequete(
  b: BrouillonPreDemande,
  versionConsentement: string,
): z.input<typeof requetePreDemandeSchema> {
  const c = b.consentement;
  return {
    identite: identiteDepuis(b),
    coordonnees: coordonneesDepuis(b),
    foyer: nettoyer({
      situationMatrimoniale: b.foyer.situationMatrimoniale || undefined,
      membres: b.foyer.membres.map(membreDepuis) as z.input<typeof membreFoyerSaisieSchema>[],
    }),
    besoins: besoinsDepuis(b),
    consentement: nettoyer({
      accepte: c.lu as true,
      versionTexte: versionConsentement,
      partageEquipe: c.partageEquipe,
      partagePartenaires: c.partagePartenaires,
      signataire: c.signataire.trim(),
      signatureDataUrl: c.signature ?? undefined,
    }),
  };
}

export type ResultatConstruction =
  { ok: true; requete: RequetePreDemande } | { ok: false; erreurs: ErreursEtape; etape: IdEtape };

/** Valide l'ensemble et renvoie la requête prête à envoyer, ou la première étape à corriger. */
export function construireRequete(
  b: BrouillonPreDemande,
  versionConsentement: string,
  maintenant: Date = new Date(),
): ResultatConstruction {
  for (const etape of ['identite', 'coordonnees', 'foyer', 'besoins', 'consentement'] as const) {
    const erreurs = validerEtape(etape, b, maintenant);
    if (Object.keys(erreurs).length > 0) return { ok: false, erreurs, etape };
  }
  const analyse = requetePreDemandeSchema.safeParse(corpsRequete(b, versionConsentement));
  if (!analyse.success) {
    const erreurs: ErreursEtape = {};
    for (const i of analyse.error.issues) erreurs[i.path.join('.')] ??= i.message;
    return { ok: false, erreurs, etape: 'recapitulatif' };
  }
  return { ok: true, requete: analyse.data };
}

// ---------------------------------------------------------------------------
// Validation par étape
// ---------------------------------------------------------------------------

/** Erreurs d'une étape : identifiant du champ → message (en langage simple). */
export type ErreursEtape = Record<string, string>;

/** Messages plus simples que ceux des schémas pour les cas fréquents. */
const MESSAGES_SIMPLES: Record<string, string> = {
  'identite.prenom': 'Indiquez votre prénom.',
  'identite.nom': 'Indiquez votre nom de famille.',
  'coordonnees.telephone': 'Ce numéro de téléphone ne semble pas valide.',
  'coordonnees.courriel': 'Cette adresse courriel ne semble pas valide.',
  'coordonnees.adresse.ligne1': 'Indiquez le numéro et la rue.',
  'coordonnees.adresse.ville': 'Indiquez la ville.',
  'coordonnees.adresse.province': 'Indiquez la province.',
  'coordonnees.adresse.codePostal': 'Le code postal ne semble pas valide (exemple : H2X 1Y4).',
};

function issuesVersErreurs(
  prefixe: string,
  issues: readonly { path: readonly PropertyKey[]; message: string }[],
  renommer: (chemin: string) => string = (c) => c,
): ErreursEtape {
  const erreurs: ErreursEtape = {};
  for (const i of issues) {
    const cle = renommer(`${prefixe}.${i.path.map(String).join('.')}`);
    erreurs[cle] ??= MESSAGES_SIMPLES[cle] ?? i.message;
  }
  return erreurs;
}

function validerIdentite(b: BrouillonPreDemande, maintenant: Date): ErreursEtape {
  const erreurs: ErreursEtape = {};
  const analyse = identiteSchema.safeParse(identiteDepuis(b));
  if (!analyse.success) Object.assign(erreurs, issuesVersErreurs('identite', analyse.error.issues));
  const ddn = b.identite.dateNaissance.trim();
  if (!ddn) {
    erreurs['identite.dateNaissance'] = 'Indiquez votre date de naissance.';
  } else {
    const d = analyserDateCivile(ddn);
    if (!d) erreurs['identite.dateNaissance'] = 'Cette date ne semble pas valide.';
    else if (ddn > dateCivile(maintenant))
      erreurs['identite.dateNaissance'] = 'La date de naissance ne peut pas être dans le futur.';
    else if (d.getFullYear() < 1900) erreurs['identite.dateNaissance'] = 'Vérifiez l’année de naissance.';
  }
  if (langues(b).length === 0) erreurs['identite.langues'] = 'Choisissez au moins une langue.';
  return erreurs;
}

function validerCoordonnees(b: BrouillonPreDemande): ErreursEtape {
  const c = b.coordonnees;
  const analyse = coordonneesSchema.safeParse(coordonneesDepuis(b));
  // `telephones.0.numero` → `coordonnees.telephone` (un seul champ téléphone dans l'assistant).
  const erreurs = analyse.success
    ? {}
    : issuesVersErreurs('coordonnees', analyse.error.issues, (ch) =>
        ch.startsWith('coordonnees.telephones') ? 'coordonnees.telephone' : ch,
      );
  if (vide(c.telephone) && vide(c.courriel)) {
    erreurs['coordonnees.telephone'] ??=
      'Indiquez au moins un numéro de téléphone ou une adresse courriel pour que l’on puisse vous joindre.';
  }
  return erreurs;
}

function validerFoyer(b: BrouillonPreDemande): ErreursEtape {
  const erreurs: ErreursEtape = {};
  b.foyer.membres.forEach((m, i) => {
    const analyse = membreFoyerSaisieSchema.safeParse(membreDepuis(m));
    if (!analyse.success) {
      for (const issue of analyse.error.issues) {
        const champ = String(issue.path[0] ?? '');
        const cle = `foyer.membres.${i}.${champ}`;
        erreurs[cle] ??=
          champ === 'prenom'
            ? 'Indiquez le prénom de cette personne.'
            : champ === 'lien'
              ? 'Indiquez qui est cette personne pour vous.'
              : champ === 'dateNaissance'
                ? 'Cette date ne semble pas valide.'
                : issue.message;
      }
    }
  });
  return erreurs;
}

function validerBesoins(b: BrouillonPreDemande): ErreursEtape {
  const erreurs: ErreursEtape = {};
  if (b.besoins.domaines.length === 0) erreurs['besoins.domaines'] = 'Choisissez au moins un type d’aide.';
  if (b.besoins.message.length > 5000)
    erreurs['besoins.message'] = 'Votre message est trop long (5 000 caractères au maximum).';
  for (const z of zonesPourDomaines(b.besoins.domaines)) {
    const p = b.besoins.parZone[z]?.precisions ?? '';
    if (p.length > 2000)
      erreurs[`besoins.parZone.${z}.precisions`] = 'Ce texte est trop long (2 000 caractères au maximum).';
  }
  return erreurs;
}

function validerConsentement(b: BrouillonPreDemande): ErreursEtape {
  const erreurs: ErreursEtape = {};
  if (!b.consentement.lu) {
    erreurs['consentement.lu'] =
      'Pour envoyer votre demande, vous devez lire le texte et donner votre accord.';
  }
  if (vide(b.consentement.signataire)) erreurs['consentement.signataire'] = 'Écrivez votre nom complet.';
  return erreurs;
}

/** Valide une étape de l'assistant. Objet vide = étape valide. */
export function validerEtape(
  etape: IdEtape,
  b: BrouillonPreDemande,
  maintenant: Date = new Date(),
): ErreursEtape {
  switch (etape) {
    case 'identite':
      return validerIdentite(b, maintenant);
    case 'coordonnees':
      return validerCoordonnees(b);
    case 'foyer':
      return validerFoyer(b);
    case 'besoins':
      return validerBesoins(b);
    case 'consentement':
      return validerConsentement(b);
    case 'pieces':
    case 'recapitulatif':
      return {};
  }
}
