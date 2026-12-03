# **Cahier des charges — Application de gestion de dossiers sociaux**

# **1\. Présentation générale et objectifs du projet**

## **1.1 Vision et finalité**

L'application vise à doter l'organisme d'un outil numérique centralisé, sécurisé et intuitif pour la gestion des dossiers des personnes accompagnées et le suivi de leur parcours social. Elle permet de fluidifier la coordination entre les équipes, de sécuriser les informations sensibles, de faciliter le travail sur le terrain et d'offrir aux bénéficiaires une visibilité sur leurs démarches.

## **1.2 Domaines d'accompagnement couverts**

L'outil est conçu pour soutenir une approche globale et pluridisciplinaire articulée autour de cinq axes principaux :

* **Accompagnement social polyvalent** : accueil, écoute, évaluation globale de la situation et orientation vers les dispositifs de droit commun.  
* **Logement et itinérance** : recherche de solutions d'hébergement d'urgence ou de transition, accès au logement autonome, prévention des expulsions et maintien dans le logement.  
* **Insertion socioprofessionnelle** : accompagnement vers l'emploi, accès à la formation, remise à niveau, levée des freins périphériques (mobilité, garde d'enfants) et autonomisation économique.  
* **Aide alimentaire et financière** : gestion des demandes de dépannage alimentaire, attributions d'aides financières ponctuelles, accompagnement budgétaire et accès aux prestations sociales.  
* **Soutien psychosocial et familial** : soutien moral, accompagnement à la parentalité, médiation familiale, lutte contre l'isolement et prévention des situations de crise.

# **2\. Profils d'utilisateurs et gestion des accès**

L'application repose sur un contrôle d'accès basé sur les rôles afin de garantir que chaque utilisateur accède uniquement aux informations pertinentes pour sa mission, dans le strict respect du secret professionnel et de la confidentialité.

## **2.1 Délégation granulaire des droits par le Super Administrateur**

Afin d'offrir une flexibilité maximale tout en respectant la confidentialité des données sociales sensibles, l'application intègre un mécanisme de délégation granulaire des autorisations. Le Super Administrateur dispose du contrôle exclusif sur la définition et la distribution des rôles et des périmètres d'accès. Il peut attribuer aux administrateurs ou coordinateurs des privilèges d'accès étendus (permettant la création intégrale d'un dossier, la définition du plan d'accompagnement et l'assignation d'actions) ou, au contraire, restreindre strictement leur visibilité selon leur rôle opérationnel (par exemple en masquant les notes d'évaluation psychosociale ou en limitant l'accès à la seule gestion logistique et aux statistiques globales).

