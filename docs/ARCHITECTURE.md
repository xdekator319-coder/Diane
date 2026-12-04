# Diane — Architecture et contrat technique

> Document de référence pour tout développement. Le cahier des charges fonctionnel est
> `docs/Cahier des charges — Application de gestion de dossiers sociaux.md`.
> En cas de conflit entre du code et ce document, **ce document fait foi** (ou doit être mis à jour dans le même commit).

## 1. Décisions structurantes

| Sujet | Décision | Justification |
| :-- | :-- | :-- |
| Hébergement | **Cloudflare Workers** (assets statiques + API), au lieu de Vercel | Compte connecté par le porteur de projet ; 0 $, pas de mise en veille ; liaison R2 native (aucune clé S3) ; tâches planifiées (cron) gratuites pour les rappels. |
| Frontend | Next.js (App Router) en **export statique** (`output: 'export'`), React, TypeScript strict, Tailwind CSS, shadcn/ui, PWA (service worker Workbox) | Une PWA hors-ligne est par nature rendue côté client ; l'export statique est pré-caché intégralement et servi gratuitement. Pas de SSR. |
| Routes dynamiques | **Paramètres de requête** (`/dossiers/fiche?id=…`), jamais de segment dynamique `[id]` | Contrainte de l'export statique. |
| Auth | Firebase Authentication **avec Identity Platform** (palier Spark, 3 000 UAJ) : courriel + mot de passe, **2FA TOTP** natif | Le TOTP exige Identity Platform ; gratuit. L'inscription côté client est **désactivée** au niveau du projet : tout compte est créé par l'API. |
| Rôles | Custom Claim `role` (posé par l'API) **et** document `utilisateurs/{uid}` (rôle, actif, permissions granulaires). Les règles exigent la concordance des deux. | Claims = infalsifiables et conformes au cahier des charges ; document = effet **temps réel** (révocation, permissions, désactivation). |
| Base de données | Cloud Firestore, région **northamerica-northeast1 (Montréal)**, cache persistant hors-ligne | Données de dossiers stockées au Canada (Montréal). Les autres services ne le sont pas : voir la ligne « Résidence » ci-dessous. |
| Fichiers | Cloudflare **R2** (`diane-documents`, indication de localisation Amérique du Nord Est — meilleur effort, sans garantie de pays), accès **uniquement via l'API** | Contrôle d'accès et journalisation côté serveur ; chiffrement au repos AES-256 natif R2. |
| Résidence | **Pas de résidence canadienne de bout en bout.** Firestore : Montréal. Firebase Authentication / Identity Platform : traitement aux États-Unis. Workers : exécution sur le réseau mondial de Cloudflare. R2 : Amérique du Nord, sans juridiction canadienne disponible. Resend et fournisseurs d'IA externes : hors Canada | Détail par sous-traitant et obligations (EFVP, Loi 25 art. 17) : [`VIE-PRIVEE.md`](VIE-PRIVEE.md) § 2. Toute nouvelle dépendance traitant des données doit y être ajoutée. |
| API | Worker **Hono** (`apps/api`), même origine que la PWA sous `/api/*` | Pas de CORS ; CSP stricte. Firestore/Identity Toolkit appelés en REST avec un compte de service (firebase-admin ne tourne pas sur Workers). |
| Courriel | Resend (adaptateur), activé seulement si le secret `RESEND_API_KEY` existe ; sinon les envois sont consignés « non envoyés » | Pas de compte Resend imposé pour démarrer. Les SMS ne sont pas inclus (payants) : interface `CanalNotification` prête. |
| IA « Ari » | Assistante intégrée, fournisseur interchangeable : `workers-ai` (défaut, gratuit), `gemini`, `anthropic` | Fournisseurs externes seulement après EFVP, jamais en palier gratuit réutilisant les données ; voir §9 et [`VIE-PRIVEE.md`](VIE-PRIVEE.md) § 5. |
| Langue | Interface en français (Canada). Identifiants de domaine en français sans accents (`dossiers`, `rendezVous`), code technique en anglais usuel. | Vocabulaire métier partagé avec le cahier des charges. |
| Licence | AGPL-3.0-or-later | Outil d'intérêt général : les améliorations hébergées restent ouvertes. |

Identifiants d'infrastructure (non secrets) : projet Firebase `diane-dossiers-sociaux` ; bucket R2 `diane-documents` ; Worker `diane`.

## 2. Structure du dépôt (npm workspaces)

```
package.json                 racine (workspaces, scripts globaux)
packages/shared/             @diane/shared — types, schémas zod, constantes, moteur de permissions, doublons, urgence (TS source, pas de build)
apps/web/                    @diane/web — PWA Next.js (export statique dans apps/web/out)
apps/api/                    @diane/api — Worker Cloudflare (Hono) + cron ; sert aussi apps/web/out
firebase/firestore.rules     règles de sécurité
firebase/firestore.indexes.json
firebase/tests/              tests des règles (émulateur)
firebase.json, .firebaserc
scripts/                     amorçage super admin, données de démonstration, sauvegarde/restauration chiffrées, utilitaires
docs/
```

`@diane/shared` est consommé en source : `transpilePackages` côté Next, bundling esbuild côté Worker.
Il ne doit dépendre que de `zod` (aucune dépendance Firebase, DOM ou Node).

## 3. Rôles et permissions

Rôles (`Role`) : `superadmin`, `admin`, `intervenant`, `accueil`, `benevole`, `beneficiaire`.
« Personnel » (`estPersonnel`) = tous sauf `beneficiaire`. Le 2FA est exigé pour tout le personnel
(vérifié dans les règles et l'API via `firebase.sign_in_second_factor == 'totp'`, sauf si `config/securite.mfaObligatoire == false`).
`/securite/activer-2fa/` sert aussi en libre-service à toute personne connectée : activation facultative (bénéficiaire, ou personnel
quand le 2FA n'est pas exigé) et remplacement du facteur après ré-authentification (mot de passe + code actuel). Facteur perdu :
réinitialisation par le super administrateur (Administration → Utilisateurs).

### 3.1 Permissions granulaires des administrateurs (`Permissions`)

Entiers croissants (comparables dans les règles Firestore) :

| Champ | Niveaux |
| :-- | :-- |
| `dossiers` | 0 désactivé · 1 fiche administrative seule · 2 dossier complet (évaluations, pièces sensibles, validation des pré-demandes, clôture) |
| `notes` | 0 masqué · 1 lecture notes d'équipe · 2 lecture/écriture notes d'équipe · 3 accès complet incluant les notes confidentielles |
| `plans` | 0 masqué · 1 lecture seule · 2 création/modification objectifs et étapes · 3 + validation des bilans d'évolution |
| `assignations` | 0 désactivé · 1 tâches ponctuelles (bénévoles, logistique de son pôle) · 2 attribution des dossiers, pilotage complet des suivis et orientations partenaires |
| `statistiques` | 0 masqué · 1 tableaux de bord de son périmètre (pôles) · 2 statistiques globales anonymisées · 3 exports complets (PDF, Excel/CSV) |
| `basculePortail` | booléen — délégation du basculement opérationnel (activer/désactiver) des modules du portail |

`poles: Domaine[]` = périmètre d'un administrateur restreint (tâches et statistiques de niveau 1).
Le `superadmin` possède implicitement tous les niveaux maximaux **et** l'administration système (non délégable).
Préréglages fournis : « Coordination (droits étendus) » = {2,2,2,2,3,false} ; « Logistique / pôle (droits restreints) » = {1,0,1,1,1,false}.

### 3.2 Matrice d'accès aux données (source unique pour les règles, l'API et l'UI)

« équipe » = `uid ∈ dossier.equipeIds` (le référent en fait toujours partie). « base » = lecteurs du document dossier.

| Donnée | Lecture | Écriture |
| :-- | :-- | :-- |
| `dossiers/{id}` (fiche de base) | superadmin ; admin `dossiers≥1` ; intervenant (tous, si `config/securite.partageEquipeBase`, sinon équipe) ; accueil ; bénéficiaire propriétaire | création : superadmin, admin `dossiers≥1`, intervenant, accueil. Mise à jour : superadmin, admin `dossiers≥1` (statut/clôture/référent : `dossiers≥2` ou `assignations≥2`), intervenant de l'équipe, accueil (identité, coordonnées, foyer, référent, validation pré-dossier uniquement). Jamais de suppression côté client. |
| `…/contacts`, `…/foyer` | base (personnel) ; bénéficiaire propriétaire (lecture) | rédacteurs de la fiche de base |
| `…/consentements` | base (personnel) ; bénéficiaire propriétaire | création par les rédacteurs de la fiche ; seule la révocation est modifiable ; pas de suppression |
| `…/evaluations`, `…/historique` | superadmin ; admin `dossiers≥2` ; intervenant équipe | idem lecture (bilans validés : admin `plans≥3`) |
| `…/documents` | `sensibilite=='administratif'` : base (personnel). `sensibilite=='sensible'` : superadmin, admin `dossiers≥2`, intervenant équipe. Bénéficiaire propriétaire : `visiblePortail==true` | personnel de la même classe ; bénéficiaire (module `depotPieces`) : création `origine=='portail'` |
| `…/notes` | `equipe` : superadmin, admin `notes≥1`, intervenant équipe. `confidentielle` : `uid ∈ cercle` (l'auteur y figure toujours), admin `notes==3`, superadmin | création : intervenant équipe, admin `notes≥2`, superadmin ; modification : auteur, dans les 24 h ; pas de suppression |
| `…/objectifs`, `…/etapes`, `…/planRevisions` | superadmin ; admin `plans≥1` ; intervenant équipe ; bénéficiaire propriétaire si `partageBeneficiaire==true` et module `planPartage` | admin `plans≥2`, intervenant équipe, superadmin |
| `…/orientations` | superadmin ; admin `assignations≥2` ou `dossiers≥2` ; intervenant équipe | idem |
| `…/messages` | intervenant équipe ; admin `dossiers≥2` ; superadmin ; bénéficiaire propriétaire (module `messagerie`) | création idem ; seul `luPar` est modifiable ; pas de suppression |
| `…/interne/{doc}` (contrôle doublons, etc.) | rédacteurs de la fiche de base (personnel) | API uniquement |
| `rendezVous/{id}` | superadmin, accueil, admin `dossiers≥1` : tout l'agenda ; autre admin : ceux où il intervient ; intervenant : ceux où il intervient, tous si `partageEquipeBase`, sinon ceux des dossiers de son équipe (les requêtes portent ce filtre) ; bénéficiaire : les siens, `visiblePortail==true` | superadmin, admin (`dossiers≥1` ou `assignations≥1`), intervenant, accueil. Bénéficiaire : via l'API (réservation) |
| `creneaux/{id}` | personnel (sauf bénévole) ; bénéficiaire si module `priseRdv` et `statut=='libre'` | personnel (sauf bénévole) ; réservation via l'API |
| `salles/{id}` | personnel (sauf bénévole) | superadmin, admin, accueil |
| `partenaires/{id}` | personnel (sauf bénévole) | superadmin, admin `assignations≥2`, intervenant |
| `taches/{id}` | `uid ∈ assigneIds` ; créateur ; superadmin ; admin `assignations≥1` ; | création : superadmin, admin `assignations≥1`, intervenant ; l'assigné ne modifie que `statut`, `commentaireAssigne`, `termineLe` |
| `notifications/{id}` | destinataire | création : personnel ou API ; destinataire : `lu`, suppression |
| `utilisateurs/{uid}` | soi-même ; superadmin | API uniquement |
| `equipe/{uid}` (profil public interne : nom, prénom, rôle, actif, pôles) | personnel ; bénéficiaire : son référent | API uniquement |
| `config/portail`, `config/organisme` | public | API uniquement |
| `config/securite`, `config/ari` | tout utilisateur connecté | API uniquement |
| `statistiques/global` | superadmin ; admin `statistiques≥2` | API uniquement |
| `statistiques/pole_{domaine}` | admin `statistiques≥1` dont `poles` contient le domaine ; niveaux ≥2 | API uniquement |
| `statistiques/intervenant_{uid}` | l'intervenant ; superadmin ; admin `statistiques≥2` | API uniquement |
| `audit/{id}` | superadmin | création seule (toute personne connectée, champs validés : `acteurId==uid`, `date==request.time`) ; **aucune** modification ni suppression |
| `courriels/{id}` (journal d'envoi) | superadmin | API uniquement |
| `mfaAide`, tout le reste | refusé | refusé |

Précisions issues des audits de décembre 2026 (détail et requêtes correspondantes : [`firebase/REQUETES.md`](../firebase/REQUETES.md)) :

- **Équipe** : un membre doit être un intervenant ou un administrateur actif. À la création, l'équipe compte 3 membres au plus ;
  ensuite, chaque écriture ajoute ou retire **un** membre (`arrayUnion` / `arrayRemove`), ce qui écarte les écrasements concurrents.
- **Dossier clos ou archivé** : figé ; seule la réouverture par un pilote le rend de nouveau modifiable.
- **`…/clotures/{id}`** : archive du motif, de la date et du bilan à chaque réouverture ; création seule, lecture comme les évaluations.
- **Créneau réservé en ligne** : l'annulation du rendez-vous par le personnel libère le créneau dans le même lot.
- **Notifications** : le destinataire doit être lié à l'émetteur selon le type ; liens internes seulement ; le bénévole n'en crée pas.
- **Champs réservés à l'API** (refusés aux clients) : `utilisateurs.jetonsValidesApres` et `origine`, `rendezVous.rappels.pourDebut`,
  `documents.alertesPour` ; `systeme/*` et `limites/*` n'ont aucun accès client.
- **Révocation** : un jeton dont `auth_time` précède `utilisateurs/{uid}.jetonsValidesApres` est refusé par l'API et par les règles.

Le bénévole n'accède **à aucun dossier** : uniquement à ses tâches (`taches`) qui portent les seules informations pratiques.

### 3.3 Capacités (moteur partagé)

`packages/shared/src/permissions.ts` expose `peut(acteur, capacite, contexte?)` où `acteur = {uid, role, actif, permissions?, poles?}`
et `contexte = {dossier?: {equipeIds, beneficiaireUid}, note?: {confidentialite, cercle, auteurId}, document?: {sensibilite}, tache?…}`.
Liste des capacités (type `Capacite`) :

```
dossier.lireBase  dossier.creer  dossier.modifierBase  dossier.piloter (statut, référent, clôture, validation pré-dossier)
dossier.lireSensible (évaluations, historique)  dossier.ecrireSensible
document.lire  document.ecrire
note.lire  note.ecrire
plan.lire  plan.ecrire  plan.validerBilan
orientation.lire  orientation.ecrire
message.lire  message.ecrire
agenda.lire  agenda.ecrire
partenaire.lire  partenaire.ecrire
tache.lire  tache.creer  tache.assignerDossiers
stats.perimetre  stats.global  stats.export
admin.utilisateurs  admin.config  admin.audit  admin.basculePortail  admin.effacement
portail.acces (bénéficiaire)  ari.utiliser
```

L'UI n'affiche que ce que `peut()` autorise ; les règles Firestore et l'API **revérifient toujours** (l'UI n'est pas une frontière de sécurité).

## 4. Modèle de données Firestore

Conventions : horodatages = `Timestamp` Firestore (`creeLe`, `modifieLe`) posés avec `serverTimestamp()` ; dates civiles = chaîne `AAAA-MM-JJ` ;
tout document métier porte `creeLe, creePar, modifieLe, modifiePar` (uid). Énumérations et libellés français dans `packages/shared/src/constantes.ts`.

```ts
type Domaine = 'social' | 'logement' | 'insertion' | 'aide_materielle' | 'psychosocial';
// libellés : Accompagnement social polyvalent · Logement et itinérance · Insertion socioprofessionnelle · Aide alimentaire et financière · Soutien psychosocial et familial
type DomaineEvaluation = 'logement' | 'alimentation' | 'finances_droits' | 'emploi_formation' | 'sante_psychosocial';
type Urgence = 'faible' | 'modere' | 'eleve' | 'critique';            // ordre croissant, URGENCE_RANG
type StatutDossier = 'pre_dossier' | 'actif' | 'en_attente' | 'clos' | 'archive' | 'refuse';

utilisateurs/{uid}: { courriel, nom, prenom, role, actif, permissions?: Permissions, poles?: Domaine[],
                      dossierId?: string /* bénéficiaire */, telephone?, creeLe, creePar, modifieLe, derniereConnexion? }
equipe/{uid}:       { nom, prenom, role, actif, poles?: Domaine[] }           // personnel uniquement

config/portail:   { modules: { autoInscription: {actif, domaines: Domaine[], quotaMensuel: number|null},
                               priseRdv: {actif}, depotPieces: {actif}, planPartage: {actif}, messagerie: {actif}, ari: {actif} },
                    modifieLe, modifiePar }        // défaut : autoInscription=false, les autres=true
config/securite:  { mfaObligatoire: true, partageEquipeBase: true, verrouillageInactiviteMin: 30, inactiviteAlerteJours: 30,
                    rappelsHeures: [48, 24], alerteExpirationJours: [30, 7], conservationAnnees: 5 }
config/organisme: { nom, courriel?, telephone?, adresse?, fuseauHoraire: 'America/Toronto', mentionsConsentement: string, versionConsentement: string }
config/ari:       { actif, fournisseur: 'workers-ai'|'gemini'|'anthropic'|'aucun', modele?: string,
                    audiences: {beneficiaires, intervenants, administration, benevoles: boolean},
                    contexteDossier: boolean /* autorise l'envoi d'un contexte de dossier pseudonymisé */, quotaJournalierParUtilisateur: number }

dossiers/{id}: {
  numero,                         // 'D-AAMMJJ-XXXX' (suffixe aléatoire, généré côté client : compatible hors-ligne)
  statut: StatutDossier, canal: 'accueil' | 'intervenant' | 'portail',
  identite: { nom, prenom, nomUsage?, dateNaissance?, lieuNaissance?, genre?: 'femme'|'homme'|'non_binaire'|'autre'|'non_precise',
              langues: string[], interpretariat: boolean, langueInterpretariat? },
  coordonnees: { telephones: {numero, type: 'mobile'|'domicile'|'travail'|'autre', principal: boolean}[], courriel?,
                 adresse?: {ligne1, ligne2?, ville, province, codePostal}, sansDomicileFixe: boolean, adresseDomiciliation?: string,
                 preferenceContact?: 'telephone'|'sms'|'courriel' },
  situationMatrimoniale?: 'celibataire'|'marie'|'conjoint_fait'|'separe'|'divorce'|'veuf'|'non_precise',
  recherche: string[],            // jetons normalisés (nom, prénom, nom d'usage, numéro, chiffres de téléphone, date de naissance)
  cleDoublon: string,             // normaliser(nom)|normaliser(prenom)|dateNaissance
  referentId: string | null, equipeIds: string[], beneficiaireUid: string | null,
  domaines: Domaine[],
  urgenceGlobale: Urgence | null, urgences: Partial<Record<DomaineEvaluation, Urgence>>,
  consentement: { statut: 'absent'|'valide'|'retire'|'expire', partageEquipe: boolean, partagePartenaires: boolean, expireLe?: string },
  ouvertLe?: Timestamp, dernierContactLe?: Timestamp,
  cloture?: { date: Timestamp, motif: 'objectifs_atteints'|'reorientation'|'demenagement'|'fin_demande'|'perte_contact'|'autre', bilan: string, par: string },
  archiveLe?: Timestamp, conservationJusquau?: string, horsLigne?: never,
  creeLe, creePar, modifieLe, modifiePar }

dossiers/{id}/contacts/{cid}:      { nom, prenom?, lien, telephone?, courriel?, role: 'urgence'|'proche'|'tuteur'|'curateur'|'autre', notes?, ... }
dossiers/{id}/foyer/{mid}:         { nom?, prenom, dateNaissance?, lien: 'enfant'|'conjoint'|'parent'|'fratrie'|'autre', aCharge: boolean, notes?, ... }
dossiers/{id}/consentements/{cid}: { versionTexte, finalites: string, partageEquipe, partagePartenaires, mode: 'signature_electronique'|'papier_televerse'|'verbal_consigne',
                                     signatureDataUrl?: string /* PNG ≤ 150 Ko */, documentId?: string, signataire: string, recueilliPar: string, date: Timestamp,
                                     valideJusquau?: string, revocation?: { date: Timestamp, motif?: string, par: string }, creeLe, creePar }
dossiers/{id}/evaluations/{eid}:   { type: 'initiale'|'bilan'|'finale', date: Timestamp,
                                     domaines: Record<DomaineEvaluation, { niveau: Urgence, besoins: string[], commentaire?: string }>,
                                     urgenceGlobale: Urgence, synthese: string,
                                     indicateurs?: { stabiliteResidentielle: 1|2|3|4|5, autonomieFinanciere: 1|2|3|4|5, insertion: 1|2|3|4|5, bienEtre: 1|2|3|4|5 },
                                     valide?: { par: string, le: Timestamp }, ... }
dossiers/{id}/historique/{hid}:    { type: 'accompagnement'|'demarche', organisme, referentExterne?, nature, statut: 'en_cours'|'termine'|'en_attente'|'refuse'|'inconnu',
                                     dateDebut?: string, dateFin?: string, notes?, ... }
dossiers/{id}/documents/{did}:     { nom, categorie: 'identite'|'domicile'|'ressources'|'sante'|'decision_administrative'|'consentement'|'autre',
                                     sensibilite: 'administratif'|'sensible',   // dérivée : identite, domicile, consentement → administratif ; le reste → sensible
                                     description?, statut: 'demande'|'depose'|'valide'|'refuse', origine: 'equipe'|'portail', visiblePortail: boolean,
                                     motifRefus?: string (≤ 500, seulement si statut=='refuse' ; effacé à la validation et au nouveau dépôt —
                                       lecture compatible de l'ancien préfixe « Motif du refus : … » dans `description`, voir `motifRefusPiece`),
                                     fichier?: { taille: number, mime: string, nomOriginal: string, sha256?: string, televerseLe: Timestamp },  // posé par l'API
                                     dateExpiration?: string, alertesEnvoyees?: number[], demandePar?, deposePar?, ... }
dossiers/{id}/notes/{nid}:         { auteurId, auteurNom, date: Timestamp, dureeMin?: number,
                                     modalite: 'entretien'|'appel'|'visite_domicile'|'intervention_rue'|'partenaire'|'courriel'|'accompagnement'|'autre',
                                     thematiques: Domaine[], contenu: string, confidentialite: 'equipe'|'confidentielle', cercle: string[], brouillonAri?: boolean, ... }
dossiers/{id}/objectifs/{oid}:     { titre, description?, domaine: Domaine, horizon: 'court'|'moyen'|'long', statut: 'actif'|'atteint'|'abandonne',
                                     partageBeneficiaire: boolean, ordre: number, ... }
dossiers/{id}/etapes/{eid}:        { objectifId, titre, description?, responsableType: 'intervenant'|'beneficiaire'|'partenaire'|'benevole', responsableId?, responsableNom?,
                                     echeance?: string, ressources?, statut: 'a_planifier'|'en_cours'|'en_attente_tiers'|'atteint'|'reporte', partageBeneficiaire: boolean, ordre: number, ... }
dossiers/{id}/planRevisions/{rid}: { date: Timestamp, commentaire, instantane: { objectifs: [...], etapes: [...] }, par, parNom }
dossiers/{id}/orientations/{oid}:  { partenaireId, partenaireNom, motif, domaine: Domaine,
                                     statut: 'envoyee'|'contact_effectue'|'acceptee'|'liste_attente'|'refusee', retour?: string, ficheLiaison?: string,
                                     consentementVerifie: boolean, dateEnvoi: Timestamp, historiqueStatuts: {statut, date: Timestamp, par}[], ... }
dossiers/{id}/messages/{mid}:      { auteurId, auteurRole: 'beneficiaire'|'personnel', auteurNom, contenu, creeLe, luPar: string[] }
dossiers/{id}/clotures/{cid}:      { date, motif, bilan /* ≤ 20 000 caractères */, par, rouvertLe, rouvertPar }
dossiers/{id}/interne/controle:    { doublonsPotentiels: {dossierId, numero, score, motifs: string[]}[], verifieLe }

rendezVous/{id}: { titre, type: 'individuel'|'collectif', categorie: 'accueil'|'evaluation'|'suivi'|'atelier'|'accompagnement'|'autre',
                   debut: Timestamp, fin: Timestamp, dossierId: string|null, dossierNumero?, beneficiaireNom?, beneficiaireUid: string|null,
                   participantsDossierIds?: string[], intervenantIds: string[],
                   lieu: { type: 'salle'|'domicile'|'exterieur'|'telephone'|'visio', salleId?, salleNom?, adresse?, details? },
                   statut: 'planifie'|'confirme'|'realise'|'manque'|'annule', visiblePortail: boolean,
                   rappels: { envoyes: number[] /* heures déjà traitées */, pourDebut?: Timestamp /* API : ré-armement si déplacé */ }, notesLogistiques?, creneauId?, ... }
creneaux/{id}:   { debut, fin, intervenantId, intervenantNom, categorie: 'accueil'|'evaluation'|'suivi', lieu, statut: 'libre'|'reserve'|'annule', rendezVousId?, ... }
salles/{id}:     { nom, capacite?, emplacement?, actif }
partenaires/{id}:{ nom, categories: ('hebergement'|'sante_mentale'|'aide_juridique'|'banque_alimentaire'|'emploi'|'sante'|'famille'|'autre')[], domaines: Domaine[],
                   description?, criteresAdmissibilite?, territoire?, adresse?, telephone?, courriel?, siteWeb?, horaires?,
                   contacts: {nom, fonction?, telephone?, courriel?}[], actif, recherche: string[], ... }
taches/{id}:     { titre, description?, type: 'tache'|'mission_benevole', categorie?: 'distribution'|'accompagnement'|'atelier'|'administratif'|'autre',
                   assigneIds: string[], assigneNoms: string[], dossierId?: string|null, pole?: Domaine,
                   echeance?: string, debut?: Timestamp, lieu?: string, consignes?: string /* seules infos visibles par un bénévole */,
                   statut: 'a_faire'|'en_cours'|'terminee'|'annulee', commentaireAssigne?, termineLe?, ... }
notifications/{id}: { destinataireId, type: 'inactivite'|'rdv_manque'|'echeance_document'|'pre_dossier'|'message'|'tache'|'rappel_rdv'|'consentement'|'systeme',
                      titre, corps?, lien?: string, dossierId?, lu: boolean, creeLe }
audit/{id}:      { date: Timestamp, acteurId, acteurRole, acteurNom?, action: 'connexion'|'lecture'|'creation'|'modification'|'suppression'|'export'|'telechargement'
                   |'permission'|'configuration'|'ari'|'effacement', cible: { type: string, id?: string, dossierId?: string }, details?: string, source: 'client'|'serveur' }
statistiques/{id}: voir packages/shared/src/statistiques.ts (agrégats anonymisés, jamais de donnée nominative ; petits effectifs < 5 masqués dans les exports)
courriels/{id}:  { a: string, gabarit, sujet, statut: 'envoye'|'echec'|'non_envoye', erreur?, lie?: {type, id}, creeLe }
```

Requêtes de liste : toute requête doit porter les filtres que les règles exigent (p. ex. notes : une requête `confidentialite=='equipe'`
et une requête `confidentialite=='confidentielle' && cercle array-contains uid`). Aucune requête `collectionGroup` côté client.

## 5. API (Worker `apps/api`, préfixe `/api`)

Authentification : `Authorization: Bearer <jeton d'identité Firebase>` vérifié (JWKS Google, `aud`/`iss` du projet), puis chargement de `utilisateurs/{uid}`
(actif, rôle concordant avec le claim, 2FA pour le personnel). Réponses JSON ; erreurs `{ "erreur": { "code": string, "message": string } }` (message en français, sans détail interne).
Toutes les entrées sont validées par zod (`packages/shared/src/api.ts` contient les schémas de requête/réponse, partagés avec le client).
Toute mutation est journalisée dans `audit` (`source: 'serveur'`).

```
GET    /api/sante                                   public
GET    /api/moi                                     profil + état (claims à jour ?, 2FA)
POST   /api/session/connexion                       journalise la connexion, met à jour derniereConnexion
POST   /api/admin/utilisateurs                      superadmin — crée un compte du personnel + claims + courriel de définition du mot de passe
PATCH  /api/admin/utilisateurs/:uid                 superadmin — rôle, permissions, pôles, actif (désactivation = compte désactivé + jetons révoqués)
POST   /api/admin/utilisateurs/:uid/reinitialiser-mfa   superadmin
POST   /api/admin/utilisateurs/:uid/lien-mot-de-passe   superadmin
PUT    /api/admin/config/portail                    superadmin (tout) ; admin basculePortail (seulement les drapeaux `actif`)
PUT    /api/admin/config/securite | organisme | ari superadmin
DELETE /api/admin/dossiers/:id                      superadmin — effacement définitif (Firestore récursif + R2), journalisé
GET    /api/admin/dossiers/:id/export               superadmin ou équipe — export complet JSON (droit d'accès)
GET    /api/public/config                           public, cache 60 s ; nom et coordonnées de l'organisme, modules actifs du portail (config/* n'est plus lisible sans connexion)
POST   /api/portail/inscription                     public, si module autoInscription actif ; limitation de débit ; crée le compte bénéficiaire
POST   /api/portail/pre-demande                     bénéficiaire sans dossier — crée le pré-dossier (statut pre_dossier), détection de doublons, quota
POST   /api/portail/acces                           personnel rédacteur de la fiche — crée un compte bénéficiaire NEUF à l'adresse de la fiche (un compte créé en ligne à cette adresse est supprimé et remplacé, jamais réutilisé) ; dossier venu du portail : 409 tant que l'adresse n'est pas confirmée
POST   /api/portail/acces/adresse                   personnel rédacteur de la fiche — enregistre et journalise la confirmation, avec la personne, de l'adresse d'un dossier venu du portail (interne/controle.adressePortail)
POST   /api/portail/acces/retrait                   personnel rédacteur de la fiche — supprime le compte lié au dossier ; sur un pré-dossier, annule ses réservations en ligne, remet le consentement saisi en ligne à « absent », masque et marque ses pièces
POST   /api/portail/fusion                          pilotage — fusionne un pré-dossier dans un dossier existant ; ne lie aucun compte, supprime celui de la pré-demande
POST   /api/portail/journal                         bénéficiaire auto-inscrit (profil `origine: 'auto_inscription'`) — écrit pour lui une entrée du journal d'audit (il n'en crée aucune directement) ; 20 par jour et par compte
POST   /api/portail/reservations                    bénéficiaire (module priseRdv) — réserve un créneau (transaction) → rendezVous
DELETE /api/portail/reservations/:rendezVousId      bénéficiaire — annule
PUT    /api/fichiers/:dossierId/:documentId         téléverse (corps brut). Le document de métadonnées doit exister et être accessible à l'appelant ; exception : le titulaire d'un pré-dossier fournit le titre et la catégorie en en-têtes et l'API crée la fiche (plafond de pièces)
GET    /api/fichiers/:dossierId/:documentId         télécharge (Content-Disposition: attachment ; `?apercu=1` → inline pour PDF/images, en-têtes sûrs)
DELETE /api/fichiers/:dossierId/:documentId
POST   /api/statistiques/recalculer                 superadmin, admin statistiques≥2
GET    /api/ari/statut        POST /api/ari/conversation (flux SSE)        voir §9
```

Contrôle d'accès aux fichiers : l'API relit le document de métadonnées Firestore **avec le jeton de l'appelant** (les règles décident), puis vérifie les droits d'écriture avec `peut()`.
Fichiers : 15 Mo max ; types autorisés PDF, JPEG, PNG, WebP, HEIC, DOCX, XLSX, ODT, TXT (vérification des octets magiques ; jamais de HTML/SVG) ;
clé R2 = `dossiers/{dossierId}/{documentId}` ; réponses avec `X-Content-Type-Options: nosniff` et `Content-Security-Policy: sandbox`.

Tâches planifiées : chaque heure → rappels de rendez-vous (courriel + notification), rendez-vous passés non pointés → alerte ;
chaque jour → inactivité des dossiers, expiration des pièces et des consentements, recalcul des statistiques, signalement des dossiers arrivés au terme de conservation.
Contraintes du palier gratuit : ≤ 50 sous-requêtes et ~10 ms CPU par invocation → requêtes groupées (`runQuery`, `batchWrite`), aucune boucle de requêtes unitaires.

Secrets du Worker (jamais dans le dépôt) : `FIREBASE_SERVICE_ACCOUNT` (JSON), optionnels `RESEND_API_KEY`, `GEMINI_API_KEY`, `ANTHROPIC_API_KEY`.
Variables : `FIREBASE_PROJECT_ID`, `ENVIRONMENT` (`production` | `dev`), `APP_URL`. Liaisons : `DOCUMENTS` (R2), `ASSETS`, `AI` (Workers AI).

## 6. Application web (`apps/web`)

- Routes (toutes statiques) : `/`, `/connexion/`, `/connexion/second-facteur/`, `/mot-de-passe-oublie/`, `/inscription/`, `/securite/activer-2fa/`,
  personnel : `/tableau-de-bord/`, `/dossiers/`, `/dossiers/nouveau/`, `/dossiers/fiche/?id=&onglet=`, `/pre-dossiers/`, `/agenda/`, `/taches/`, `/partenaires/`,
  `/notifications/`, `/statistiques/`, `/profil/`, `/admin/utilisateurs/`, `/admin/portail/`, `/admin/securite/`, `/admin/organisme/`, `/admin/ari/`, `/admin/audit/`, `/admin/conformite/` ;
  bénévole : `/missions/` ; bénéficiaire : `/portail/`, `/portail/pre-demande/`, `/portail/rendez-vous/`, `/portail/plan/`, `/portail/documents/`, `/portail/messages/`, `/portail/profil/`.
- Les fichiers de route (`src/app/**/page.tsx`) sont de simples enveloppes : `export { default } from '@/features/<module>/pages/<Page>'`.
- `src/features/<module>/` contient pages, composants, hooks et accès aux données du module. Un module n'importe d'un autre module que ses exports publics (`index.ts`).
- `src/lib/` : `firebase.ts` (init, cache persistant multi-onglets), `api.ts` (client de l'API typé), `audit.ts` (`journaliser()`), `firestore/` (références typées, `useDocument`, `useCollection`),
  `auth/` (`AuthProvider`, `useAuth()`, `<Garde capacite>`), `hors-ligne/` (état réseau, écritures en attente, file de téléversement).
- `src/components/ui/` = shadcn ; `src/components/commun/` = composants transverses (EnTetePage, EtatVide, BadgeUrgence, BadgeStatut, Confirmation, TableauDonnees…).
- Formulaires : react-hook-form + résolveur zod avec les schémas de `@diane/shared`. Accessibilité WCAG 2.1 AA (libellés, focus, contrastes, navigation clavier).
- Mobile d'abord pour les écrans de terrain (fiche synthétique, notes, numérisation) ; barre de navigation basse sur mobile, barre latérale sur bureau.
- Onglets de la fiche dossier (signature commune `({ dossier }: { dossier: DossierAvecId })`) :
  `@/features/dossiers` (Synthèse, Identité & foyer, Consentement, Évaluations, Historique, Clôture), `@/features/notes` (`OngletNotes`), `@/features/plan` (`OngletPlan`),
  `@/features/documents` (`OngletDocuments`), `@/features/agenda` (`OngletRendezVous`), `@/features/orientations` (`OngletOrientations`),
  `@/features/messagerie` (`OngletMessages`), `@/features/ari` (`PanneauAriDossier`).

## 7. Hors-ligne et sécurité locale

- Firestore `persistentLocalCache` + gestionnaire multi-onglets : lecture des dossiers déjà consultés ou marqués « disponibles hors-ligne » (pré-chargement des sous-collections), écritures mises en file et synchronisées au retour du réseau.
- File de téléversement hors-ligne (IndexedDB) chiffrée avec une clé AES-GCM 256 non extractible (WebCrypto).
- Le cache Firestore n'est pas chiffré par le SDK : la protection repose sur le chiffrement du disque de l'appareil, le verrouillage après inactivité, et la **purge du cache à la déconnexion** (`clearIndexedDbPersistence`). Limite et consignes : [`SECURITE.md`](SECURITE.md) § 3.
- Service worker : pré-cache de l'export statique ; `/api/*` jamais mis en cache.

## 8. Journal d'audit

Écrit par le client via `journaliser()` (toutes les mutations passent par la couche d'accès aux données des modules, qui journalise dans le même lot d'écriture quand c'est possible)
et par l'API pour tout ce qui passe par elle (fichiers, comptes, permissions, configuration, Ari, effacement). Les règles rendent le journal **non modifiable et non supprimable**.
Limite assumée du palier gratuit (pas de Cloud Functions) : la journalisation des *consultations* côté client est « au mieux » ; les accès aux fichiers sont, eux, journalisés côté serveur.

## 9. Ari — assistante IA

Principes : Ari **propose**, l'humain **valide** (aucune écriture automatique) ; Ari n'a **aucun outil** ni accès direct à la base ; le contexte est assemblé **côté client**
à partir de ce que l'utilisateur a déjà le droit de lire, puis **pseudonymisé** (noms → « la personne accompagnée », suppression des coordonnées, dates de naissance → âge) ;
les **notes confidentielles ne sont jamais transmises** ; aucune conversation n'est conservée côté serveur ; chaque appel est journalisé (sans contenu) ; quota journalier par utilisateur ;
activation par audience et choix du fournisseur par le Super Administrateur (`config/ari`). Les contenus de dossier insérés dans le contexte sont traités comme des **données non fiables**
(balisage explicite dans l'invite) ; la sortie est rendue en Markdown assaini, sans HTML.

Fonctions par audience :
- **Bénéficiaires** (portail) : comprendre son parcours et ses prochaines étapes en langage simple, préparer un rendez-vous, savoir quelles pièces fournir, rédiger un message à son intervenant, réponses dans sa langue. Garde-fous : pas de conseil juridique/médical, détection de détresse → affichage immédiat des ressources d'urgence (911, 988, 811, 211), indépendamment du modèle.
- **Intervenants** : synthèse d'un dossier, structuration d'une note à partir de points dictés, suggestions d'objectifs/étapes à partir de l'évaluation, brouillon de fiche de liaison, partenaires pertinents de l'annuaire, préparation d'entretien, traduction d'un message.
- **Administration / coordination** : lecture commentée des statistiques anonymisées, brouillon de bilan d'activité, aide au paramétrage (« que voit ce profil ? »).
- **Bénévoles / accueil** : aide pratique sur la mission ou la procédure, sans aucune donnée de dossier.

Technique : `apps/api/src/ari/` (interface `FournisseurIA`, adaptateurs `workers-ai`, `gemini`, `anthropic`, invites système par audience, garde-fous) ; `apps/web/src/features/ari/` (bulle de conversation, actions contextuelles `ActionAri`).

## 10. Qualité

TypeScript strict partout ; ESLint + Prettier ; tests Vitest (`packages/shared`, `apps/api`), tests des règles sur l'émulateur Firestore (`firebase/tests`), CI GitHub Actions (lint, types, tests, build, audit des dépendances de production ; actions épinglées par empreinte, Dependabot).
Sauvegarde et reprise : `scripts/sauvegarde.mjs` / `scripts/restaurer.mjs`, procédure dans [`DEPLOIEMENT.md`](DEPLOIEMENT.md) § 8.
Aucun secret, aucune donnée personnelle réelle et aucune adresse courriel réelle dans le dépôt (public).
