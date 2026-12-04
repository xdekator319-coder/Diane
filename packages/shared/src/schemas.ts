/**
 * Schémas zod de toutes les entités Firestore (docs/ARCHITECTURE.md §4).
 *
 * Deux variantes par entité :
 * - `xxxSaisieSchema` : champs saisis dans les formulaires (sans champs d'audit ni champs calculés ;
 *   les horodatages choisis par l'utilisateur y sont des `Date`) — à utiliser avec react-hook-form ;
 * - `xxxSchema` : document tel que stocké (horodatages `Horodatage`, champs d'audit).
 */
import { z } from 'zod';
import {
  ACTIONS_AUDIT,
  AUDIENCES_ARI,
  CANAUX_DOSSIER,
  CATEGORIES_CRENEAU,
  CATEGORIES_DOCUMENT,
  CATEGORIES_PARTENAIRE,
  CATEGORIES_RDV,
  CATEGORIES_TACHE,
  CONFIDENTIALITES_NOTE,
  DOMAINES,
  DOMAINES_EVALUATION,
  FOURNISSEURS_ARI,
  GENRES,
  HORIZONS_OBJECTIF,
  LIENS_FOYER,
  MODALITES_NOTE,
  MODES_CONSENTEMENT,
  MOTIFS_CLOTURE,
  ORIGINES_DOCUMENT,
  PREFERENCES_CONTACT,
  ROLES,
  ROLES_AUTEUR_MESSAGE,
  ROLES_CONTACT,
  SENSIBILITES_DOCUMENT,
  SITUATIONS_MATRIMONIALES,
  SOURCES_AUDIT,
  MOYENS_CONFIRMATION_ADRESSE,
  STATUTS_CONSENTEMENT,
  STATUTS_COURRIEL,
  STATUTS_CRENEAU,
  STATUTS_DOCUMENT,
  STATUTS_DOSSIER,
  STATUTS_ETAPE,
  STATUTS_HISTORIQUE,
  STATUTS_OBJECTIF,
  STATUTS_ORIENTATION,
  STATUTS_RDV,
  STATUTS_TACHE,
  TAILLE_MAX_SIGNATURE_OCTETS,
  TYPES_EVALUATION,
  TYPES_HISTORIQUE,
  TYPES_LIEU_RDV,
  TYPES_NOTIFICATION,
  TYPES_RDV,
  TYPES_RESPONSABLE_ETAPE,
  TYPES_TACHE,
  TYPES_TELEPHONE,
  URGENCES,
} from './constantes';
import type { Horodatage } from './types';

// ---------------------------------------------------------------------------
// Briques communes
// ---------------------------------------------------------------------------

const MSG_REQUIS = 'Ce champ est obligatoire.';

/** Horodatage Firestore (Timestamp) — vérification structurelle, la valeur est conservée telle quelle. */
export const horodatageSchema = z.custom<Horodatage>(
  (v) =>
    typeof v === 'object' &&
    v !== null &&
    typeof (v as { seconds?: unknown }).seconds === 'number' &&
    typeof (v as { nanoseconds?: unknown }).nanoseconds === 'number',
  { message: 'Horodatage invalide.' },
);

function estDateCivileValide(v: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!m) return false;
  const a = Number(m[1]);
  const mo = Number(m[2]);
  const j = Number(m[3]);
  const d = new Date(Date.UTC(a, mo - 1, j));
  return d.getUTCFullYear() === a && d.getUTCMonth() === mo - 1 && d.getUTCDate() === j;
}

/** Date civile `AAAA-MM-JJ` (validée : pas de 31 février). */
export const dateCivileSchema = z
  .string()
  .refine(estDateCivileValide, { message: 'Date invalide (format attendu : AAAA-MM-JJ).' });

/**
 * Identifiant sûr dans un chemin REST Firestore ou une clé R2 (S-18) : ni `/`, ni barre oblique inverse,
 * ni `?`, `#`, `%`, ni espace ou caractère de contrôle ; ni `.`/`..`, ni `__…__` (réservés par Firestore).
 */