| Profil utilisateur | Rôle et responsabilités principales | Niveau d'accès aux données |
| :---- | :---- | :---- |
| **Super Administrateur** | Administration globale de la plateforme, création et gestion des comptes administrateurs, distribution granulaire des rôles, paramétrage fin des règles de confidentialité et des permissions, ainsi qu'activation et paramétrage modulaire des fonctionnalités accessibles aux bénéficiaires sur le portail (ex. : ouverture ou fermeture de l'auto-inscription / auto-création de dossier). | Accès complet à la configuration du système, au journal d'audit global et à la gestion des privilèges ; capacité à restreindre ou étendre les droits de chaque administrateur selon son périmètre d'intervention. |
| **Intervenants et travailleurs sociaux** | Création et gestion complète des dossiers assignés, évaluation des besoins, rédaction des notes d'intervention, élaboration des plans d'accompagnement, prise de rendez-vous et orientations partenaires. | Accès complet aux dossiers suivis (lecture/écriture) ; accès en lecture aux informations de base des autres dossiers selon les règles de partage d'équipe. |
| **Administration, coordination et direction (droits configurables)** | Supervision des équipes, attribution et rééquilibrage de la charge de travail, création complète d'un dossier de A à Z, élaboration des plans d'accompagnement, organisation globale des suivis et assignation d'actions aux intervenants ou bénévoles, suivi des indicateurs et production de bilans. | Droits configurables par le Super Administrateur : accès étendu aux dossiers ou accès restreint selon le périmètre accordé (avec possibilité de masquer les notes confidentielles, les évaluations psychosociales sensibles ou certaines fonctions d'administration). |
| **Agents d'accueil et secrétariat** | Accueil physique et téléphonique, création de la fiche d'identité initiale, vérification de l'existence d'un dossier, gestion des plannings et envoi des confirmations de rendez-vous. | Accès limité aux données administratives, coordonnées et agendas (aucun accès aux notes cliniques ou évaluations psychosociales). |
| **Bénévoles** | Appui logistique et opérationnel sur des actions ciblées (distribution alimentaire, accompagnement physique à un rendez-vous, ateliers collectifs). | Accès strictly restreint aux informations pratiques nécessaires à la mission ponctuelle (aucun accès à l'historique social ou aux pièces justificatives). |
| **Bénéficiaires (Espace personnel)** | Pré-ouverture de leur dossier en ligne depuis le portail (lorsque le module d'auto-inscription est activé par le Super Administrateur), consultation de leur parcours, visualisation des prochains rendez-vous et des étapes de leur plan d'accompagnement, dépôt de documents demandés. Les actions autorisées sur l'espace personnel sont entièrement paramétrables par le Super Administrateur (par exemple : accès au compte personnel de suivi dès le lancement sans auto-création de dossier, puis ouverture ultérieure de l'auto-inscription selon le choix de l'administration). | Accès personnel sécurisé à leur espace de pré-demande, à leurs propres rendez-vous, objectifs partagés, documents téléversés et canal de messagerie avec leur intervenant référent. |

## **2.2 Matrice granulaire des permissions des administrateurs (paramétrable par le Super Administrateur)**

Le Super Administrateur configure individuellement ces autorisations pour chaque compte administrateur ou coordinateur.

| Domaine fonctionnel | Niveaux d'autorisation configurables (Super Administrateur) | Exemple : Administrateur à droits étendus (Coordination) | Exemple : Administrateur à droits restreints (Ex. : Logistique / Pôle) |
| :---- | :---- | :---- | :---- |
| **Création et gestion de dossier** | Désactivé / Fiche administrative seule / Dossier complet (identité, évaluation d'urgence, pièces justificatives, validation des pré-demandes portail et clôture) | Activé — Dossier complet de A à Z, validation des pré-demandes et clôture | Restreint — Création de la fiche administrative initiale uniquement (pas d'accès aux évaluations d'urgence ni aux pièces sensibles) |
| **Notes d'intervention et notes confidentielles** | Masqué (aucun accès) / Lecture des notes d'équipe uniquement / Lecture et écriture notes d'équipe / Accès complet incluant les notes psychosociales confidentielles | Activé — Lecture/écriture des notes d'équipe ; accès aux notes confidentielles sur habilitation explicite | Masqué — Aucun accès aux notes d'intervention ni aux notes psychosociales confidentielles |
| **Plans d'accompagnement (Plans d'action)** | Masqué / Lecture seule / Création et modification des objectifs et étapes / Validation des bilans d'évolution | Activé — Création, modification et suivi complet des objectifs et étapes du plan d'action | Lecture seule — Consultation des étapes logistiques partagées uniquement (sans modification) |
| **Assignations et organisation des suivis** | Désactivé / Assignation de tâches ponctuelles (ex. : bénévoles) / Attribution des dossiers aux intervenants et pilotage complet des suivis et orientations partenaires | Activé — Attribution des référents, planification des suivis, assignation d'actions et orientations partenaires | Restreint — Assignation limitée aux missions logistiques et bénévoles de son pôle |
| **Statistiques, rapports et exports** | Masqué / Tableaux de bord de son périmètre uniquement / Statistiques globales anonymisées / Exports complets (PDF, Excel/CSV) | Activé — Tableaux de bord globaux de l'organisme et exports statistiques complets | Restreint — Indicateurs d'activité de son pôle uniquement (données anonymisées, sans export nominatif) |
| **Administration système et gestion des rôles** | Non délégable (exclusivité du Super Administrateur : création de comptes administrateurs, attribution des permissions, consultation du journal d'audit global, paramétrage et activation/désactivation des modules du portail bénéficiaire dont l'auto-inscription, avec délégation possible du basculement opérationnel à un administrateur habilité) | Non autorisé (réservé au Super Administrateur) | Non autorisé (réservé au Super Administrateur) **2.3 Paramétrage modulaire de l'espace bénéficiaire — Activation à la carte** Le Super Administrateur dispose d'un panneau de configuration permettant d'activer ou de désactiver individuellement, en temps réel et sans intervention technique, chaque fonctionnalité offerte aux bénéficiaires sur leur portail personnel. Ce mécanisme permet d'orchestrer le scénario de déploiement progressif souhaité par l'organisme : **Au lancement (Espace de suivi uniquement)** : les bénéficiaires disposant déjà d'un dossier ouvert par l'organisme accèdent à leur compte personnel (consultation des rendez-vous, visualisation des étapes du plan d'accompagnement, téléversement des pièces demandées, messagerie), tandis que l'option d'auto-création de dossier (auto-inscription en ligne) demeure désactivée. **Activation ultérieure à la demande** : lorsque l'organisme le décide, le Super Administrateur (ou l'administrateur habilité) active l'auto-inscription en ligne, ouvrant immédiatement l'accès au formulaire de pré-demande décrit à la section 3.6 (avec possibilité de restreindre l'ouverture à certains domaines d'accompagnement ou quotas de demandes). Les modules configurables indépendamment sur l'espace bénéficiaire incluent : **Auto-création de dossier (pré-demande)** : ouverture autonome par le bénéficiaire avec questionnaire d'évaluation initial. **Prise de rendez-vous en autonomie** : réservation directe de créneaux d'accueil ou de suivi. **Dépôt de pièces justificatives** : téléversement de documents demandés par l'intervenant. **Consultation du plan d'action partagé** : suivi en direct des objectifs et démarches en cours. **Messagerie avec l'intervenant référent** : canal de communication directe sécurisé. |

