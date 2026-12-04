/**
 * Énumérations, libellés français et valeurs par défaut de Diane.
 * Source unique : toute liste de valeurs métier doit venir d'ici (docs/ARCHITECTURE.md §3 et §4).
 */

/** Construit le type « valeur d'un tableau `as const` ». */
type ValeurDe<T extends readonly unknown[]> = T[number];

// ---------------------------------------------------------------------------
// Rôles
// ---------------------------------------------------------------------------

export const ROLES = ['superadmin', 'admin', 'intervenant', 'accueil', 'benevole', 'beneficiaire'] as const;
export type Role = ValeurDe<typeof ROLES>;

/** Rôles du personnel (tous sauf `beneficiaire`). */
export const ROLES_PERSONNEL = ['superadmin', 'admin', 'intervenant', 'accueil', 'benevole'] as const;
export type RolePersonnel = ValeurDe<typeof ROLES_PERSONNEL>;

export const LIBELLES_ROLE: Record<Role, string> = {
  superadmin: 'Super administrateur',
  admin: 'Administration / coordination',
  intervenant: 'Intervenant·e',
  accueil: 'Accueil et secrétariat',
  benevole: 'Bénévole',
  beneficiaire: 'Personne accompagnée',
};

// ---------------------------------------------------------------------------
// Domaines d'accompagnement et d'évaluation, urgences
// ---------------------------------------------------------------------------

export const DOMAINES = ['social', 'logement', 'insertion', 'aide_materielle', 'psychosocial'] as const;
export type Domaine = ValeurDe<typeof DOMAINES>;

export const LIBELLES_DOMAINE: Record<Domaine, string> = {
  social: 'Accompagnement social polyvalent',
  logement: 'Logement et itinérance',
  insertion: 'Insertion socioprofessionnelle',
  aide_materielle: 'Aide alimentaire et financière',
  psychosocial: 'Soutien psychosocial et familial',
};

export const DOMAINES_EVALUATION = [
  'logement',
  'alimentation',
  'finances_droits',
  'emploi_formation',
  'sante_psychosocial',
] as const;
export type DomaineEvaluation = ValeurDe<typeof DOMAINES_EVALUATION>;

export const LIBELLES_DOMAINE_EVALUATION: Record<DomaineEvaluation, string> = {
  logement: 'Logement',
  alimentation: 'Alimentation',
  finances_droits: 'Finances et droits',
  emploi_formation: 'Emploi et formation',
  sante_psychosocial: 'Santé et psychosocial',
};

/** Ordre croissant de criticité. */
export const URGENCES = ['faible', 'modere', 'eleve', 'critique'] as const;
export type Urgence = ValeurDe<typeof URGENCES>;

export const LIBELLES_URGENCE: Record<Urgence, string> = {
  faible: 'Faible',
  modere: 'Modéré',
  eleve: 'Élevé',
  critique: 'Critique',
};

/** Rang numérique (comparable) de chaque niveau d'urgence. */
export const URGENCE_RANG: Record<Urgence, number> = {
  faible: 0,
  modere: 1,
  eleve: 2,
  critique: 3,
};

// ---------------------------------------------------------------------------
// Dossier
// ---------------------------------------------------------------------------

export const STATUTS_DOSSIER = ['pre_dossier', 'actif', 'en_attente', 'clos', 'archive', 'refuse'] as const;
export type StatutDossier = ValeurDe<typeof STATUTS_DOSSIER>;

export const LIBELLES_STATUT_DOSSIER: Record<StatutDossier, string> = {
  pre_dossier: 'Pré-dossier à valider',
  actif: 'Actif',
  en_attente: 'En attente',
  clos: 'Clos',
  archive: 'Archivé',
  refuse: 'Refusé',
};

export const CANAUX_DOSSIER = ['accueil', 'intervenant', 'portail'] as const;
export type CanalDossier = ValeurDe<typeof CANAUX_DOSSIER>;

/**
 * Moyens par lesquels un membre du personnel confirme, avec la personne, l'adresse courriel d'un dossier venu
 * du portail avant d'y ouvrir un compte (T-01) : l'adresse d'une pré-demande a été saisie par son auteur.
 */
export const MOYENS_CONFIRMATION_ADRESSE = ['en_personne', 'telephone_connu', 'autre'] as const;
export type MoyenConfirmationAdresse = ValeurDe<typeof MOYENS_CONFIRMATION_ADRESSE>;
export const LIBELLES_MOYEN_CONFIRMATION_ADRESSE: Record<MoyenConfirmationAdresse, string> = {
  en_personne: 'En personne',
  telephone_connu: 'Par téléphone, à un numéro connu par une autre voie',
  autre: 'Autre moyen',
};