// eslint-disable-next-line no-control-regex
export const ID_SUR = /^(?!\.{1,2}$)(?!__.*__$)[^/\\?#%\s\u0000-\u001f]{1,200}$/u;
export const uidSchema = z.string().min(1).max(128).regex(ID_SUR, 'Identifiant invalide.');
export const idDocumentSchema = z.string().min(1).max(200).regex(ID_SUR, 'Identifiant invalide.');

export const texteCourtSchema = z.string().trim().max(200);
export const texteRequisSchema = z.string().trim().min(1, MSG_REQUIS).max(200);
export const texteMoyenSchema = z.string().trim().max(2000);
export const texteLongSchema = z.string().trim().max(20000);

export const adresseCourrielSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email({ message: 'Adresse courriel invalide.' }).max(254));

/** Numéro de téléphone saisi librement (chiffres, espaces, +, -, (), ., « poste »). */
export const numeroTelephoneSchema = z
  .string()
  .trim()
  .min(7, 'Numéro de téléphone trop court.')
  .max(40)
  .regex(/^[0-9+()\-.\s#a-zA-Zé]*$/, 'Numéro de téléphone invalide.')
  .refine((v) => v.replace(/\D/g, '').length >= 7, 'Numéro de téléphone invalide.');

export const codePostalSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]\d[A-Z]\s?\d[A-Z]\d$/, 'Code postal invalide (ex. : H2X 1Y4).');

export const domaineSchema = z.enum(DOMAINES);
export const domaineEvaluationSchema = z.enum(DOMAINES_EVALUATION);
export const urgenceSchema = z.enum(URGENCES);
export const roleSchema = z.enum(ROLES);

/** Champs d'audit communs aux documents métier. */
export const champsAudit = {
  creeLe: horodatageSchema,
  creePar: uidSchema,
  modifieLe: horodatageSchema,
  modifiePar: uidSchema,
};

// ---------------------------------------------------------------------------
// Utilisateurs, équipe, permissions
// ---------------------------------------------------------------------------

export const permissionsSchema = z.object({
  dossiers: z.literal([0, 1, 2]),
  notes: z.literal([0, 1, 2, 3]),
  plans: z.literal([0, 1, 2, 3]),
  assignations: z.literal([0, 1, 2]),
  statistiques: z.literal([0, 1, 2, 3]),
  basculePortail: z.boolean(),
});

export const utilisateurSchema = z.object({
  courriel: adresseCourrielSchema,
  nom: texteRequisSchema,
  prenom: texteRequisSchema,
  role: roleSchema,
  actif: z.boolean(),
  permissions: permissionsSchema.optional(),
  poles: z.array(domaineSchema).optional(),
  dossierId: idDocumentSchema.optional(),
  telephone: numeroTelephoneSchema.optional(),
  creeLe: horodatageSchema,
  creePar: uidSchema,
  modifieLe: horodatageSchema,
  derniereConnexion: horodatageSchema.optional(),
  /**
   * Révocation de session (S-10) : tout jeton d'identité émis (`auth_time`) avant cet instant est refusé
   * par l'API. Écrit uniquement par le serveur (désactivation, réinitialisation MFA).
   */
  jetonsValidesApres: horodatageSchema.optional(),
  /**
   * `auto_inscription` : compte créé en ligne par son titulaire (`POST /api/portail/inscription`). Écrit par
   * l'API seulement, jamais retiré. Un tel compte ne porte jamais qu'un pré-dossier : la validation le supprime
   * et l'accès au portail s'ouvre ensuite par un compte neuf, sans ce champ. Voir `estCompteAutoInscrit`.
   */
  origine: z.literal('auto_inscription').optional(),
});

export const membreEquipeSchema = z.object({
  nom: texteRequisSchema,
  prenom: texteRequisSchema,
  role: roleSchema.exclude(['beneficiaire']),
  actif: z.boolean(),
  poles: z.array(domaineSchema).optional(),
});

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

const moduleSimpleSchema = z.object({ actif: z.boolean() });

export const configPortailSaisieSchema = z.object({
  modules: z.object({
    autoInscription: z.object({
      actif: z.boolean(),
      domaines: z.array(domaineSchema),
      quotaMensuel: z.number().int().min(0).max(100000).nullable(),
    }),
    priseRdv: moduleSimpleSchema,
    depotPieces: moduleSimpleSchema,
    planPartage: moduleSimpleSchema,
    messagerie: moduleSimpleSchema,
    ari: moduleSimpleSchema,
  }),
});
export const configPortailSchema = configPortailSaisieSchema.extend({
  modifieLe: horodatageSchema.optional(),
  modifiePar: uidSchema.optional(),
});

