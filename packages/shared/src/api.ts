/**
 * Contrat de l'API du Worker (docs/ARCHITECTURE.md §5) : schémas zod de requête et de réponse,
 * partagés entre le client (`apps/web/src/lib/api.ts`) et le serveur (`apps/api`).
 */
import { z } from 'zod';
import {
  AUDIENCES_ARI,
  DOMAINES_EVALUATION,
  FOURNISSEURS_ARI,
  ROLES_PERSONNEL,
  TOUTES_FONCTIONS_ARI,
  type AudienceAri,
  type FonctionAri,
  FONCTIONS_ARI,
} from './constantes';
import {
  adresseCourrielSchema,
  configAriSaisieSchema,
  configOrganismeSaisieSchema,
  configPortailSaisieSchema,
  configSecuriteSaisieSchema,
  coordonneesSchema,
  dateCivileSchema,
  domaineSchema,
  ID_SUR,
  idDocumentSchema,
  identiteSchema,
  membreFoyerSaisieSchema,
  numeroTelephoneSchema,
  permissionsSchema,
  roleSchema,
  signatureDataUrlSchema,
  texteRequisSchema,
  uidSchema,
  urgenceSchema,
} from './schemas';
import { SITUATIONS_MATRIMONIALES } from './constantes';
import { motDePasseSchema } from './motDePasse';

// ---------------------------------------------------------------------------
// Erreurs
// ---------------------------------------------------------------------------

export const CODES_ERREUR = [
  'requete_invalide',
  'non_authentifie',
  'jeton_invalide',
  'compte_inactif',
  'mfa_requise',
  'claims_obsoletes',
  'acces_refuse',
  'introuvable',
  'conflit',
  'module_inactif',
  'quota_depasse',
  'trop_de_requetes',
  'fichier_trop_volumineux',
  'type_fichier_refuse',
  'creneau_indisponible',
  'donnees_incoherentes',
  'service_indisponible',
  'erreur_interne',
] as const;
export type CodeErreur = (typeof CODES_ERREUR)[number];

/** Statut HTTP associé à chaque code d'erreur. */
export const STATUT_HTTP_ERREUR: Record<CodeErreur, number> = {
  requete_invalide: 400,
  non_authentifie: 401,
  jeton_invalide: 401,
  compte_inactif: 403,
  mfa_requise: 403,
  claims_obsoletes: 403,
  acces_refuse: 403,
  introuvable: 404,
  conflit: 409,
  module_inactif: 403,
  quota_depasse: 429,
  trop_de_requetes: 429,
  fichier_trop_volumineux: 413,
  type_fichier_refuse: 415,
  creneau_indisponible: 409,
  donnees_incoherentes: 422,
  service_indisponible: 503,
  erreur_interne: 500,
};

/** Messages français par défaut (sans détail interne). */
export const MESSAGES_ERREUR: Record<CodeErreur, string> = {
  requete_invalide: 'La requête est invalide.',
  non_authentifie: 'Vous devez être connecté.',
  jeton_invalide: 'Votre session a expiré. Veuillez vous reconnecter.',
  compte_inactif: 'Ce compte est désactivé.',
  mfa_requise: 'La validation en deux étapes est requise.',
  claims_obsoletes: 'Vos droits ont changé. Veuillez actualiser votre session.',
  acces_refuse: 'Vous n’avez pas l’autorisation d’effectuer cette action.',
  introuvable: 'Ressource introuvable.',
  conflit: 'Cette action entre en conflit avec l’état actuel des données.',
  module_inactif: 'Cette fonctionnalité n’est pas activée.',
  quota_depasse: 'Le quota autorisé est atteint. Réessayez plus tard.',
  trop_de_requetes: 'Trop de requêtes. Réessayez dans quelques instants.',
  fichier_trop_volumineux: 'Le fichier dépasse la taille maximale autorisée (15 Mo).',
  type_fichier_refuse: 'Ce type de fichier n’est pas accepté.',
  creneau_indisponible: 'Ce créneau n’est plus disponible.',
  donnees_incoherentes: 'Les informations fournies ne correspondent pas à celles de la fiche.',
  service_indisponible: 'Le service est momentanément indisponible.',
  erreur_interne: 'Une erreur inattendue est survenue.',
};