export const LIBELLES_CANAL_DOSSIER: Record<CanalDossier, string> = {
  accueil: 'Accueil',
  intervenant: 'Intervenant·e',
  portail: 'Portail (pré-demande en ligne)',
};

export const GENRES = ['femme', 'homme', 'non_binaire', 'autre', 'non_precise'] as const;
export type Genre = ValeurDe<typeof GENRES>;

export const LIBELLES_GENRE: Record<Genre, string> = {
  femme: 'Femme',
  homme: 'Homme',
  non_binaire: 'Non binaire',
  autre: 'Autre',
  non_precise: 'Non précisé',
};

export const TYPES_TELEPHONE = ['mobile', 'domicile', 'travail', 'autre'] as const;
export type TypeTelephone = ValeurDe<typeof TYPES_TELEPHONE>;

export const LIBELLES_TYPE_TELEPHONE: Record<TypeTelephone, string> = {
  mobile: 'Cellulaire',
  domicile: 'Domicile',
  travail: 'Travail',
  autre: 'Autre',
};

export const PREFERENCES_CONTACT = ['telephone', 'sms', 'courriel'] as const;
export type PreferenceContact = ValeurDe<typeof PREFERENCES_CONTACT>;

export const LIBELLES_PREFERENCE_CONTACT: Record<PreferenceContact, string> = {
  telephone: 'Appel téléphonique',
  sms: 'Texto (SMS)',
  courriel: 'Courriel',
};

export const SITUATIONS_MATRIMONIALES = [
  'celibataire',
  'marie',
  'conjoint_fait',
  'separe',
  'divorce',
  'veuf',
  'non_precise',
] as const;
export type SituationMatrimoniale = ValeurDe<typeof SITUATIONS_MATRIMONIALES>;

export const LIBELLES_SITUATION_MATRIMONIALE: Record<SituationMatrimoniale, string> = {
  celibataire: 'Célibataire',
  marie: 'Marié·e',
  conjoint_fait: 'Conjoint·e de fait',
  separe: 'Séparé·e',
  divorce: 'Divorcé·e',
  veuf: 'Veuf ou veuve',
  non_precise: 'Non précisé',
};

export const PROVINCES = [
  'QC',
  'ON',
  'NB',
  'NS',
  'PE',
  'NL',
  'MB',
  'SK',
  'AB',
  'BC',
  'YT',
  'NT',
  'NU',
] as const;
export type Province = ValeurDe<typeof PROVINCES>;

export const LIBELLES_PROVINCE: Record<Province, string> = {
  QC: 'Québec',
  ON: 'Ontario',
  NB: 'Nouveau-Brunswick',
  NS: 'Nouvelle-Écosse',
  PE: 'Île-du-Prince-Édouard',
  NL: 'Terre-Neuve-et-Labrador',
  MB: 'Manitoba',
  SK: 'Saskatchewan',
  AB: 'Alberta',
  BC: 'Colombie-Britannique',
  YT: 'Yukon',
  NT: 'Territoires du Nord-Ouest',
  NU: 'Nunavut',
};

export const STATUTS_CONSENTEMENT = ['absent', 'valide', 'retire', 'expire'] as const;
export type StatutConsentement = ValeurDe<typeof STATUTS_CONSENTEMENT>;

export const LIBELLES_STATUT_CONSENTEMENT: Record<StatutConsentement, string> = {
  absent: 'Non recueilli',
  valide: 'Valide',
  retire: 'Retiré',
  expire: 'Expiré',
};

export const MOTIFS_CLOTURE = [
  'objectifs_atteints',
  'reorientation',
  'demenagement',
  'fin_demande',
  'perte_contact',
  'autre',
] as const;
export type MotifCloture = ValeurDe<typeof MOTIFS_CLOTURE>;

export const LIBELLES_MOTIF_CLOTURE: Record<MotifCloture, string> = {
  objectifs_atteints: 'Objectifs atteints',
  reorientation: 'Réorientation vers un organisme spécialisé',
  demenagement: 'Déménagement',
  fin_demande: 'Fin de la demande',
  perte_contact: 'Perte de contact',
  autre: 'Autre',
};

// ---------------------------------------------------------------------------
// Sous-collections du dossier
// ---------------------------------------------------------------------------

export const ROLES_CONTACT = ['urgence', 'proche', 'tuteur', 'curateur', 'autre'] as const;
export type RoleContact = ValeurDe<typeof ROLES_CONTACT>;

export const LIBELLES_ROLE_CONTACT: Record<RoleContact, string> = {
  urgence: "Personne à prévenir en cas d'urgence",
  proche: 'Proche',
  tuteur: 'Tuteur ou tutrice',
  curateur: 'Curateur ou curatrice',
  autre: 'Autre',
};