export const configSecuriteSaisieSchema = z.object({
  mfaObligatoire: z.boolean(),
  partageEquipeBase: z.boolean(),
  verrouillageInactiviteMin: z.number().int().min(1).max(480),
  inactiviteAlerteJours: z.number().int().min(1).max(365),
  rappelsHeures: z.array(z.number().int().min(1).max(336)).max(5),
  alerteExpirationJours: z.array(z.number().int().min(1).max(365)).max(5),
  conservationAnnees: z.number().int().min(1).max(50),
});
export const configSecuriteSchema = configSecuriteSaisieSchema.extend({
  modifieLe: horodatageSchema.optional(),
  modifiePar: uidSchema.optional(),
});

export const configOrganismeSaisieSchema = z.object({
  nom: texteRequisSchema,
  courriel: adresseCourrielSchema.optional(),
  telephone: numeroTelephoneSchema.optional(),
  adresse: texteMoyenSchema.optional(),
  fuseauHoraire: z.string().min(1).max(64),
  mentionsConsentement: z.string().trim().min(1, MSG_REQUIS).max(20000),
  versionConsentement: z.string().trim().min(1, MSG_REQUIS).max(40),
});
export const configOrganismeSchema = configOrganismeSaisieSchema.extend({
  modifieLe: horodatageSchema.optional(),
  modifiePar: uidSchema.optional(),
});

/** Acceptation d'un fournisseur d'IA externe : quel fournisseur, quand, par qui (N-14). */
export const acceptationExterneAriSchema = z.object({
  fournisseur: z.enum(FOURNISSEURS_ARI),
  le: horodatageSchema,
  par: uidSchema,
});

export const configAriSaisieSchema = z.object({
  actif: z.boolean(),
  fournisseur: z.enum(FOURNISSEURS_ARI),
  modele: z.string().trim().max(200).optional(),
  audiences: z.object({
    beneficiaires: z.boolean(),
    intervenants: z.boolean(),
    administration: z.boolean(),
    benevoles: z.boolean(),
  }),
  contexteDossier: z.boolean(),
  quotaJournalierParUtilisateur: z.number().int().min(0).max(10000),
  /**
   * Acceptation explicite, par le super administrateur, de l'envoi de contenus à un fournisseur d'IA
   * externe (Gemini, Anthropic : hors infrastructure de l'organisme), liée à CE fournisseur (N-14). Posée
   * uniquement par l'API (`PUT /api/admin/config/ari` avec `accepterFournisseurExterne: true`) ; caduque dès
   * que le fournisseur change. Absente, ou d'un autre fournisseur : repli sur Workers AI. L'ancien booléen
   * `fournisseurExterneAccepte` n'est plus reconnu (traité comme une absence d'acceptation).
   */
  acceptationExterne: acceptationExterneAriSchema.optional(),
});
export const configAriSchema = configAriSaisieSchema.extend({
  modifieLe: horodatageSchema.optional(),
  modifiePar: uidSchema.optional(),
});

// ---------------------------------------------------------------------------
// Dossier
// ---------------------------------------------------------------------------

export const telephoneSchema = z.object({
  numero: numeroTelephoneSchema,
  type: z.enum(TYPES_TELEPHONE),
  principal: z.boolean(),
});

export const adresseSchema = z.object({
  ligne1: texteRequisSchema,
  ligne2: texteCourtSchema.optional(),
  ville: texteRequisSchema,
  province: z.string().trim().min(2).max(50),
  codePostal: codePostalSchema,
});

export const identiteSchema = z.object({
  nom: texteRequisSchema,
  prenom: texteRequisSchema,
  nomUsage: texteCourtSchema.optional(),
  dateNaissance: dateCivileSchema.optional(),
  lieuNaissance: texteCourtSchema.optional(),
  genre: z.enum(GENRES).optional(),
  langues: z.array(z.string().trim().min(1).max(60)).max(20),
  interpretariat: z.boolean(),
  langueInterpretariat: texteCourtSchema.optional(),
});