export const erreurApiSchema = z.object({
  erreur: z.object({
    code: z.enum(CODES_ERREUR),
    message: z.string(),
    /** Détails de validation (chemins des champs invalides), facultatifs. */
    champs: z.array(z.object({ chemin: z.string(), message: z.string() })).optional(),
  }),
});
export type ErreurApi = z.infer<typeof erreurApiSchema>;

export const reponseOkSchema = z.object({ ok: z.literal(true) });
export type ReponseOk = z.infer<typeof reponseOkSchema>;

// ---------------------------------------------------------------------------
// Santé, profil, session
// ---------------------------------------------------------------------------

/** GET /api/sante */
export const reponseSanteSchema = z.object({ ok: z.literal(true) });
export type ReponseSante = z.infer<typeof reponseSanteSchema>;

/** GET /api/moi */
export const reponseMoiSchema = z.object({
  uid: uidSchema,
  courriel: z.string(),
  nom: z.string(),
  prenom: z.string(),
  role: roleSchema,
  actif: z.boolean(),
  permissions: permissionsSchema.nullable(),
  poles: z.array(domaineSchema),
  dossierId: idDocumentSchema.nullable(),
  /** Le claim `role` du jeton concorde avec le document `utilisateurs/{uid}`. */
  claimsAJour: z.boolean(),
  mfa: z.object({
    /** Le 2FA est exigé pour ce compte (personnel et `config/securite.mfaObligatoire`). */
    requise: z.boolean(),
    /** Un facteur TOTP est inscrit. */
    inscrite: z.boolean(),
    /** La session courante a été validée par le second facteur. */
    verifiee: z.boolean(),
  }),
});
export type ReponseMoi = z.infer<typeof reponseMoiSchema>;

/** POST /api/session/connexion (corps vide) */
export const requeteConnexionSchema = z.strictObject({});
export const reponseConnexionSchema = reponseOkSchema;

// ---------------------------------------------------------------------------
// Administration des utilisateurs
// ---------------------------------------------------------------------------

/** POST /api/admin/utilisateurs — compte du personnel. */
export const requeteCreerUtilisateurSchema = z.object({
  courriel: adresseCourrielSchema,
  nom: texteRequisSchema,
  prenom: texteRequisSchema,
  role: z.enum(ROLES_PERSONNEL),
  permissions: permissionsSchema.optional(),
  poles: z.array(domaineSchema).optional(),
  telephone: numeroTelephoneSchema.optional(),
  /** Envoyer le courriel de définition du mot de passe (défaut : oui). */
  envoyerInvitation: z.boolean().default(true),
});
export type RequeteCreerUtilisateur = z.input<typeof requeteCreerUtilisateurSchema>;
export const reponseCreerUtilisateurSchema = z.object({
  uid: uidSchema,
  /** Lien de définition du mot de passe : uniquement en développement (émulateur), jamais en production. */
  lienMotDePasse: z.string().optional(),
  courrielEnvoye: z.boolean(),
});
export type ReponseCreerUtilisateur = z.infer<typeof reponseCreerUtilisateurSchema>;