export const LIENS_FOYER = ['enfant', 'conjoint', 'parent', 'fratrie', 'autre'] as const;
export type LienFoyer = ValeurDe<typeof LIENS_FOYER>;

export const LIBELLES_LIEN_FOYER: Record<LienFoyer, string> = {
  enfant: 'Enfant',
  conjoint: 'Conjoint·e',
  parent: 'Parent',
  fratrie: 'Frère ou sœur',
  autre: 'Autre',
};

export const MODES_CONSENTEMENT = ['signature_electronique', 'papier_televerse', 'verbal_consigne'] as const;
export type ModeConsentement = ValeurDe<typeof MODES_CONSENTEMENT>;

export const LIBELLES_MODE_CONSENTEMENT: Record<ModeConsentement, string> = {
  signature_electronique: 'Signature électronique',
  papier_televerse: 'Formulaire papier signé (téléversé)',
  verbal_consigne: 'Consentement verbal consigné',
};

export const TYPES_EVALUATION = ['initiale', 'bilan', 'finale'] as const;
export type TypeEvaluation = ValeurDe<typeof TYPES_EVALUATION>;

export const LIBELLES_TYPE_EVALUATION: Record<TypeEvaluation, string> = {
  initiale: 'Évaluation initiale',
  bilan: "Bilan d'évolution",
  finale: 'Évaluation finale',
};

export const INDICATEURS = [
  'stabiliteResidentielle',
  'autonomieFinanciere',
  'insertion',
  'bienEtre',
] as const;
export type Indicateur = ValeurDe<typeof INDICATEURS>;

export const LIBELLES_INDICATEUR: Record<Indicateur, string> = {
  stabiliteResidentielle: 'Stabilité résidentielle',
  autonomieFinanciere: 'Autonomie financière',
  insertion: 'Insertion',
  bienEtre: 'Bien-être',
};

/** Échelle 1 à 5 des indicateurs d'évolution. */
export const ECHELLE_INDICATEUR = [1, 2, 3, 4, 5] as const;
export type NiveauIndicateur = ValeurDe<typeof ECHELLE_INDICATEUR>;

export const LIBELLES_ECHELLE_INDICATEUR: Record<NiveauIndicateur, string> = {
  1: 'Très précaire',
  2: 'Précaire',
  3: 'Intermédiaire',
  4: 'Plutôt stable',
  5: 'Stable / autonome',
};

export const TYPES_HISTORIQUE = ['accompagnement', 'demarche'] as const;
export type TypeHistorique = ValeurDe<typeof TYPES_HISTORIQUE>;

export const LIBELLES_TYPE_HISTORIQUE: Record<TypeHistorique, string> = {
  accompagnement: 'Accompagnement antérieur ou en cours',
  demarche: 'Démarche administrative',
};

export const STATUTS_HISTORIQUE = ['en_cours', 'termine', 'en_attente', 'refuse', 'inconnu'] as const;
export type StatutHistorique = ValeurDe<typeof STATUTS_HISTORIQUE>;

export const LIBELLES_STATUT_HISTORIQUE: Record<StatutHistorique, string> = {
  en_cours: 'En cours',
  termine: 'Terminé',
  en_attente: "En attente (liste d'attente)",
  refuse: 'Refusé',
  inconnu: 'Inconnu',
};

export const CATEGORIES_DOCUMENT = [
  'identite',
  'domicile',
  'ressources',
  'sante',
  'decision_administrative',
  'consentement',
  'autre',
] as const;
export type CategorieDocument = ValeurDe<typeof CATEGORIES_DOCUMENT>;

export const LIBELLES_CATEGORIE_DOCUMENT: Record<CategorieDocument, string> = {
  identite: 'Identité',
  domicile: 'Justificatif de domicile',
  ressources: 'Ressources et revenus',
  sante: 'Santé',
  decision_administrative: 'Décision administrative',
  consentement: 'Consentement',
  autre: 'Autre',
};

export const SENSIBILITES_DOCUMENT = ['administratif', 'sensible'] as const;
export type SensibiliteDocument = ValeurDe<typeof SENSIBILITES_DOCUMENT>;

export const LIBELLES_SENSIBILITE_DOCUMENT: Record<SensibiliteDocument, string> = {
  administratif: 'Administratif',
  sensible: 'Sensible',
};

/** Correspondance catégorie → sensibilité (identité, domicile, consentement → administratif ; le reste → sensible). */
export const SENSIBILITE_PAR_CATEGORIE: Record<CategorieDocument, SensibiliteDocument> = {
  identite: 'administratif',
  domicile: 'administratif',
  consentement: 'administratif',
  ressources: 'sensible',
  sante: 'sensible',
  decision_administrative: 'sensible',
  autre: 'sensible',
};