export const coordonneesSchema = z.object({
  telephones: z.array(telephoneSchema).max(10),
  courriel: adresseCourrielSchema.optional(),
  adresse: adresseSchema.optional(),
  sansDomicileFixe: z.boolean(),
  adresseDomiciliation: texteMoyenSchema.optional(),
  preferenceContact: z.enum(PREFERENCES_CONTACT).optional(),
});

export const consentementResumeSchema = z.object({
  statut: z.enum(STATUTS_CONSENTEMENT),
  partageEquipe: z.boolean(),
  partagePartenaires: z.boolean(),
  expireLe: dateCivileSchema.optional(),
  /**
   * Identifiant de la pièce `dossiers/{id}/consentements/{pieceId}` qui fonde le statut `valide` (N-09).
   * Les règles exigent qu'un passage à `valide` écrit par un client référence une pièce existante.
   */
  pieceId: z.string().min(1).max(128).regex(ID_SUR, 'Identifiant invalide.').optional(),
});

export const clotureSaisieSchema = z.object({
  motif: z.enum(MOTIFS_CLOTURE),
  bilan: z.string().trim().min(1, 'Le bilan final est obligatoire.').max(20000),
});
export const clotureSchema = clotureSaisieSchema.extend({
  date: horodatageSchema,
  par: uidSchema,
});

/**
 * Clôture antérieure archivée à la réouverture (`dossiers/{id}/clotures/{auto}`, Q-04) : copie exacte de
 * `dossier.cloture`, plus l'auteur et l'heure de la réouverture. Écrite dans le lot de la réouverture.
 */
export const clotureArchiveeSchema = clotureSchema.extend({
  rouvertLe: horodatageSchema,
  rouvertPar: uidSchema,
});

/** Champs d'un dossier saisis dans les formulaires (les champs calculés sont posés par la couche de données). */
export const dossierSaisieSchema = z.object({
  canal: z.enum(CANAUX_DOSSIER),
  identite: identiteSchema,
  coordonnees: coordonneesSchema,
  situationMatrimoniale: z.enum(SITUATIONS_MATRIMONIALES).optional(),
  domaines: z.array(domaineSchema),
  referentId: uidSchema.nullable(),
});

export const dossierSchema = dossierSaisieSchema.extend({
  numero: z.string().regex(/^D-\d{6}-[A-Z0-9]{4}$/),
  statut: z.enum(STATUTS_DOSSIER),
  recherche: z.array(z.string()),
  cleDoublon: z.string(),
  equipeIds: z.array(uidSchema),
  beneficiaireUid: uidSchema.nullable(),
  urgenceGlobale: urgenceSchema.nullable(),
  urgences: z.partialRecord(domaineEvaluationSchema, urgenceSchema),
  consentement: consentementResumeSchema,
  ouvertLe: horodatageSchema.optional(),
  dernierContactLe: horodatageSchema.optional(),
  cloture: clotureSchema.optional(),
  archiveLe: horodatageSchema.optional(),
  conservationJusquau: dateCivileSchema.optional(),
  ...champsAudit,
});

// --- Sous-collections ------------------------------------------------------

export const contactSaisieSchema = z.object({
  nom: texteRequisSchema,
  prenom: texteCourtSchema.optional(),
  lien: texteRequisSchema,
  telephone: numeroTelephoneSchema.optional(),
  courriel: adresseCourrielSchema.optional(),
  role: z.enum(ROLES_CONTACT),
  notes: texteMoyenSchema.optional(),
});
export const contactSchema = contactSaisieSchema.extend(champsAudit);

export const membreFoyerSaisieSchema = z.object({
  nom: texteCourtSchema.optional(),
  prenom: texteRequisSchema,
  dateNaissance: dateCivileSchema.optional(),
  lien: z.enum(LIENS_FOYER),
  aCharge: z.boolean(),
  notes: texteMoyenSchema.optional(),
});
export const membreFoyerSchema = membreFoyerSaisieSchema.extend(champsAudit);

/** Image PNG en data URL, ≤ 150 Ko. */
export const signatureDataUrlSchema = z
  .string()
  .startsWith('data:image/png;base64,', 'La signature doit être une image PNG.')
  .max(Math.ceil((TAILLE_MAX_SIGNATURE_OCTETS * 4) / 3) + 32, 'Signature trop volumineuse (150 Ko max).');