# **3\. Fonctionnalités clés — Module 1 : Création et ouverture de dossier**

L'ouverture d'un dossier est pensée pour être progressive et flexible. Elle peut s'effectuer selon trois canaux distincts : une saisie rapide dès le premier contact à l'accueil, une ouverture complète par un intervenant ou un administrateur habilité, ou une auto-création (pré-ouverture) réalisée par le bénéficiaire lui-même depuis le portail en ligne.

## **3.1 Identité, contacts et situation familiale**

* **Informations d'état civil** : nom, prénom, nom d'usage, date et lieu de naissance, genre, langues parlées et besoin éventuel d'interprétariat.  
* **Coordonnées et localisation** : numéros de téléphone, adresse courriel, adresse postale actuelle, mention « sans domicile fixe » ou adresse de domiciliation administrative.  
* **Personnes ressources et contacts d'urgence** : coordonnées des proches, tuteurs, curateurs ou personnes à prévenir en cas d'urgence.  
* **Composition du foyer** : situation matrimoniale, liste des personnes à charge (enfants, conjoint, proches) avec dates de naissance et liens de parenté.

## **3.2 Consentement éclairé et gestion de la confidentialité**

* **Recueil numérique du consentement** : présentation claire des finalités du traitement des données, signature électronique directe sur tablette/mobile ou téléversement du formulaire papier signé.  
* **Paramétrage granulaire du partage** : choix explicite du bénéficiaire concernant le partage de ses informations au sein de l'équipe pluridisciplinaire et avec les organismes partenaires externes.  
* **Traçabilité et révocation** : horodatage du consentement, gestion des dates de validité et possibilité de modifier ou retirer le consentement à tout moment.