export const STATUTS_DOCUMENT = ['demande', 'depose', 'valide', 'refuse'] as const;
export type StatutDocument = ValeurDe<typeof STATUTS_DOCUMENT>;

export const LIBELLES_STATUT_DOCUMENT: Record<StatutDocument, string> = {
  demande: 'Demandé',
  depose: 'Déposé',
  valide: 'Validé',
  refuse: 'Refusé',
};

export const ORIGINES_DOCUMENT = ['equipe', 'portail'] as const;
export type OrigineDocument = ValeurDe<typeof ORIGINES_DOCUMENT>;

export const LIBELLES_ORIGINE_DOCUMENT: Record<OrigineDocument, string> = {
  equipe: 'Équipe',
  portail: 'Portail (personne accompagnée)',
};

export const MODALITES_NOTE = [
  'entretien',
  'appel',
  'visite_domicile',
  'intervention_rue',
  'partenaire',
  'courriel',
  'accompagnement',
  'autre',
] as const;
export type ModaliteNote = ValeurDe<typeof MODALITES_NOTE>;

export const LIBELLES_MODALITE_NOTE: Record<ModaliteNote, string> = {
  entretien: 'Entretien individuel',
  appel: 'Appel téléphonique',
  visite_domicile: 'Visite à domicile',
  intervention_rue: 'Intervention de rue',
  partenaire: 'Échange avec un partenaire',
  courriel: 'Courriel',
  accompagnement: 'Accompagnement physique',
  autre: 'Autre',
};

export const CONFIDENTIALITES_NOTE = ['equipe', 'confidentielle'] as const;
export type ConfidentialiteNote = ValeurDe<typeof CONFIDENTIALITES_NOTE>;

export const LIBELLES_CONFIDENTIALITE_NOTE: Record<ConfidentialiteNote, string> = {
  equipe: "Note d'équipe",
  confidentielle: 'Note confidentielle (cercle restreint)',
};

/** Délai pendant lequel l'auteur peut modifier sa note (heures). */
export const DELAI_MODIFICATION_NOTE_HEURES = 24;

/**
 * Taille maximale de l'équipe posée À LA CRÉATION d'un dossier (référent compris) : chaque membre est vérifié
 * par un get() dans les règles Firestore, dont le budget de 1000 expressions par requête borne ce nombre.
 * Les membres suivants s'ajoutent ensuite un par écriture (arrayUnion).
 */
export const MAX_EQUIPE_INITIALE = 3;

export const HORIZONS_OBJECTIF = ['court', 'moyen', 'long'] as const;
export type HorizonObjectif = ValeurDe<typeof HORIZONS_OBJECTIF>;

export const LIBELLES_HORIZON_OBJECTIF: Record<HorizonObjectif, string> = {
  court: 'Court terme',
  moyen: 'Moyen terme',
  long: 'Long terme',
};

export const STATUTS_OBJECTIF = ['actif', 'atteint', 'abandonne'] as const;
export type StatutObjectif = ValeurDe<typeof STATUTS_OBJECTIF>;

export const LIBELLES_STATUT_OBJECTIF: Record<StatutObjectif, string> = {
  actif: 'En cours',
  atteint: 'Atteint',
  abandonne: 'Abandonné',
};

export const TYPES_RESPONSABLE_ETAPE = ['intervenant', 'beneficiaire', 'partenaire', 'benevole'] as const;
export type TypeResponsableEtape = ValeurDe<typeof TYPES_RESPONSABLE_ETAPE>;

export const LIBELLES_TYPE_RESPONSABLE_ETAPE: Record<TypeResponsableEtape, string> = {
  intervenant: 'Intervenant·e',
  beneficiaire: 'Personne accompagnée',
  partenaire: 'Partenaire',
  benevole: 'Bénévole',
};

export const STATUTS_ETAPE = ['a_planifier', 'en_cours', 'en_attente_tiers', 'atteint', 'reporte'] as const;
export type StatutEtape = ValeurDe<typeof STATUTS_ETAPE>;

export const LIBELLES_STATUT_ETAPE: Record<StatutEtape, string> = {
  a_planifier: 'À planifier',
  en_cours: 'En cours',
  en_attente_tiers: "En attente d'un tiers",
  atteint: 'Atteint',
  reporte: 'Reporté',
};

export const STATUTS_ORIENTATION = [
  'envoyee',
  'contact_effectue',
  'acceptee',
  'liste_attente',
  'refusee',
] as const;
export type StatutOrientation = ValeurDe<typeof STATUTS_ORIENTATION>;