export const revocationSchema = z.object({
  date: horodatageSchema,
  motif: texteMoyenSchema.optional(),
  par: uidSchema,
});

export const consentementSaisieSchema = z
  .object({
    versionTexte: z.string().min(1).max(40),
    finalites: z.string().trim().min(1, MSG_REQUIS).max(20000),
    partageEquipe: z.boolean(),
    partagePartenaires: z.boolean(),
    mode: z.enum(MODES_CONSENTEMENT),
    signatureDataUrl: signatureDataUrlSchema.optional(),
    documentId: idDocumentSchema.optional(),
    signataire: texteRequisSchema,
    date: z.date(),
    valideJusquau: dateCivileSchema.optional(),
  })
  .superRefine((v, ctx) => {
    if (v.mode === 'signature_electronique' && !v.signatureDataUrl) {
      ctx.addIssue({ code: 'custom', path: ['signatureDataUrl'], message: 'La signature est requise.' });
    }
    if (v.mode === 'papier_televerse' && !v.documentId) {
      ctx.addIssue({
        code: 'custom',
        path: ['documentId'],
        message: 'Le formulaire signé doit être téléversé.',
      });
    }
  });

export const consentementSchema = z.object({
  versionTexte: z.string().min(1).max(40),
  finalites: z.string().max(20000),
  partageEquipe: z.boolean(),
  partagePartenaires: z.boolean(),
  mode: z.enum(MODES_CONSENTEMENT),
  signatureDataUrl: signatureDataUrlSchema.optional(),
  documentId: idDocumentSchema.optional(),
  signataire: texteRequisSchema,
  recueilliPar: uidSchema,
  date: horodatageSchema,
  valideJusquau: dateCivileSchema.optional(),
  revocation: revocationSchema.optional(),
  creeLe: horodatageSchema,
  creePar: uidSchema,
});

export const evaluationDomaineSchema = z.object({
  niveau: urgenceSchema,
  besoins: z.array(z.string().trim().min(1).max(300)).max(50),
  commentaire: texteMoyenSchema.optional(),
});

const niveauIndicateurSchema = z.literal([1, 2, 3, 4, 5]);
export const indicateursSchema = z.object({
  stabiliteResidentielle: niveauIndicateurSchema,
  autonomieFinanciere: niveauIndicateurSchema,
  insertion: niveauIndicateurSchema,
  bienEtre: niveauIndicateurSchema,
});

export const evaluationSaisieSchema = z.object({
  type: z.enum(TYPES_EVALUATION),
  date: z.date(),
  domaines: z.record(domaineEvaluationSchema, evaluationDomaineSchema),
  synthese: texteLongSchema,
  indicateurs: indicateursSchema.optional(),
});
export const evaluationSchema = evaluationSaisieSchema.extend({
  date: horodatageSchema,
  urgenceGlobale: urgenceSchema,
  valide: z.object({ par: uidSchema, le: horodatageSchema }).optional(),
  ...champsAudit,
});

export const historiqueSaisieSchema = z.object({
  type: z.enum(TYPES_HISTORIQUE),
  organisme: texteRequisSchema,
  referentExterne: texteCourtSchema.optional(),
  nature: texteRequisSchema,
  statut: z.enum(STATUTS_HISTORIQUE),
  dateDebut: dateCivileSchema.optional(),
  dateFin: dateCivileSchema.optional(),
  notes: texteMoyenSchema.optional(),
});
export const historiqueSchema = historiqueSaisieSchema.extend(champsAudit);

export const fichierMetaSchema = z.object({
  taille: z.number().int().nonnegative(),
  mime: z.string().min(1).max(200),
  nomOriginal: z.string().min(1).max(300),
  sha256: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .optional(),
  televerseLe: horodatageSchema,
});

/** Longueur maximale du motif de refus d'une pièce (règles Firestore : 500). */
export const LONGUEUR_MAX_MOTIF_REFUS = 500;
export const motifRefusDocumentSchema = z
  .string()
  .trim()
  .min(1, MSG_REQUIS)
  .max(LONGUEUR_MAX_MOTIF_REFUS, `${LONGUEUR_MAX_MOTIF_REFUS} caractères au maximum.`);