## **3.3 Grille d'évaluation des besoins et des urgences**

* **Diagnostic multidimensionnel** : formulaire structuré couvrant les 5 domaines d'intervention (logement, alimentation, finances/droits, emploi/formation, santé/psychosocial).  
* **Indicateur de criticité** : attribution d'un niveau d'urgence par domaine et global (Faible, Modéré, Élevé, Critique) permettant de déclencher des prises en charge prioritaires.  
* **Synthèse automatique** : génération des besoins identifiés pour faciliter la préparation du premier plan d'action.

## **3.4 Historique et démarches déjà entamées**

* **Recensement des accompagnements antérieurs** : organismes déjà consultés, référents externes existants et nature des suivis en cours.  
* **Suivi des démarches administratives initiales** : demandes de prestations, inscriptions sur listes d'attente (logement social, formation), recours ou procédures en cours afin d'éviter les doublons et d'assurer la continuité.

## **3.5 Gestion électronique des documents (Pièces justificatives)**

* **Téléversement multicanal** : import de fichiers PDF, images et documents bureautiques depuis un ordinateur, ou numérisation directe via l'appareil photo du téléphone/tablette sur le terrain.  
* **Classement et métadonnées** : catégorisation standardisée (identité, justificatifs de domicile, ressources/revenus, santé, décisions administratives), ajout de notes descriptives.  
* **Gestion des échéances** : suivi des dates d'expiration des pièces importantes (pièce d'identité, bail, attestation de droits) avec alertes automatiques avant péremption.

## **3.6 Auto-création de dossier depuis le portail bénéficiaire (Pré-demande en ligne)**

* **Fonctionnalité activable à la demande** : ce module est contrôlé par le Super Administrateur (désactivé par défaut au lancement si l'organisme privilégie une ouverture exclusive par l'équipe, puis activable à tout moment selon le calendrier de l'administration).  
* **Parcours d'inscription guidé en libre-service** : création d'un compte sécurisé, remplissage pas-à-pas de la fiche d'identité et de la composition du foyer, expression des besoins prioritaires, téléversement des premières pièces justificatives et signature électronique du consentement éclairé.  
* **Détection automatique des doublons** : contrôle intelligent sur l'état civil et les coordonnées avant soumission afin d'éviter la création multiple d'un même dossier.  
* **Circuit de validation par l'équipe** : mise en file d'attente sous le statut « Pré-dossier à valider » pour vérification, fusion éventuelle avec un dossier existant, validation officielle de l'ouverture et attribution d'un intervenant référent par l'accueil ou l'administration habilitée.  
* **Prise de rendez-vous initiale** : possibilité pour le bénéficiaire de réserver directement un premier créneau d'accueil ou d'évaluation dès l'envoi de sa pré-demande.

# **4\. Fonctionnalités clés — Module 2 : Suivi de l'accompagnement**

Une fois le dossier créé, l'application accompagne l'intervenant, le bénéficiaire ainsi que l'équipe d'administration tout au long du parcours grâce à des outils de suivi structurés. L'organisation des suivis (planification des rendez-vous, élaboration du plan d'accompagnement, assignation des tâches et orientations partenaires) peut être pilotée par l'intervenant référent ainsi que par tout administrateur ou coordinateur disposant des permissions déléguées par le Super Administrateur.

## **4.1 Journal chronologique des notes d'intervention**

* **Fil d'activité unifié** : journal horodaté regroupant toutes les interactions (entretiens individuels, appels téléphoniques, visites à domicile, interventions de rue, échanges avec des partenaires).  
* **Qualification des entrées** : identification de l'auteur, date, durée, modalité de contact et thématique(s) abordée(s).  
* **Niveaux de confidentialité** : distinction entre les notes d'équipe (visibles par les intervenants habilités) et les notes confidentielles restreintes à l'auteur ou à un cercle défini.  
* **Recherche avancée** : filtrage par période, intervenant, type d'intervention ou mots-clés.