export const LIBELLES_STATUT_ORIENTATION: Record<StatutOrientation, string> = {
  envoyee: 'Envoyée',
  contact_effectue: 'Prise de contact effectuée',
  acceptee: 'Acceptée',
  liste_attente: "Liste d'attente",
  refusee: 'Refusée',
};

export const ROLES_AUTEUR_MESSAGE = ['beneficiaire', 'personnel'] as const;
export type RoleAuteurMessage = ValeurDe<typeof ROLES_AUTEUR_MESSAGE>;

// ---------------------------------------------------------------------------
// Agenda
// ---------------------------------------------------------------------------

export const TYPES_RDV = ['individuel', 'collectif'] as const;
export type TypeRendezVous = ValeurDe<typeof TYPES_RDV>;

export const LIBELLES_TYPE_RDV: Record<TypeRendezVous, string> = {
  individuel: 'Individuel',
  collectif: 'Collectif',
};

export const CATEGORIES_RDV = [
  'accueil',
  'evaluation',
  'suivi',
  'atelier',
  'accompagnement',
  'autre',
] as const;
export type CategorieRendezVous = ValeurDe<typeof CATEGORIES_RDV>;

export const LIBELLES_CATEGORIE_RDV: Record<CategorieRendezVous, string> = {
  accueil: 'Accueil',
  evaluation: 'Évaluation',
  suivi: 'Suivi',
  atelier: 'Atelier collectif',
  accompagnement: 'Accompagnement',
  autre: 'Autre',
};

export const TYPES_LIEU_RDV = ['salle', 'domicile', 'exterieur', 'telephone', 'visio'] as const;
export type TypeLieuRendezVous = ValeurDe<typeof TYPES_LIEU_RDV>;

export const LIBELLES_TYPE_LIEU_RDV: Record<TypeLieuRendezVous, string> = {
  salle: 'Salle (dans nos locaux)',
  domicile: 'À domicile',
  exterieur: 'À l’extérieur',
  telephone: 'Par téléphone',
  visio: 'En visioconférence',
};

export const STATUTS_RDV = ['planifie', 'confirme', 'realise', 'manque', 'annule'] as const;
export type StatutRendezVous = ValeurDe<typeof STATUTS_RDV>;

export const LIBELLES_STATUT_RDV: Record<StatutRendezVous, string> = {
  planifie: 'Planifié',
  confirme: 'Confirmé',
  realise: 'Réalisé',
  manque: 'Manqué',
  annule: 'Annulé',
};

export const CATEGORIES_CRENEAU = ['accueil', 'evaluation', 'suivi'] as const;
export type CategorieCreneau = ValeurDe<typeof CATEGORIES_CRENEAU>;

export const LIBELLES_CATEGORIE_CRENEAU: Record<CategorieCreneau, string> = {
  accueil: 'Accueil',
  evaluation: 'Évaluation',
  suivi: 'Suivi',
};

export const STATUTS_CRENEAU = ['libre', 'reserve', 'annule'] as const;
export type StatutCreneau = ValeurDe<typeof STATUTS_CRENEAU>;

export const LIBELLES_STATUT_CRENEAU: Record<StatutCreneau, string> = {
  libre: 'Libre',
  reserve: 'Réservé',
  annule: 'Annulé',
};

// ---------------------------------------------------------------------------
// Partenaires, tâches, notifications
// ---------------------------------------------------------------------------

export const CATEGORIES_PARTENAIRE = [
  'hebergement',
  'sante_mentale',
  'aide_juridique',
  'banque_alimentaire',
  'emploi',
  'sante',
  'famille',
  'autre',
] as const;
export type CategoriePartenaire = ValeurDe<typeof CATEGORIES_PARTENAIRE>;

export const LIBELLES_CATEGORIE_PARTENAIRE: Record<CategoriePartenaire, string> = {
  hebergement: 'Hébergement',
  sante_mentale: 'Santé mentale',
  aide_juridique: 'Aide juridique',
  banque_alimentaire: 'Banque alimentaire',
  emploi: 'Emploi',
  sante: 'Santé',
  famille: 'Famille',
  autre: 'Autre',
};

export const TYPES_TACHE = ['tache', 'mission_benevole'] as const;
export type TypeTache = ValeurDe<typeof TYPES_TACHE>;

export const LIBELLES_TYPE_TACHE: Record<TypeTache, string> = {
  tache: 'Tâche',
  mission_benevole: 'Mission bénévole',
};

export const CATEGORIES_TACHE = [
  'distribution',
  'accompagnement',
  'atelier',
  'administratif',
  'autre',
] as const;
export type CategorieTache = ValeurDe<typeof CATEGORIES_TACHE>;