export const documentSaisieSchema = z.object({
  nom: texteRequisSchema,
  categorie: z.enum(CATEGORIES_DOCUMENT),
  description: texteMoyenSchema.optional(),
  statut: z.enum(STATUTS_DOCUMENT),
  visiblePortail: z.boolean(),
  dateExpiration: dateCivileSchema.optional(),
});
export const documentSchema = documentSaisieSchema.extend({
  /** Dérivée de la catégorie : voir `sensibiliteDocument()`. */
  sensibilite: z.enum(SENSIBILITES_DOCUMENT),
  origine: z.enum(ORIGINES_DOCUMENT),
  fichier: fichierMetaSchema.optional(),
  /**
   * Motif d'un refus (personnel habilité uniquement, présent seulement si `statut == 'refuse'` ;
   * effacé quand la pièce repasse à « déposé » ou « validé »). Visible sur le portail.
   */
  motifRefus: motifRefusDocumentSchema.optional(),
  alertesEnvoyees: z.array(z.number().int()).optional(),
  demandePar: uidSchema.optional(),
  deposePar: uidSchema.optional(),
  ...champsAudit,
});

export const noteSaisieSchema = z.object({
  date: z.date(),
  dureeMin: z
    .number()
    .int()
    .min(0)
    .max(24 * 60)
    .optional(),
  modalite: z.enum(MODALITES_NOTE),
  thematiques: z.array(domaineSchema),
  contenu: z.string().trim().min(1, 'La note ne peut pas être vide.').max(50000),
  confidentialite: z.enum(CONFIDENTIALITES_NOTE),
  /** Membres du cercle (notes confidentielles) ; l'auteur y est ajouté par la couche de données. */
  cercle: z.array(uidSchema).max(50),
  brouillonAri: z.boolean().optional(),
});
export const noteSchema = noteSaisieSchema.extend({
  auteurId: uidSchema,
  auteurNom: z.string().max(200),
  date: horodatageSchema,
  ...champsAudit,
});

export const objectifSaisieSchema = z.object({
  titre: texteRequisSchema,
  description: texteMoyenSchema.optional(),
  domaine: domaineSchema,
  horizon: z.enum(HORIZONS_OBJECTIF),
  statut: z.enum(STATUTS_OBJECTIF),
  partageBeneficiaire: z.boolean(),
  ordre: z.number(),
});
export const objectifSchema = objectifSaisieSchema.extend(champsAudit);

export const etapeSaisieSchema = z.object({
  objectifId: idDocumentSchema,
  titre: texteRequisSchema,
  description: texteMoyenSchema.optional(),
  responsableType: z.enum(TYPES_RESPONSABLE_ETAPE),
  responsableId: z.string().max(128).optional(),
  responsableNom: texteCourtSchema.optional(),
  echeance: dateCivileSchema.optional(),
  ressources: texteMoyenSchema.optional(),
  statut: z.enum(STATUTS_ETAPE),
  partageBeneficiaire: z.boolean(),
  ordre: z.number(),
});
export const etapeSchema = etapeSaisieSchema.extend(champsAudit);

export const planRevisionSchema = z.object({
  date: horodatageSchema,
  commentaire: texteMoyenSchema,
  instantane: z.object({
    objectifs: z.array(objectifSaisieSchema.extend({ id: idDocumentSchema })),
    etapes: z.array(etapeSaisieSchema.extend({ id: idDocumentSchema })),
  }),
  par: uidSchema,
  parNom: z.string().max(200),
});

export const orientationSaisieSchema = z.object({
  partenaireId: idDocumentSchema,
  partenaireNom: texteRequisSchema,
  motif: z.string().trim().min(1, MSG_REQUIS).max(5000),
  domaine: domaineSchema,
  statut: z.enum(STATUTS_ORIENTATION),
  retour: texteMoyenSchema.optional(),
  ficheLiaison: texteLongSchema.optional(),
  consentementVerifie: z.boolean(),
  dateEnvoi: z.date(),
});
export const orientationSchema = orientationSaisieSchema.extend({
  dateEnvoi: horodatageSchema,
  historiqueStatuts: z.array(
    z.object({ statut: z.enum(STATUTS_ORIENTATION), date: horodatageSchema, par: uidSchema }),
  ),
  ...champsAudit,
});