## **4.2 Plan d'accompagnement avec objectifs et étapes**

* **Co-construction du parcours** : définition d'objectifs personnalisés à court, moyen et long terme en accord avec le bénéficiaire.  
* **Découpage en étapes actionnables** : chaque objectif est décliné en actions concrètes précisant le responsable (intervenant, bénéficiaire ou partenaire), l'échéance cible et les ressources nécessaires.  
* **Suivi de l'avancement** : statuts visuels clairs (À planifier, En cours, En attente d'un tiers, Atteint, Reporté) et historique des révisions du plan.

## **4.3 Rendez-vous, rappels et alertes de relance**

* **Agenda intégré** : planification des rendez-vous individuels et collectifs, gestion des salles ou des déplacements sur le terrain, synchronisation possible avec les agendas externes.  
* **Rappels automatisés aux bénéficiaires** : envoi configurable de notifications par SMS ou courriel (ex. : 48h et 24h avant le rendez-vous) pour limiter les oublis.  
* **Alertes proactives pour les intervenants** : notifications automatiques en cas d'inactivité prolongée sur un dossier actif (ex. : aucun contact depuis 30 jours), de rendez-vous manqué ou d'échéance administrative imminente.

## **4.4 Orientation vers des organismes partenaires**

* **Annuaire qualifié du réseau** : base de données centralisée des partenaires territoriaux (hébergement, santé mentale, aide juridique, banques alimentaires, emploi) avec critères d'admissibilité, contacts et horaires.  
* **Fiches d'orientation et de liaison** : génération rapide de courriers ou fiches de référence pré-remplies à partir du dossier (sous réserve du consentement du bénéficiaire).  
* **Suivi des orientations** : traçabilité du statut de chaque orientation (Envoyée, Prise de contact effectuée, Acceptée, Liste d'attente, Refusée) et retour d'information.

## **4.5 Indicateurs d'évolution et clôture du dossier**

* **Évaluation périodique de la progression** : grille comparative permettant de mesurer l'évolution de la situation du bénéficiaire entre l'ouverture du dossier et les bilans intermédiaires (stabilité résidentielle, autonomie financière, insertion, bien-être).  
* **Procédure de clôture structurée** : rédaction d'un bilan final d'accompagnement, sélection du motif de clôture (objectifs atteints, réorientation vers un organisme spécialisé, déménagement, fin de demande, perte de contact).  
* **Archivage et réouverture** : bascule du dossier en archive sécurisée (consultation possible selon les règles de conservation légales) avec fonction de réouverture simplifiée si la personne sollicite à nouveau l'organisme ultérieurement.

# **5\. Exigences techniques, mobilité et sécurité**

## **5.1 Architecture Web et Mobile (Usage bureau et terrain)**

* **Application Web (Postes fixes et tablettes)** : interface complète optimisée pour l'accueil, la gestion documentaire approfondie, la rédaction de rapports et les tableaux de bord de coordination.  
* **Application Mobile terrain (iOS / Android ou Progressive Web App)** : interface ergonomique adaptée aux interventions hors les murs (visites à domicile, travail de rue, accompagnements extérieurs) intégrant :  
  * La consultation rapide des fiches synthétiques et contacts d'urgence.  
  * La prise de photo et numérisation instantanée de documents justificatifs.  
  * La saisie rapide ou dictée vocale des notes d'intervention sur le terrain.  
  * **Un mode hors-ligne (offline-first)** permettant de consulter les dossiers téléchargés et de saisir des notes sans connexion internet, avec chiffrement local et synchronisation automatique sécurisée dès le retour du réseau.

## **5.2 Sécurité, confidentialité et conformité réglementaire**

* **Protection des données** : chiffrement systématique des échanges (HTTPS / TLS 1.3) et des données stockées (AES-256), incluant les pièces justificatives.  
* **Authentification renforcée** : authentification à double facteur (2FA) obligatoire pour l'ensemble du personnel et gestion sécurisée des sessions.  
* **Journal d'audit (Traçabilité)** : enregistrement inaltérable de tous les accès, consultations, créations, modifications, exports de dossiers, ainsi que de l'ensemble des modifications de rôles, de permissions et des activations/désactivations des fonctionnalités du portail bénéficiaire (telles que l'auto-inscription) effectuées par le Super Administrateur.  
* **Conformité légale** : respect strict des exigences relatives à la protection des renseignements personnels et des données sensibles (gestion des durées de conservation, droit d'accès, de rectification et d'effacement).  
* **Cloisonnement des accès sensibles** : étanchéité stricte des données à caractère psychosocial et confidentiel pour les administrateurs à droits restreints n'ayant pas reçu d'habilitation explicite du Super Administrateur.

## **5.3 Pilotage statistique et rapports d'activité**

* **Tableaux de bord dynamiques pour la coordination** : volume de dossiers actifs, file active par intervenant, répartition des demandes par domaine d'accompagnement, délais moyens de prise en charge et taux d'orientations réussies.  
* **Exports anonymisés** : génération de rapports statistiques en formats PDF et tableur (Excel/CSV) pour les bilans annuels et les comptes rendus aux partenaires financiers.

# **6\. Architecture et Stack Technique (Formule économique à 0 \$)**

## **6.1 Philosophie d'architecture et contraintes budgétaires**

Afin de permettre la réalisation des démonstrations et le lancement opérationnel pour un organisme de bienfaisance à **coût nul (0 \$/mois)**, l'architecture repose exclusivement sur des technologies modernes disposant de paliers gratuits pérennes, sans mise en veille automatique des serveurs en cas d'inactivité et sans frais de publication sur les boutiques d'applications.

* **Approche unifiée PWA (Progressive Web App)** : une seule base de code couvre simultanément l'application Web sur ordinateur (accueil, coordination, administration) et l'usage mobile sur le terrain (installation directe sur l'écran d'accueil iOS/Android, accès natif à l'appareil photo pour numériser les pièces justificatives).  
* **Zero-Cost & No-Sleep** : sélection d'outils cloud offrant des quotas gratuits élevés sans suspension automatique de la base de données entre deux démonstrations.

## **6.2 Tableau récapitulatif de la stack technique retenue (0 \$)**

| Couche applicative | Technologie retenue | Rôle et justification technique | Coût et limites du palier gratuit |
| :---- | :---- | :---- | :---- |
| **Frontend Web & Mobile (PWA)** | **Next.js (React) \+ TypeScript \+ Tailwind CSS \+ shadcn/ui** | Interface unique et responsive (bureau et terrain), installation PWA sur mobile, numérisation via caméra et formulaires accessibles. | **0 \$** (Technologies open-source) |
| **Hébergement et déploiement** | **Vercel (Plan Hobby)** | Hébergement de l'application Web/PWA, certificat SSL automatique (HTTPS / TLS 1.3) et déploiement continu depuis GitHub. | **0 \$ / mois** (Bande passante et déploiements inclus pour démos/OBNL) |
| **Authentification et gestion des rôles** | **Firebase Authentication (Plan Spark)** | Connexion sécurisée, gestion des sessions et attribution des rôles via *Custom Claims* (Super Administrateur, administrateurs modulables, intervenants, accueil, bénévoles, bénéficiaires). | **0 \$** (Jusqu'à 50 000 utilisateurs actifs par mois) |
| **Base de données et mode hors-ligne** | **Cloud Firestore (Plan Spark)** | Base de données temps réel avec **persistance locale hors-ligne native (IndexedDB)** : lecture des dossiers en cache et saisie de notes sur le terrain sans internet, avec synchronisation automatique au retour du réseau. | **0 \$** (1 Go de stockage, 50 000 lectures et 20 000 écritures par jour, sans mise en veille) |
| **Stockage des pièces justificatives** | **Cloudflare R2 (Palier gratuit)** | Stockage objet sécurisé (compatible S3) pour les PDF, scans et photos de pièces justificatives, sans frais de transfert sortant et sans carte bancaire requise pour démarrer. | **0 \$** (Jusqu'à 10 Go de stockage et 10 millions de lectures par mois) |
| **Notifications et rappels courriel** | **Resend** ou **Brevo (Plan gratuit)** | Envoi automatique des confirmations de rendez-vous, rappels (48h / 24h) et alertes de relance aux bénéficiaires et intervenants. | **0 \$** (3 000 courriels/mois sur Resend ou 300 courriels/jour sur Brevo) |

## **6.3 Articulation technique avec les exigences du cahier des charges**

* **Sécurité et permissions granulaires (Firestore Security Rules & Custom Claims)** : les règles de sécurité côté serveur vérifient systématiquement les privilèges attribués par le Super Administrateur (ex. : blocage de la lecture des notes psychosociales confidentielles pour les administrateurs à droits restreints, et vérification en temps réel de l'état d'activation du module d'auto-inscription du portail bénéficiaire).  
* **Mode terrain hors-ligne (Offline-first)** : grâce au cache local chiffré par le navigateur et à la synchronisation différentielle de Firestore, un intervenant en visite à domicile ou en travail de rue continue de consulter les contacts d'urgence et d'enregistrer ses notes d'intervention même en zone blanche.  
* **Passerelle vers la production (Programmes OBNL)** : une fois les démonstrations validées, cette architecture permet de basculer en production sans réécriture du code en activant les programmes dédiés aux organismes de bienfaisance enregistrés (**Google pour les associations**, **Cloudflare pour OBNL**).

# **7\. Feuille de route recommandée (Déploiement progressif)**

| Phase | Objectif principal | Périmètre fonctionnel inclus |
| :---- | :---- | :---- |
| **Phase 1 — Socle et gestion administrative (MVP)** | Déployer rapidement le cœur opérationnel pour remplacer le papier ou les tableurs. | Gestion du profil Super Administrateur et des administrateurs à droits configurables (étendus ou restreints), configuration modulaire des fonctionnalités du portail bénéficiaire par le Super Administrateur et mise à disposition du compte personnel bénéficiaire en mode suivi (consultation des rendez-vous et dépôt de pièces demandées, avec auto-inscription désactivée par défaut), création complète de dossiers et organisation des suivis par l'administration habilitée, gestion des utilisateurs et des rôles, création de dossier (identité, foyer, consentement, grille d'urgence), journal chronologique des notes et téléversement de pièces justificatives (version Web). |
| **Phase 2 — Suivi avancé et mobilité terrain** | Outiller l'accompagnement dans la durée et les interventions hors les murs. | Plan d'accompagnement (objectifs/étapes), agenda avec rappels automatisés et alertes de relance, annuaire et fiches d'orientation partenaires, application mobile avec numérisation et mode hors-ligne. |
| **Phase 3 — Espace bénéficiaire et pilotage stratégique** | Renforcer l'autonomie des personnes accompagnées et le pilotage de l'organisme. | Auto-création (pré-ouverture) de dossier par le bénéficiaire activée à la demande par le Super Administrateur sur le portail avec détection des doublons et validation par l'équipe lorsque l'organisme souhaite ouvrir l'auto-inscription en ligne, portail personnel sécurisé pour les bénéficiaires, indicateurs d'évolution longitudinaux, procédure avancée de clôture/archivage et tableaux de bord statistiques complets. |