export const LIBELLES_CATEGORIE_TACHE: Record<CategorieTache, string> = {
  distribution: 'Distribution',
  accompagnement: 'Accompagnement',
  atelier: 'Atelier',
  administratif: 'Administratif',
  autre: 'Autre',
};

export const STATUTS_TACHE = ['a_faire', 'en_cours', 'terminee', 'annulee'] as const;
export type StatutTache = ValeurDe<typeof STATUTS_TACHE>;

export const LIBELLES_STATUT_TACHE: Record<StatutTache, string> = {
  a_faire: 'À faire',
  en_cours: 'En cours',
  terminee: 'Terminée',
  annulee: 'Annulée',
};

export const TYPES_NOTIFICATION = [
  'inactivite',
  'rdv_manque',
  'echeance_document',
  'pre_dossier',
  'message',
  'tache',
  'rappel_rdv',
  'consentement',
  'systeme',
] as const;
export type TypeNotification = ValeurDe<typeof TYPES_NOTIFICATION>;

export const LIBELLES_TYPE_NOTIFICATION: Record<TypeNotification, string> = {
  inactivite: 'Dossier inactif',
  rdv_manque: 'Rendez-vous manqué',
  echeance_document: 'Échéance de document',
  pre_dossier: 'Pré-dossier à valider',
  message: 'Nouveau message',
  tache: 'Tâche',
  rappel_rdv: 'Rappel de rendez-vous',
  consentement: 'Consentement',
  systeme: 'Système',
};

// ---------------------------------------------------------------------------
// Audit, courriels
// ---------------------------------------------------------------------------

export const ACTIONS_AUDIT = [
  'connexion',
  'lecture',
  'creation',
  'modification',
  'suppression',
  'export',
  'telechargement',
  'permission',
  'configuration',
  'ari',
  'effacement',
] as const;
export type ActionAudit = ValeurDe<typeof ACTIONS_AUDIT>;

export const LIBELLES_ACTION_AUDIT: Record<ActionAudit, string> = {
  connexion: 'Connexion',
  lecture: 'Consultation',
  creation: 'Création',
  modification: 'Modification',
  suppression: 'Suppression',
  export: 'Export',
  telechargement: 'Téléchargement',
  permission: 'Modification de rôle ou de permissions',
  configuration: 'Configuration',
  ari: 'Utilisation d’Ari',
  effacement: 'Effacement définitif',
};

export const SOURCES_AUDIT = ['client', 'serveur'] as const;
export type SourceAudit = ValeurDe<typeof SOURCES_AUDIT>;

export const STATUTS_COURRIEL = ['envoye', 'echec', 'non_envoye'] as const;
export type StatutCourriel = ValeurDe<typeof STATUTS_COURRIEL>;

export const LIBELLES_STATUT_COURRIEL: Record<StatutCourriel, string> = {
  envoye: 'Envoyé',
  echec: 'Échec',
  non_envoye: 'Non envoyé (service de courriel non configuré)',
};

// ---------------------------------------------------------------------------
// Portail bénéficiaire
// ---------------------------------------------------------------------------

export const MODULES_PORTAIL = [
  'autoInscription',
  'priseRdv',
  'depotPieces',
  'planPartage',
  'messagerie',
  'ari',
] as const;
export type ModulePortail = ValeurDe<typeof MODULES_PORTAIL>;

export const LIBELLES_MODULE_PORTAIL: Record<ModulePortail, string> = {
  autoInscription: 'Auto-création de dossier (pré-demande en ligne)',
  priseRdv: 'Prise de rendez-vous en autonomie',
  depotPieces: 'Dépôt de pièces justificatives',
  planPartage: "Consultation du plan d'action partagé",
  messagerie: "Messagerie avec l'intervenant·e référent·e",
  ari: 'Assistante Ari',
};

// ---------------------------------------------------------------------------
// Ari
// ---------------------------------------------------------------------------

export const FOURNISSEURS_ARI = ['workers-ai', 'gemini', 'anthropic', 'aucun'] as const;
export type FournisseurAri = ValeurDe<typeof FOURNISSEURS_ARI>;

export const LIBELLES_FOURNISSEUR_ARI: Record<FournisseurAri, string> = {
  'workers-ai': 'Cloudflare Workers AI (gratuit)',
  gemini: 'Google Gemini',
  anthropic: 'Anthropic Claude',
  aucun: 'Aucun (Ari désactivée)',
};

export const AUDIENCES_ARI = ['beneficiaires', 'intervenants', 'administration', 'benevoles'] as const;
export type AudienceAri = ValeurDe<typeof AUDIENCES_ARI>;

export const LIBELLES_AUDIENCE_ARI: Record<AudienceAri, string> = {
  beneficiaires: 'Personnes accompagnées (portail)',
  intervenants: 'Intervenant·e·s',
  administration: 'Administration et coordination',
  benevoles: 'Bénévoles et accueil',
};