export const messageSaisieSchema = z.object({
  contenu: z.string().trim().min(1, 'Le message ne peut pas être vide.').max(5000),
});
export const messageSchema = messageSaisieSchema.extend({
  auteurId: uidSchema,
  auteurRole: z.enum(ROLES_AUTEUR_MESSAGE),
  auteurNom: z.string().max(200),
  creeLe: horodatageSchema,
  luPar: z.array(uidSchema),
});

export const doublonPotentielSchema = z.object({
  dossierId: idDocumentSchema,
  numero: z.string(),
  score: z.number().min(0).max(100),
  motifs: z.array(z.string()),
});
/**
 * Confirmation, par un membre du personnel, de l'adresse courriel d'un dossier venu du portail (T-01).
 * Écrite par l'API seulement (`POST /api/portail/acces/adresse`) ; vaut pour l'adresse `courriel` (normalisée) :
 * une adresse de fiche différente est de nouveau « à confirmer ».
 */
export const confirmationAdressePortailSchema = z.object({
  courriel: adresseCourrielSchema,
  confirmeLe: horodatageSchema,
  confirmePar: uidSchema,
  moyen: z.enum(MOYENS_CONFIRMATION_ADRESSE),
});
export const controleDoublonsSchema = z.object({
  doublonsPotentiels: z.array(doublonPotentielSchema),
  verifieLe: horodatageSchema,
  adressePortail: confirmationAdressePortailSchema.optional(),
});

// ---------------------------------------------------------------------------
// Agenda
// ---------------------------------------------------------------------------

export const lieuRendezVousSchema = z.object({
  type: z.enum(TYPES_LIEU_RDV),
  salleId: idDocumentSchema.optional(),
  salleNom: texteCourtSchema.optional(),
  adresse: texteMoyenSchema.optional(),
  details: texteMoyenSchema.optional(),
});

const rendezVousChamps = z.object({
  titre: texteRequisSchema,
  type: z.enum(TYPES_RDV),
  categorie: z.enum(CATEGORIES_RDV),
  debut: z.date(),
  fin: z.date(),
  dossierId: idDocumentSchema.nullable(),
  dossierNumero: z.string().optional(),
  beneficiaireNom: texteCourtSchema.optional(),
  beneficiaireUid: uidSchema.nullable(),
  participantsDossierIds: z.array(idDocumentSchema).optional(),
  intervenantIds: z.array(uidSchema),
  lieu: lieuRendezVousSchema,
  statut: z.enum(STATUTS_RDV),
  visiblePortail: z.boolean(),
  notesLogistiques: texteMoyenSchema.optional(),
  creneauId: idDocumentSchema.optional(),
});

export const rendezVousSaisieSchema = rendezVousChamps.refine((v) => v.fin > v.debut, {
  path: ['fin'],
  message: 'La fin doit être postérieure au début.',
});
export const rendezVousSchema = rendezVousChamps.extend({
  debut: horodatageSchema,
  fin: horodatageSchema,
  rappels: z.object({ envoyes: z.array(z.number()) }),
  ...champsAudit,
});

const creneauChamps = z.object({
  debut: z.date(),
  fin: z.date(),
  intervenantId: uidSchema,
  intervenantNom: texteCourtSchema,
  categorie: z.enum(CATEGORIES_CRENEAU),
  lieu: lieuRendezVousSchema,
  statut: z.enum(STATUTS_CRENEAU),
});
export const creneauSaisieSchema = creneauChamps.refine((v) => v.fin > v.debut, {
  path: ['fin'],
  message: 'La fin doit être postérieure au début.',
});
export const creneauSchema = creneauChamps.extend({
  debut: horodatageSchema,
  fin: horodatageSchema,
  rendezVousId: idDocumentSchema.optional(),
  ...champsAudit,
});

export const salleSaisieSchema = z.object({
  nom: texteRequisSchema,
  capacite: z.number().int().min(0).max(10000).optional(),
  emplacement: texteCourtSchema.optional(),
  actif: z.boolean(),
});
export const salleSchema = salleSaisieSchema.extend(champsAudit);