/** PATCH /api/admin/utilisateurs/:uid */
export const requeteModifierUtilisateurSchema = z
  .object({
    role: roleSchema,
    permissions: permissionsSchema.nullable(),
    poles: z.array(domaineSchema),
    actif: z.boolean(),
    nom: texteRequisSchema,
    prenom: texteRequisSchema,
    telephone: numeroTelephoneSchema.nullable(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: 'Aucune modification fournie.' });
export type RequeteModifierUtilisateur = z.infer<typeof requeteModifierUtilisateurSchema>;
export const reponseModifierUtilisateurSchema = reponseOkSchema;

export const parametresUtilisateurSchema = z.object({ uid: uidSchema });

/** POST /api/admin/utilisateurs/:uid/reinitialiser-mfa */
export const reponseReinitialiserMfaSchema = reponseOkSchema;

/** POST /api/admin/utilisateurs/:uid/lien-mot-de-passe */
export const requeteLienMotDePasseSchema = z.object({ envoyerCourriel: z.boolean().default(true) });
/**
 * Le lien n'est JAMAIS renvoyé en production : le courriel de réinitialisation est envoyé par Firebase
 * Authentication (`accounts:sendOobCode`). `lien` n'est présent qu'en développement avec l'émulateur.
 */
export const reponseLienMotDePasseSchema = z.object({
  lien: z.string().optional(),
  courrielEnvoye: z.boolean(),
  courriel: z.string().optional(),
});
export type ReponseLienMotDePasse = z.infer<typeof reponseLienMotDePasseSchema>;

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

/** PUT /api/admin/config/portail — superadmin : configuration complète. */
export const requeteConfigPortailSchema = configPortailSaisieSchema;
/** PUT /api/admin/config/portail — admin `basculePortail` : seulement les drapeaux `actif`. */
export const requeteBasculePortailSchema = z.object({
  modules: z
    .object({
      autoInscription: z.object({ actif: z.boolean() }),
      priseRdv: z.object({ actif: z.boolean() }),
      depotPieces: z.object({ actif: z.boolean() }),
      planPartage: z.object({ actif: z.boolean() }),
      messagerie: z.object({ actif: z.boolean() }),
      ari: z.object({ actif: z.boolean() }),
    })
    .partial(),
});
/** PUT /api/admin/config/securite */
export const requeteConfigSecuriteSchema = configSecuriteSaisieSchema;
/** PUT /api/admin/config/organisme */
export const requeteConfigOrganismeSchema = configOrganismeSaisieSchema;
/**
 * PUT /api/admin/config/ari (superadmin). `acceptationExterne` est posée par le serveur, jamais fournie :
 * `accepterFournisseurExterne: true` enregistre l'acceptation du fournisseur externe choisi (qui, quand) ;
 * une acceptation existante pour le même fournisseur est conservée, elle devient caduque s'il change (N-14).
 */
export const requeteConfigAriSchema = configAriSaisieSchema
  .omit({ acceptationExterne: true })
  .extend({ accepterFournisseurExterne: z.boolean().default(false) });
export type RequeteConfigAri = z.input<typeof requeteConfigAriSchema>;
export const reponseConfigSchema = reponseOkSchema;

export const NOMS_CONFIG = ['portail', 'securite', 'organisme', 'ari'] as const;
export type NomConfig = (typeof NOMS_CONFIG)[number];

/**
 * GET /api/public/config (public, sans authentification, mis en cache 60 s) — seule source de la
 * configuration pour une page non connectée (N-07) : les règles ne permettent plus la lecture anonyme de
 * `config/portail` et `config/organisme`. Ni `modifiePar`, ni `modifieLe`, ni les réglages de
 * l'auto-inscription (domaines, quota), inutiles avant la connexion.
 */
export const reponseConfigPubliqueSchema = z.object({
  portail: z.object({
    modules: z.object({
      autoInscription: z.object({ actif: z.boolean() }),
      priseRdv: z.object({ actif: z.boolean() }),
      depotPieces: z.object({ actif: z.boolean() }),
      planPartage: z.object({ actif: z.boolean() }),
      messagerie: z.object({ actif: z.boolean() }),
      ari: z.object({ actif: z.boolean() }),
    }),
  }),
  organisme: configOrganismeSaisieSchema.pick({
    nom: true,
    courriel: true,
    telephone: true,
    adresse: true,
    mentionsConsentement: true,
    versionConsentement: true,
  }),
});
export type ReponseConfigPublique = z.infer<typeof reponseConfigPubliqueSchema>;

// ---------------------------------------------------------------------------
// Dossiers (administration)
// ---------------------------------------------------------------------------

/** DELETE /api/admin/dossiers/:id — effacement définitif. */
export const requeteEffacerDossierSchema = z.object({
  /** Le numéro du dossier, ressaisi pour confirmation. */
  confirmationNumero: z.string().min(1),
  motif: z.string().trim().min(1, 'Le motif est obligatoire.').max(2000),
});
export type RequeteEffacerDossier = z.infer<typeof requeteEffacerDossierSchema>;
export const reponseEffacerDossierSchema = z.object({
  ok: z.literal(true),
  documentsSupprimes: z.number().int().nonnegative(),
  fichiersSupprimes: z.number().int().nonnegative(),
  /**
   * `false` si le dossier est trop volumineux pour être effacé en un seul appel (limites du Worker) :
   * le client rappelle la route avec le même corps jusqu'à obtenir `true`.
   */
  termine: z.boolean().default(true),
});

/** GET /api/admin/dossiers/:id/export — export complet (droit d'accès). */
export const reponseExportDossierSchema = z.object({
  exporteLe: z.string(),
  dossierId: idDocumentSchema,
  dossier: z.record(z.string(), z.unknown()),
  /** Sous-collections : nom → documents (avec `id`). */
  sousCollections: z.record(z.string(), z.array(z.record(z.string(), z.unknown()))),
  fichiers: z.array(
    z.object({ documentId: idDocumentSchema, nomOriginal: z.string(), mime: z.string(), taille: z.number() }),
  ),
});
export type ReponseExportDossier = z.infer<typeof reponseExportDossierSchema>;

export const parametresDossierSchema = z.object({ id: idDocumentSchema });

// ---------------------------------------------------------------------------
// Portail bénéficiaire
// ---------------------------------------------------------------------------

/** POST /api/portail/inscription (public, module autoInscription). */
export const requeteInscriptionSchema = z.object({
  courriel: adresseCourrielSchema,
  /** Politique unique (`motDePasse.ts`), identique à celle imposée par Firebase Authentication. */
  motDePasse: motDePasseSchema,
  prenom: texteRequisSchema,
  nom: texteRequisSchema,
  langue: z.string().max(20).optional(),
  accepteConditions: z.literal(true, { message: 'Vous devez accepter les conditions d’utilisation.' }),
  /** Champ piège anti-robot : doit rester vide. */
  piege: z.string().max(0).optional(),
});
export type RequeteInscription = z.infer<typeof requeteInscriptionSchema>;
/**
 * Réponse NEUTRE : identique que l'adresse soit déjà utilisée ou non (pas d'énumération des comptes).
 * Le client se connecte ensuite avec l'adresse et le mot de passe saisis.
 */
export const reponseInscriptionSchema = z.object({ ok: z.literal(true) });

/** Besoin exprimé par la personne pour un domaine d'évaluation. */
export const besoinExprimeSchema = z.object({
  /** Auto-évaluation facultative. */
  niveau: urgenceSchema.optional(),
  besoins: z.array(z.string().trim().min(1).max(300)).max(20),
  precisions: z.string().trim().max(2000).optional(),
});

/** POST /api/portail/pre-demande — pré-dossier créé par le bénéficiaire. */
export const requetePreDemandeSchema = z.object({
  identite: identiteSchema.extend({ dateNaissance: dateCivileSchema }),
  coordonnees: coordonneesSchema,
  foyer: z.object({
    situationMatrimoniale: z.enum(SITUATIONS_MATRIMONIALES).optional(),
    membres: z.array(membreFoyerSaisieSchema).max(20),
  }),
  besoins: z.object({
    /** Domaines d'accompagnement demandés (filtrés par `config/portail.modules.autoInscription.domaines`). */
    domaines: z.array(domaineSchema).min(1, 'Choisissez au moins un domaine.'),
    parDomaine: z.partialRecord(z.enum(DOMAINES_EVALUATION), besoinExprimeSchema),
    message: z.string().trim().max(5000).optional(),
  }),
  consentement: z.object({
    accepte: z.literal(true, { message: 'Le consentement est nécessaire pour transmettre la demande.' }),
    versionTexte: z.string().min(1).max(40),
    partageEquipe: z.boolean(),
    partagePartenaires: z.boolean(),
    signataire: texteRequisSchema,
    signatureDataUrl: signatureDataUrlSchema.optional(),
  }),
});
export type RequetePreDemande = z.infer<typeof requetePreDemandeSchema>;
/** La réponse ne révèle jamais l'existence d'un doublon potentiel. */
export const reponsePreDemandeSchema = z.object({ dossierId: idDocumentSchema, numero: z.string() });
export type ReponsePreDemande = z.infer<typeof reponsePreDemandeSchema>;

/**
 * POST /api/portail/acces — crée ou lie le compte bénéficiaire d'un dossier `actif` ou `en_attente`.
 * `courriel` doit être celui de la fiche (`coordonnees.courriel`, comparaison sans casse ni espaces), sinon
 * 422 `donnees_incoherentes` (N-15). Un compte EXISTANT lié au dossier voit son mot de passe remplacé par une
 * valeur aléatoire et ses sessions révoquées, puis reçoit le lien de définition du mot de passe (N-01) :
 * l'invitation est alors toujours envoyée, quelle que soit `envoyerInvitation`.
 */
export const requeteAccesPortailSchema = z.object({
  dossierId: idDocumentSchema,
  courriel: adresseCourrielSchema,
  envoyerInvitation: z.boolean().default(true),
});
export type RequeteAccesPortail = z.input<typeof requeteAccesPortailSchema>;
export const reponseAccesPortailSchema = z.object({
  uid: uidSchema,
  /** Le compte existait déjà et a été lié. */
  existant: z.boolean(),
  /** Uniquement en développement (émulateur) : en production le courriel est envoyé par Firebase. */
  lienMotDePasse: z.string().optional(),
  courrielEnvoye: z.boolean(),
});
export type ReponseAccesPortail = z.infer<typeof reponseAccesPortailSchema>;

/** POST /api/portail/reservations */
export const requeteReservationSchema = z.object({
  creneauId: idDocumentSchema,
  motif: z.string().trim().max(500).optional(),
});
export type RequeteReservation = z.infer<typeof requeteReservationSchema>;
export const reponseReservationSchema = z.object({ rendezVousId: idDocumentSchema });

/** DELETE /api/portail/reservations/:rendezVousId */
export const parametresReservationSchema = z.object({ rendezVousId: idDocumentSchema });
export const reponseAnnulationReservationSchema = reponseOkSchema;

/**
 * POST /api/portail/fusion — rattache un pré-dossier (doublon) à un dossier existant (personnel habilité à
 * valider les pré-dossiers) : lien du compte bénéficiaire, pièces (métadonnées + fichiers), consentement et
 * besoins exprimés transférés ; le pré-dossier passe à `refuse` avec `fusionneVers`.
 */
export const requeteFusionPreDossierSchema = z.object({
  preDossierId: idDocumentSchema,
  dossierCibleId: idDocumentSchema,
});
export type RequeteFusionPreDossier = z.input<typeof requeteFusionPreDossierSchema>;
export const reponseFusionPreDossierSchema = z.object({
  ok: z.literal(true),
  /** Pièces déplacées lors de cet appel. */
  documentsDeplaces: z.number().int().nonnegative(),
  /**
   * `false` si toutes les pièces n'ont pas pu être déplacées en un appel (limites du Worker) :
   * le client rappelle la route avec le même corps jusqu'à obtenir `true`.
   */
  termine: z.boolean(),
  /**
   * Compte portail du pré-dossier rattaché au dossier cible (`true`), détaché (`false`), ou absent (pas de
   * compte). Renseigné à l'appel final (`termine: true`). Rattaché seulement si la cible n'a pas de compte et
   * que l'adresse VÉRIFIÉE du compte est celle de la fiche cible ; le mot de passe est alors remplacé, les
   * sessions révoquées et le lien de définition du mot de passe envoyé (N-01, N-02). Détaché : passer par
   * « Accès au portail » à l'adresse de la fiche.
   */
  compteRattache: z.boolean().optional(),
  /** Rendez-vous réservés en ligne depuis le pré-dossier, annulés (compte détaché) lors de cet appel (N-03). */
  rendezVousAnnules: z.number().int().nonnegative().default(0),
  /** Rendez-vous réservés en ligne depuis le pré-dossier, repris dans la cible (compte rattaché) (N-03). */
  rendezVousRepris: z.number().int().nonnegative().default(0),
});
export type ReponseFusionPreDossier = z.infer<typeof reponseFusionPreDossierSchema>;

// ---------------------------------------------------------------------------
// Fichiers
// ---------------------------------------------------------------------------

/** En-tête portant le nom original (encodé avec `encodeURIComponent`) lors d'un PUT de fichier. */
export const ENTETE_NOM_FICHIER = 'X-Nom-Fichier';

/** Paramètres de PUT/GET/DELETE /api/fichiers/:dossierId/:documentId */
export const parametresFichierSchema = z.object({
  dossierId: idDocumentSchema,
  documentId: idDocumentSchema,
});
export const requeteTelechargementFichierSchema = z.object({ apercu: z.enum(['0', '1']).optional() });
export const reponseTeleversementSchema = z.object({
  ok: z.literal(true),
  fichier: z.object({
    taille: z.number().int().nonnegative(),
    mime: z.string(),
    nomOriginal: z.string(),
    sha256: z.string(),
  }),
});
export type ReponseTeleversement = z.infer<typeof reponseTeleversementSchema>;
export const reponseSuppressionFichierSchema = reponseOkSchema;

/** Clé R2 d'un fichier. */
export const cleR2Fichier = (dossierId: string, documentId: string): string => {
  if (!ID_SUR.test(dossierId) || !ID_SUR.test(documentId)) throw new Error('Identifiant invalide.');
  return `dossiers/${dossierId}/${documentId}`;
};

// ---------------------------------------------------------------------------
// Statistiques
// ---------------------------------------------------------------------------

/** POST /api/statistiques/recalculer */
export const reponseRecalculStatistiquesSchema = z.object({
  ok: z.literal(true),
  genereLe: z.string(),
  /** `false` : aucune donnée modifiée depuis le dernier calcul, les statistiques existantes sont conservées. */
  recalcule: z.boolean().optional(),
});

// ---------------------------------------------------------------------------
// Ari
// ---------------------------------------------------------------------------

export const audienceAriApiSchema = z.enum(AUDIENCES_ARI);
export const fonctionAriSchema = z.enum(TOUTES_FONCTIONS_ARI);

/** Vrai si la fonction est proposée à l'audience. */
export function fonctionAriPermise(audience: AudienceAri, fonction: FonctionAri): boolean {
  return (FONCTIONS_ARI[audience] as readonly string[]).includes(fonction);
}

/** GET /api/ari/statut */
export const reponseStatutAriSchema = z.object({
  disponible: z.boolean(),
  audience: audienceAriApiSchema.nullable(),
  fournisseur: z.string(),
  fonctions: z.array(fonctionAriSchema),
  quotaJournalier: z.number().int().nonnegative(),
  quotaRestant: z.number().int().nonnegative(),
  /** Le contexte de dossier pseudonymisé est autorisé. */
  contexteDossier: z.boolean(),
  /**
   * Fournisseurs réellement utilisables par le Worker (secret ou liaison présents), renseigné au moins pour
   * le super administrateur (écran de configuration d'Ari). `aucun` y figure toujours. Absent : inconnu.
   */
  fournisseursDisponibles: z.array(z.enum(FOURNISSEURS_ARI)).optional(),
  /** Le fournisseur configuré est inutilisable (secret absent) : repli sur `workers-ai`. */
  repli: z.boolean().optional(),
  /** Modèle effectivement utilisé (renseigné au moins pour le super administrateur). */
  modele: z.string().optional(),
});
export type ReponseStatutAri = z.infer<typeof reponseStatutAriSchema>;

export const messageAriSchema = z.object({
  role: z.enum(['user', 'assistant']),
  contenu: z.string().min(1).max(8000),
});
export type MessageAri = z.infer<typeof messageAriSchema>;

/** POST /api/ari/conversation (réponse en flux SSE, voir `EvenementAri`). */
export const requeteConversationAriSchema = z
  .object({
    audience: audienceAriApiSchema,
    fonction: fonctionAriSchema,
    messages: z
      .array(messageAriSchema)
      .min(1)
      .max(40)
      .refine((m) => m[m.length - 1]?.role === 'user', 'Le dernier message doit venir de l’utilisateur.'),
    /** Contexte pseudonymisé assemblé côté client (traité comme donnée non fiable). */
    contexte: z.string().max(30000).optional(),
    /** Langue de réponse souhaitée (BCP 47), p. ex. `fr-CA`, `en`, `es`. */
    langue: z.string().min(2).max(20).optional(),
    /** Dossier concerné par le contexte (journalisé dans l'audit, jamais transmis au fournisseur). */
    dossierId: z.string().min(1).max(128).optional(),
  })
  .refine((v) => fonctionAriPermise(v.audience, v.fonction), {
    path: ['fonction'],
    message: 'Fonction non disponible pour cette audience.',
  });
export type RequeteConversationAri = z.infer<typeof requeteConversationAriSchema>;

/** Événements du flux SSE de /api/ari/conversation (champ `data` JSON, un événement par message). */
export const evenementAriSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('texte'), contenu: z.string() }),
  /** Détresse détectée : le client affiche immédiatement RESSOURCES_URGENCE. */
  z.object({ type: z.literal('detresse') }),
  z.object({ type: z.literal('fin'), quotaRestant: z.number().int().nonnegative().optional() }),
  z.object({ type: z.literal('erreur'), code: z.enum(CODES_ERREUR), message: z.string() }),
]);
export type EvenementAri = z.infer<typeof evenementAriSchema>;
