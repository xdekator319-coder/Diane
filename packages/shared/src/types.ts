/**
 * Types utilitaires et types d'entités inférés des schémas zod (docs/ARCHITECTURE.md §4).
 * Aucun import Firebase : les horodatages sont typés structurellement (`Horodatage`),
 * ce qui est compatible avec `Timestamp` du SDK client comme avec les valeurs REST décodées.
 */
import type { z } from 'zod';
import type * as s from './schemas';

/** Horodatage agnostique, structurellement compatible avec `firebase/firestore` `Timestamp`. */
export interface Horodatage {
  readonly seconds: number;
  readonly nanoseconds: number;
}

/** Document Firestore accompagné de son identifiant. */
export type AvecId<T> = T & { id: string };

/** Date civile au format `AAAA-MM-JJ`. */
export type DateCivile = string;

// --- Utilisateurs et configuration -----------------------------------------
export type Permissions = z.infer<typeof s.permissionsSchema>;
export type Utilisateur = z.infer<typeof s.utilisateurSchema>;
export type MembreEquipe = z.infer<typeof s.membreEquipeSchema>;
export type ConfigPortail = z.infer<typeof s.configPortailSchema>;
export type ConfigPortailSaisie = z.infer<typeof s.configPortailSaisieSchema>;
export type ConfigSecurite = z.infer<typeof s.configSecuriteSchema>;
export type ConfigSecuriteSaisie = z.infer<typeof s.configSecuriteSaisieSchema>;
export type ConfigOrganisme = z.infer<typeof s.configOrganismeSchema>;
export type ConfigOrganismeSaisie = z.infer<typeof s.configOrganismeSaisieSchema>;
export type ConfigAri = z.infer<typeof s.configAriSchema>;
export type ConfigAriSaisie = z.infer<typeof s.configAriSaisieSchema>;

// --- Dossier ----------------------------------------------------------------
export type Telephone = z.infer<typeof s.telephoneSchema>;
export type Adresse = z.infer<typeof s.adresseSchema>;
export type Identite = z.infer<typeof s.identiteSchema>;
export type Coordonnees = z.infer<typeof s.coordonneesSchema>;
export type ConsentementResume = z.infer<typeof s.consentementResumeSchema>;
export type Cloture = z.infer<typeof s.clotureSchema>;
export type ClotureSaisie = z.infer<typeof s.clotureSaisieSchema>;
export type ClotureArchivee = z.infer<typeof s.clotureArchiveeSchema>;
export type Dossier = z.infer<typeof s.dossierSchema>;
export type DossierSaisie = z.infer<typeof s.dossierSaisieSchema>;
export type DossierAvecId = AvecId<Dossier>;

export type ContactDossier = z.infer<typeof s.contactSchema>;
export type ContactDossierSaisie = z.infer<typeof s.contactSaisieSchema>;
export type MembreFoyer = z.infer<typeof s.membreFoyerSchema>;
export type MembreFoyerSaisie = z.infer<typeof s.membreFoyerSaisieSchema>;
export type Consentement = z.infer<typeof s.consentementSchema>;
export type ConsentementSaisie = z.infer<typeof s.consentementSaisieSchema>;
export type EvaluationDomaine = z.infer<typeof s.evaluationDomaineSchema>;
export type Indicateurs = z.infer<typeof s.indicateursSchema>;
export type Evaluation = z.infer<typeof s.evaluationSchema>;
export type EvaluationSaisie = z.infer<typeof s.evaluationSaisieSchema>;
export type Historique = z.infer<typeof s.historiqueSchema>;
export type HistoriqueSaisie = z.infer<typeof s.historiqueSaisieSchema>;
export type FichierMeta = z.infer<typeof s.fichierMetaSchema>;
export type DocumentDossier = z.infer<typeof s.documentSchema>;
export type DocumentDossierSaisie = z.infer<typeof s.documentSaisieSchema>;
export type Note = z.infer<typeof s.noteSchema>;
export type NoteSaisie = z.infer<typeof s.noteSaisieSchema>;
export type Objectif = z.infer<typeof s.objectifSchema>;
export type ObjectifSaisie = z.infer<typeof s.objectifSaisieSchema>;
export type Etape = z.infer<typeof s.etapeSchema>;
export type EtapeSaisie = z.infer<typeof s.etapeSaisieSchema>;
export type PlanRevision = z.infer<typeof s.planRevisionSchema>;
export type Orientation = z.infer<typeof s.orientationSchema>;
export type OrientationSaisie = z.infer<typeof s.orientationSaisieSchema>;
export type Message = z.infer<typeof s.messageSchema>;
export type MessageSaisie = z.infer<typeof s.messageSaisieSchema>;
export type ControleDoublons = z.infer<typeof s.controleDoublonsSchema>;
export type ConfirmationAdressePortail = z.infer<typeof s.confirmationAdressePortailSchema>;

// --- Collections de premier niveau -----------------------------------------
export type LieuRendezVous = z.infer<typeof s.lieuRendezVousSchema>;
export type RendezVous = z.infer<typeof s.rendezVousSchema>;
export type RendezVousSaisie = z.infer<typeof s.rendezVousSaisieSchema>;
export type Creneau = z.infer<typeof s.creneauSchema>;
export type CreneauSaisie = z.infer<typeof s.creneauSaisieSchema>;
export type Salle = z.infer<typeof s.salleSchema>;
export type SalleSaisie = z.infer<typeof s.salleSaisieSchema>;
export type Partenaire = z.infer<typeof s.partenaireSchema>;
export type PartenaireSaisie = z.infer<typeof s.partenaireSaisieSchema>;
export type Tache = z.infer<typeof s.tacheSchema>;
export type TacheSaisie = z.infer<typeof s.tacheSaisieSchema>;
export type Notification = z.infer<typeof s.notificationSchema>;
export type NotificationSaisie = z.infer<typeof s.notificationSaisieSchema>;
export type EntreeAudit = z.infer<typeof s.auditSchema>;
export type EntreeAuditSaisie = z.infer<typeof s.auditSaisieSchema>;
export type Courriel = z.infer<typeof s.courrielSchema>;

export type RendezVousAvecId = AvecId<RendezVous>;
export type TacheAvecId = AvecId<Tache>;
export type PartenaireAvecId = AvecId<Partenaire>;
export type NoteAvecId = AvecId<Note>;
export type DocumentDossierAvecId = AvecId<DocumentDossier>;