/** Audience Ari d'un rôle (le super administrateur relève de l'administration). */
export const AUDIENCE_ARI_PAR_ROLE: Record<Role, AudienceAri> = {
  superadmin: 'administration',
  admin: 'administration',
  intervenant: 'intervenants',
  accueil: 'benevoles',
  benevole: 'benevoles',
  beneficiaire: 'beneficiaires',
};

export const FONCTIONS_ARI = {
  beneficiaires: [
    'comprendre_parcours',
    'preparer_rdv',
    'pieces_a_fournir',
    'rediger_message',
    'question_libre',
  ],
  intervenants: [
    'synthese_dossier',
    'structurer_note',
    'suggerer_plan',
    'fiche_liaison',
    'partenaires_pertinents',
    'preparer_entretien',
    'traduire',
    'question_libre',
  ],
  administration: ['commenter_statistiques', 'bilan_activite', 'aide_parametrage', 'question_libre'],
  benevoles: ['aide_mission', 'question_libre'],
} as const satisfies Record<AudienceAri, readonly string[]>;

export type FonctionAri = (typeof FONCTIONS_ARI)[AudienceAri][number];

/** Liste à plat (sans doublon) de toutes les fonctions Ari. */
export const TOUTES_FONCTIONS_ARI = [
  'comprendre_parcours',
  'preparer_rdv',
  'pieces_a_fournir',
  'rediger_message',
  'synthese_dossier',
  'structurer_note',
  'suggerer_plan',
  'fiche_liaison',
  'partenaires_pertinents',
  'preparer_entretien',
  'traduire',
  'commenter_statistiques',
  'bilan_activite',
  'aide_parametrage',
  'aide_mission',
  'question_libre',
] as const satisfies readonly FonctionAri[];

export const LIBELLES_FONCTION_ARI: Record<FonctionAri, string> = {
  comprendre_parcours: 'Comprendre mon parcours et mes prochaines étapes',
  preparer_rdv: 'Préparer un rendez-vous',
  pieces_a_fournir: 'Savoir quelles pièces fournir',
  rediger_message: 'Rédiger un message à mon intervenant·e',
  synthese_dossier: 'Synthèse du dossier',
  structurer_note: 'Structurer une note à partir de points dictés',
  suggerer_plan: "Suggérer des objectifs et des étapes à partir de l'évaluation",
  fiche_liaison: 'Brouillon de fiche de liaison',
  partenaires_pertinents: "Partenaires pertinents de l'annuaire",
  preparer_entretien: 'Préparer un entretien',
  traduire: 'Traduire un message',
  commenter_statistiques: 'Lecture commentée des statistiques',
  bilan_activite: "Brouillon de bilan d'activité",
  aide_parametrage: 'Aide au paramétrage (« que voit ce profil ? »)',
  aide_mission: 'Aide pratique sur la mission ou la procédure',
  question_libre: 'Question libre',
};

/** Ressources d'urgence affichées immédiatement en cas de détresse (indépendamment du modèle). */
export const RESSOURCES_URGENCE = [
  { numero: '911', libelle: 'Urgence (police, ambulance, pompiers)' },
  { numero: '988', libelle: 'Ligne d’aide en cas de crise de suicide (appel ou texto, 24 h/24)' },
  { numero: '811', libelle: 'Info-Santé et Info-Social (Québec, 24 h/24)' },
  { numero: '211', libelle: 'Ressources communautaires et sociales de votre région' },
] as const;

// ---------------------------------------------------------------------------
// Permissions granulaires (valeurs par défaut et préréglages)
// ---------------------------------------------------------------------------

/** Niveau maximal de chaque permission numérique. */
export const PERMISSIONS_NIVEAU_MAX = {
  dossiers: 2,
  notes: 3,
  plans: 3,
  assignations: 2,
  statistiques: 3,
} as const;

export const PERMISSIONS_AUCUNES = {
  dossiers: 0,
  notes: 0,
  plans: 0,
  assignations: 0,
  statistiques: 0,
  basculePortail: false,
} as const;

export const PERMISSIONS_MAXIMALES = {
  dossiers: 2,
  notes: 3,
  plans: 3,
  assignations: 2,
  statistiques: 3,
  basculePortail: true,
} as const;