// ---------------------------------------------------------------------------
// Partenaires, tâches, notifications, audit, courriels
// ---------------------------------------------------------------------------

export const contactPartenaireSchema = z.object({
  nom: texteRequisSchema,
  fonction: texteCourtSchema.optional(),
  telephone: numeroTelephoneSchema.optional(),
  courriel: adresseCourrielSchema.optional(),
});

export const partenaireSaisieSchema = z.object({
  nom: texteRequisSchema,
  categories: z.array(z.enum(CATEGORIES_PARTENAIRE)),
  domaines: z.array(domaineSchema),
  description: texteMoyenSchema.optional(),
  criteresAdmissibilite: texteMoyenSchema.optional(),
  territoire: texteCourtSchema.optional(),
  adresse: texteMoyenSchema.optional(),
  telephone: numeroTelephoneSchema.optional(),
  courriel: adresseCourrielSchema.optional(),
  siteWeb: z.url({ protocol: /^https?$/, message: 'Adresse web invalide.' }).optional(),
  horaires: texteMoyenSchema.optional(),
  contacts: z.array(contactPartenaireSchema).max(50),
  actif: z.boolean(),
});
export const partenaireSchema = partenaireSaisieSchema.extend({
  recherche: z.array(z.string()),
  ...champsAudit,
});

export const tacheSaisieSchema = z.object({
  titre: texteRequisSchema,
  description: texteMoyenSchema.optional(),
  type: z.enum(TYPES_TACHE),
  categorie: z.enum(CATEGORIES_TACHE).optional(),
  assigneIds: z.array(uidSchema),
  assigneNoms: z.array(z.string().max(200)),
  dossierId: idDocumentSchema.nullable().optional(),
  pole: domaineSchema.optional(),
  echeance: dateCivileSchema.optional(),
  debut: z.date().optional(),
  lieu: texteCourtSchema.optional(),
  /** Seules informations visibles par un bénévole. */
  consignes: texteMoyenSchema.optional(),
  statut: z.enum(STATUTS_TACHE),
});
export const tacheSchema = tacheSaisieSchema.extend({
  debut: horodatageSchema.optional(),
  commentaireAssigne: texteMoyenSchema.optional(),
  termineLe: horodatageSchema.optional(),
  ...champsAudit,
});

export const notificationSaisieSchema = z.object({
  destinataireId: uidSchema,
  type: z.enum(TYPES_NOTIFICATION),
  titre: texteRequisSchema,
  corps: texteMoyenSchema.optional(),
  /** Chemin interne relatif (ex. : `/dossiers/fiche/?id=…`). */
  lien: z
    .string()
    .max(500)
    .regex(/^\/(?!\/)/, 'Lien interne attendu.')
    .optional(),
  dossierId: idDocumentSchema.optional(),
});
export const notificationSchema = notificationSaisieSchema.extend({
  /** Auteur de la notification (obligatoire pour toute création côté client ; absent si émise par l'API). */
  emetteurId: uidSchema.optional(),
  lu: z.boolean(),
  creeLe: horodatageSchema,
});

export const cibleAuditSchema = z.object({
  type: z.string().min(1).max(60),
  id: z.string().max(200).optional(),
  dossierId: idDocumentSchema.optional(),
});

export const auditSaisieSchema = z.object({
  action: z.enum(ACTIONS_AUDIT),
  cible: cibleAuditSchema,
  details: z.string().max(2000).optional(),
});
export const auditSchema = auditSaisieSchema.extend({
  date: horodatageSchema,
  acteurId: uidSchema,
  acteurRole: roleSchema,
  acteurNom: z.string().max(200).optional(),
  source: z.enum(SOURCES_AUDIT),
});

/** Journal d'envoi des courriels (`courriels/{id}`). */
export const courrielSchema = z.object({
  a: z.string().max(254),
  gabarit: z.string().max(100),
  sujet: z.string().max(300),
  statut: z.enum(STATUTS_COURRIEL),
  erreur: z.string().max(2000).optional(),
  lie: z.object({ type: z.string(), id: z.string() }).optional(),
  creeLe: horodatageSchema,
});

/** Audiences Ari (réexport pratique pour les formulaires). */
export const audienceAriSchema = z.enum(AUDIENCES_ARI);