export const PRESETS_PERMISSIONS = [
  {
    id: 'coordination',
    libelle: 'Coordination (droits étendus)',
    description:
      'Dossier complet de A à Z, notes d’équipe en lecture et écriture, plans d’action, attribution des dossiers et orientations, statistiques et exports complets.',
    permissions: {
      dossiers: 2,
      notes: 2,
      plans: 2,
      assignations: 2,
      statistiques: 3,
      basculePortail: false,
    },
  },
  {
    id: 'logistique_pole',
    libelle: 'Logistique / pôle (droits restreints)',
    description:
      'Fiche administrative seule, aucune note, plan en lecture seule, tâches ponctuelles de son pôle, indicateurs de son pôle.',
    permissions: {
      dossiers: 1,
      notes: 0,
      plans: 1,
      assignations: 1,
      statistiques: 1,
      basculePortail: false,
    },
  },
] as const;

// ---------------------------------------------------------------------------
// Configuration : valeurs par défaut des documents `config/*`
// ---------------------------------------------------------------------------

export const DEFAUT_CONFIG_PORTAIL = {
  modules: {
    autoInscription: { actif: false, domaines: [] as Domaine[], quotaMensuel: null as number | null },
    priseRdv: { actif: true },
    depotPieces: { actif: true },
    planPartage: { actif: true },
    messagerie: { actif: true },
    ari: { actif: true },
  },
};

export const DEFAUT_CONFIG_SECURITE = {
  mfaObligatoire: true,
  partageEquipeBase: true,
  verrouillageInactiviteMin: 30,
  inactiviteAlerteJours: 30,
  rappelsHeures: [48, 24],
  alerteExpirationJours: [30, 7],
  conservationAnnees: 5,
};

export const VERSION_CONSENTEMENT_DEFAUT = '1.0';

export const TEXTE_CONSENTEMENT_DEFAUT = `Consentement à la collecte, à l'utilisation et à la communication de renseignements personnels

1. Pourquoi nous recueillons vos renseignements
L'organisme recueille les renseignements nécessaires pour vous accueillir, évaluer votre situation, vous accompagner dans vos démarches (logement, alimentation, finances et droits, emploi et formation, santé et soutien psychosocial), planifier vos rendez-vous et assurer le suivi de votre dossier. Des statistiques strictement anonymes peuvent aussi être produites pour rendre compte de nos activités.

2. Qui peut consulter vos renseignements
Seuls les membres du personnel qui en ont besoin pour vous accompagner y ont accès, selon leur rôle. Avec votre accord, vos renseignements peuvent être partagés au sein de l'équipe pluridisciplinaire de l'organisme. Ils ne sont communiqués à un organisme partenaire (par exemple une ressource d'hébergement ou d'aide juridique) que si vous l'avez autorisé, et seulement dans la mesure nécessaire à votre orientation.

3. Conservation et sécurité
Vos renseignements sont conservés de façon sécurisée, au Canada, pendant la durée de votre accompagnement puis pendant la durée de conservation prévue par l'organisme, après quoi ils sont détruits ou anonymisés. Tout accès à votre dossier est journalisé.

4. Vos droits
Vous pouvez en tout temps demander à consulter les renseignements vous concernant, en obtenir une copie, demander qu'ils soient rectifiés s'ils sont inexacts, incomplets ou équivoques, et demander leur suppression lorsque la loi le permet. Vous pouvez aussi modifier ou retirer votre consentement en tout temps, sans que cela n'affecte les services auxquels vous avez droit ; le retrait vaut pour l'avenir.

5. Nous joindre
Pour exercer vos droits ou pour toute question, adressez-vous à votre intervenant·e ou à la personne responsable de la protection des renseignements personnels de l'organisme.

En donnant votre consentement, vous confirmez avoir compris ces informations et vous indiquez vos choix de partage ci-dessous.`;

export const DEFAUT_CONFIG_ORGANISME = {
  nom: 'Votre organisme',
  fuseauHoraire: 'America/Toronto',
  mentionsConsentement: TEXTE_CONSENTEMENT_DEFAUT,
  versionConsentement: VERSION_CONSENTEMENT_DEFAUT,
};

export const DEFAUT_CONFIG_ARI = {
  actif: false,
  fournisseur: 'workers-ai' as FournisseurAri,
  audiences: { beneficiaires: false, intervenants: true, administration: true, benevoles: false },
  contexteDossier: false,
  quotaJournalierParUtilisateur: 50,
};

// ---------------------------------------------------------------------------
// Divers
// ---------------------------------------------------------------------------

export const FUSEAU_HORAIRE_DEFAUT = 'America/Toronto';

/** Alphabet du suffixe des numéros de dossier (sans 0/O, 1/I/L). */
export const ALPHABET_NUMERO_DOSSIER = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/** Taille maximale d'une image de signature (data URL PNG), en octets. */
export const TAILLE_MAX_SIGNATURE_OCTETS = 150 * 1024;

/** Seuil de masquage des petits effectifs dans les exports statistiques. */
export const SEUIL_PETITS_EFFECTIFS = 5;
