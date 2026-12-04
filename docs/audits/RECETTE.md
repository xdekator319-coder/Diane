# Diane — Recette fonctionnelle

> Recette du 3 décembre 2026, après le commit « Correctifs des audits : règles Firestore, API, web » (5ea6b4b).
> Tous les essais ont été faits dans un navigateur, sur des comptes et des données de démonstration.

## Environnement

| Élément | Valeur |
| :-- | :-- |
| Application | `http://localhost:8787` : `wrangler dev` sert `apps/web/out` et `/api/*` |
| Build web | Export statique Next.js construit avec `NEXT_PUBLIC_UTILISER_EMULATEURS=1` |
| Émulateurs Firebase | Auth `127.0.0.1:9099`, Firestore `127.0.0.1:8080`, projet `diane-dossiers-sociaux` |
| Courriels | Liens lus dans l'émulateur Auth (`/emulator/v1/projects/…/oobCodes`) ; aucun envoi réel |
| Double authentification | Désactivée dans l'émulateur |
| Comptes | `superadmin@`, `admin@`, `intervenant@`, `accueil@`, `benevole@`, `beneficiaire@exemple.test`. Comptes créés pendant la recette : `nouveau-1@` et `nouveau-2@exemple.test` |
| Affichages | Bureau 1366 × 768 ; mobile 375 × 812 pour les pages principales |

Règles Firestore et index : **non modifiés** pendant la recette.

## Résultats par parcours

Légende : **conforme** ; **corrigé** (défaut trouvé puis corrigé pendant la recette, puis vérifié de nouveau) ; **défaut ouvert** ; **non vérifiable** (en local).

| Parcours | Rôle | Étapes essayées | Résultat |
| :-- | :-- | :-- | :-- |
| Connexion, échec de connexion, déconnexion | tous | Mauvais mot de passe (message correct), connexion, redirection vers l'espace du rôle, déconnexion vers `/connexion/?motif=deconnexion` | conforme |
| Liste des dossiers | intervenant | Recherche, ouverture d'une ligne au clavier (focus visible, Entrée) | corrigé : la colonne « Domaines » débordait à 1366 px |
| Saisie rapide et création complète | intervenant, admin | Saisie rapide (D-261203-MCHJ), création complète (D-261203-UAV6), plafond de 3 membres dans l'équipe initiale (D-261203-QVRZ) | corrigé : après la création, la fiche affichait « Vous n'avez pas accès à ces données » jusqu'au rechargement. Les sous-collections étaient lues avant la confirmation du serveur |
| Fiche de dossier | intervenant | Note normale et note confidentielle, objectif et étape du plan, envoi de pièce puis validation, consentement verbal et par signature, évaluation, foyer, équipe (ajout, changement de référent, retrait), clôture, réouverture, nouvelle clôture | conforme |
| Dossier clos | intervenant | Écriture dans Notes, Plan, Documents, Orientations, Messages | corrigé : les boutons d'écriture restaient proposés ; « Note enregistrée » s'affichait, puis le refus des règles. Les boutons sont maintenant masqués, côté personnel comme côté portail |
| Agenda | intervenant, accueil | Rendez-vous créé, modifié, annulé (salle obligatoire) ; vue accueil ; export | conforme |
| Agenda en mobile | intervenant | Page à 375 px | corrigé : la liste d'onglets faisait déborder la page de 16 px. Elle défile maintenant dans son propre cadre |
| Créneaux en ligne | intervenant, bénéficiaire | Publication d'un créneau, réservation depuis le portail, annulation par le personnel, créneau libéré (vérifié dans Firestore) | conforme |
| Tâches | intervenant, accueil | Tâche assignée à l'accueil, notification reçue avec l'émetteur affiché, marquer comme lue | conforme |
| Missions bénévoles | intervenant, bénévole | Mission créée, puis démarrée par le bénévole ; accès restreints du bénévole | conforme |
| Partenaires et orientation | intervenant | Partenaire créé ; orientation vers un partenaire et fiche de liaison enregistrée | conforme (PDF non téléchargé, voir plus bas) |
| Notifications | intervenant, accueil | Liste, filtres, marquer comme lue, émetteur affiché | corrigé : un message du portail affichait « Compte hors équipe » comme émetteur ; il affiche maintenant « Personne accompagnée (portail) » |
| Inscription au portail et pré-demande | bénéficiaire | Inscription, bandeau « Confirmez votre adresse courriel » (disparaît après le lien), pré-demande en 7 étapes, proposition de premier rendez-vous | conforme |
| Pré-dossier : validation | accueil | Validation avec désignation du référent | conforme |
| Pré-dossier : refus | accueil | Refus de D-261203-3JAU, motif « Doublon d'un dossier existant », statut `refuse` vérifié dans Firestore | conforme |
| Pré-dossier : fusion | superadmin | Fusion avec confirmation « identité vérifiée en personne » ; compte du portail rattaché au dossier cible | conforme |
| Pré-dossier : fusion | accueil | Bouton « Fusionner » proposé | corrigé : l'API refuse la fusion sans pilotage complet du dossier cible (S-01), et l'erreur n'apparaissait qu'après deux confirmations. Le bouton est masqué pour ce rôle, avec un mot invitant à signaler le doublon à l'administration |
| Portail bénéficiaire | bénéficiaire | Rendez-vous, envoi de document, message, notifications, profil, « Télécharger mes données » | conforme |
| Administration | superadmin, admin | Utilisateurs (création, désactivation, réactivation), organisme, sécurité, portail, Ari, journal d'audit, conformité | conforme |
| Statistiques | admin | Recalcul, limite d'une heure signalée, exports CSV, XLSX et PDF générés | conforme |
| Ari | intervenant | Bulle générale : réponse reçue ; onglet du dossier : « Contexte de dossier désactivé » (réglage de l'organisme) | conforme |
| Navigation côté client | tous | Passages entre pages par les liens du menu (sans rechargement complet) | conforme après rechargement du Worker (voir plus bas) |
| Mobile 375 × 812 | intervenant, bénéficiaire | Tableau de bord, dossiers, agenda, notifications, pages du portail | conforme (après le correctif de l'agenda) |
| Accessibilité (échantillon) | tous | Lien d'évitement, focus visible, noms accessibles des liens et boutons, champs reliés à leurs libellés | conforme, avec les remarques mineures ci-dessous |

## Défauts

### Corrigés pendant la recette

| Gravité | Défaut | Fichiers |
| :-- | :-- | :-- |
| Majeure | Dossier clos, archivé ou refusé : l'écriture restait proposée. Le message de succès s'affichait, puis le refus des règles | `apps/web/src/features/notes/OngletNotes.tsx`, `plan/OngletPlan.tsx`, `documents/donnees.ts`, `orientations/OngletOrientations.tsx`, `orientations/composants/DetailOrientation.tsx`, `messagerie/OngletMessages.tsx`, `portail/pages/MessagesPortailPage.tsx` |
| Moyenne | Après création d'un dossier, la fiche signalait un accès refusé jusqu'au rechargement | `apps/web/src/features/dossiers/creation/enregistrement.ts`, `creation/FormulaireNouveauDossier.tsx` |
| Moyenne | Fusion proposée à l'accueil alors que l'API la refuse (S-01) | `apps/web/src/features/dossiers/pre-dossiers/DetailPreDossier.tsx` |
| Mineure | Émetteur « Compte hors équipe » pour un message venu du portail | `apps/web/src/features/notifications/logique.ts` (+ test), `notifications/pages/NotificationsPage.tsx` |
| Mineure | Débordement horizontal de l'agenda à 375 px | `apps/web/src/features/agenda/pages/AgendaPage.tsx` |
| Mineure | Colonne « Domaines » débordant de la liste des dossiers à 1366 px | `apps/web/src/features/dossiers/liste/ListeDossiers.tsx` |

### Ouverts

| Gravité | Défaut |
| :-- | :-- |
| Mineure | Pré-demande, étape « Vérifier et envoyer » : « Modifier » ramène à l'étape 1 au lieu de l'étape concernée. |
| Mineure | Détection de doublons : mêmes nom et prénom avec une date de naissance différente → score 30, sous le seuil. Aucun doublon n'est signalé. C'est un choix de conception à confirmer. |
| Mineure | Liste des pré-dossiers : « reçu à l'instant », alors que le détail indique « il y a 47 secondes ». |
| Mineure (accessibilité) | Journal d'audit : les boutons des lignes sont nommés par un identifiant numérique. |
| Mineure (accessibilité) | Onglet « Identité et foyer » : deux boutons « Ajouter » sans contexte (foyer, contacts). |
| Mineure | Barre de navigation du portail en mobile : « Rendez-vo… » est tronqué. |
| Mineure | Tableau des utilisateurs : il défile à l'intérieur de son cadre à 1366 px. |
| Mineure (performance) | `/api/ari/statut` est appelé à chaque navigation. |
| Données de démonstration | `beneficiaire@exemple.test` n'est rattaché à aucun dossier. Les rendez-vous de démonstration n'apparaissent donc pas dans son portail. Les tâches de démonstration affichent « Assignée à : Intervenant·e » (`assigneNoms` du jeu de données). |

### Note sur l'environnement local

Après une reconstruction du site, `wrangler dev` ne servait pas les **nouveaux** fichiers de `apps/web/out`. Il renvoyait 404 pour le fragment JS modifié et pour les fichiers RSC `__next.!…txt`, donc page blanche ou « This page couldn't load ». Le service est revenu dès un rechargement du Worker (modification d'un fichier source de l'API).

Le défaut « navigation côté client en 404 », noté en début de recette, venait de là. Il n'est pas reproduit : toutes les navigations par lien chargent leurs fichiers RSC en 200. Il reste à confirmer sur l'environnement de préproduction.

## Non vérifiable en local

- Service worker et mode hors ligne : non vérifiables dans ce navigateur intégré.
- Envoi réel des courriels : les liens ont été lus dans l'émulateur.
- Téléchargement du PDF de la fiche de liaison : aucun fichier téléchargé pendant la recette.
- Double authentification (TOTP) : désactivée dans l'émulateur.
- Comportement en production des fichiers RSC `__next.!…txt` et de l'en-tête CSP à nonce.

## Validations après correctifs

`npm run typecheck`, `npm run lint`, `npm run test -w @diane/web` (58 fichiers, 556 tests) et `npm run format` réussissent. Le site a été reconstruit en mode émulateurs. Les trois derniers correctifs ont été revérifiés dans le navigateur :

- accueil sans bouton de fusion ;
- émetteur « Personne accompagnée (portail) » ;
- agenda sans débordement à 375 px.

## Recette des correctifs du contre-audit (3 décembre 2026)

Rejouée dans le navigateur intégré, sur émulateurs locaux seulement, après les correctifs N-01 à N-16. Aucun défaut
d'intégration trouvé ; les écritures ont été contrôlées dans l'émulateur Firestore, pas seulement à l'écran.

- Sans connexion : pages de connexion et d'inscription chargées par `GET /api/public/config`, aucune lecture
  Firestore avant la connexion.
- Personnel (intervenant, accueil, administrateur, super administrateur) : navigation sans erreur de console.
- Consentement : enregistrement avec et sans échéance, retrait, réenregistrement ; le résumé cite sa pièce.
- Équipe : ajout puis retrait de deux membres d'un coup.
- Accès au portail : adresse de la fiche verrouillée ; explication quand la fiche n'a pas de courriel.
- Portail : réservation, dépôt d'une pièce, message, téléchargement des données.
- Auto-inscription : bascule réservée au super administrateur ; pré-demande bloquée jusqu'à la confirmation du
  courriel ; réservation depuis le pré-dossier.
- Pré-dossiers : validation (compte rattaché), fusion (compte non rattaché, messages non repris, rendez-vous annulé,
  créneau libéré), refus (rendez-vous annulé, créneau libéré).
- Plan, notes confidentielles, dépôt refusé sur un dossier clos (409), acceptation du fournisseur externe d'Ari.

Non vérifié : l'envoi réel du lien de définition du mot de passe (l'émulateur ne distribue pas de courriel), le
service worker, et tout comportement en production.

### Contrôle en production après le déploiement des correctifs

Lectures sans effet seulement. `GET /api/public/config` répond 200 (cache de 60 s) ; sans connexion, `config/portail`
et `config/organisme` répondent 403 dans Firestore ; les pages de connexion et d'inscription se chargent sans erreur de
console et ne lisent plus Firestore avant la connexion.

Défaut trouvé et corrigé à cette occasion : un navigateur qui avait déjà ouvert l'application gardait l'ancienne
version tant que l'utilisateur ne cliquait pas sur « Mettre à jour », et ses pages sans connexion ne se chargeaient
plus avec les nouvelles règles. Une version déjà en attente à l'ouverture de la page est maintenant activée d'emblée.
L'activation automatique elle-même n'a pas pu être observée en production (il faudrait un déploiement de plus) ; elle
est couverte par un test unitaire.

## Recette des correctifs de la relecture du contre-audit (3 décembre 2026)

Sur émulateurs (authentification et Firestore) et Worker local, dans le navigateur, avec le module d'auto-inscription
activé. Les comptes auto-inscrits utilisent des adresses fictives ; une partie des montages (deuxième et troisième
personnes) a été faite par l'API locale plutôt qu'à l'écran.

| Parcours | Résultat |
| :-- | :-- |
| Validation d'un pré-dossier lié à un compte (R-01) | Conforme. Retrait de l'accès (compte et profil supprimés, réservation annulée, créneau libéré), validation, puis compte neuf d'identifiant différent à l'adresse de la fiche ; l'ancien jeton est refusé ; avec le lien, la personne définit son mot de passe et voit son dossier. Une écriture directe de la validation dans Firestore, compte encore lié, est refusée. Sans compte lié, la validation reste directe. |
| Dépôt de pièces sur une pré-demande (R-06) | Conforme. Dépôt par l'API avec le titre et la catégorie en en-têtes ; onzième pièce refusée (429) avec un message clair ; création ou modification directe de la fiche dans Firestore refusée. |
| Fusion (R-04, R-05) | Conforme. Compte de la pré-demande supprimé, dossier cible non lié, consentement et messages non repris, pièce reprise masquée avec la mention de provenance, réservation annulée ; une pièce de même identifiant qu'une pièce de la cible est copiée sous un identifiant neuf, le fichier de la cible est intact. |
| Créer et retirer l'accès au portail (R-07) | Conforme. Création, renvoi (par l'API seulement : le menu ne propose pas de renvoi une fois le compte lié), retrait avec confirmation. Un compte créé en ligne non vérifié à l'adresse de la fiche est remplacé ; s'il porte une pré-demande en attente, refus 409 au message explicite. |
| Adresse du compte changée (R-02) | Conforme avec réserves. Le jeton qui porte la nouvelle adresse est refusé par l'API (401) et par les règles ; l'application déconnecte une fois et affiche le message prévu, sans boucle. Réserves : un jeton émis avant le changement reste accepté jusqu'à son expiration ; sur un appareil déjà connecté, le rechargement ferme la session sans afficher le motif. |
| Liens préparés avant le remplacement (R-03) | **Non conforme sur l'émulateur.** L'ancien mot de passe est refusé, mais un code de réinitialisation émis pour l'ancien compte fixe le mot de passe du compte neuf. Voir `SUIVI.md` ; à rejouer contre le service réel. |
| Consentement | Conforme. Échéance passée refusée avec un message clair ; aujourd'hui et une date future acceptées. |
| Non-régression | Conforme. Connexions du personnel, liste, fiches, portail d'une personne liée (message, dépôt). L'onglet « Clôture » d'un pré-dossier n'offre aucune action. |

Corrigé à la suite de cette recette, puis vérifié par les tests et par un appel à l'API locale : au retrait de l'accès
d'un pré-dossier, les pièces déposées avec l'ancien compte sont masquées au portail (elles restaient visibles au compte
neuf) ; le bilan d'une validation précédente ne reste plus affiché après un autre traitement. Ces deux retouches n'ont
pas été rejouées à l'écran.

Non vérifié : l'envoi réel des courriels, le comportement du service d'authentification réel sur les liens d'action et
le changement d'adresse, le service worker (son enregistrement échoue dans le navigateur d'essai), la production.

### Contrôle en production après le déploiement (relecture)

Lectures sans effet seulement. Pages d'accueil, de connexion et d'inscription : 200, sans erreur de console.
`GET /api/public/config` répond 200 et annonce `autoInscription` désactivé. Sans jeton, les routes de retrait de
l'accès, de fusion et de fichiers répondent 401 ; `config/portail` répond 403 dans Firestore sans connexion.

Mise à jour du service worker observée cette fois en production : un onglet resté sur la version précédente a
téléchargé la nouvelle en arrière-plan, puis l'a activée de lui-même au rechargement suivant, sans clic ; la page de
connexion affiche alors le nouveau message prévu quand l'adresse d'un compte a changé.

Non vérifié en production : les parcours connectés (validation, fusion, accès au portail, dépôt), faute de données et
pour ne rien y écrire.

## Recette des correctifs de la troisième relecture (4 décembre 2026)

Correctifs des scénarios T-01 à T-06 de [`RELECTURE-3E-PASSE.md`](RELECTURE-3E-PASSE.md), rejoués sur émulateurs
(authentification et Firestore), API locale et application construite en mode émulateur. Les parcours ont été joués
dans le navigateur, sauf mention contraire.

| Parcours | Résultat |
| :-- | :-- |
| Accès au portail d'un dossier venu du portail (T-01) | Conforme. Le dialogue montre d'abord la confirmation de l'adresse (moyen à choisir, case non cochée) et n'offre pas la création ; un appel direct à l'API répond 409. Après confirmation « en personne » : création possible par un second geste, compte neuf créé, lien présent dans l'émulateur. Le journal porte la confirmation sans l'adresse ; le référent est prévenu. Refus vérifiés : autre adresse que celle de la fiche (422), moyen « autre » sans précision (400), bénévole (404), bénéficiaire (403). |
| Courriel de la fiche modifié après confirmation (T-01) | Conforme. L'écran indique que l'adresse a changé depuis la dernière confirmation ; l'API répond de nouveau 409. |
| Dossier d'un autre canal | Conforme. Création de l'accès directe, sans étape de confirmation. |
| Pré-demande complète, puis validation (T-01, T-03) | Conforme. Inscription et confirmation de l'adresse à l'écran ; pré-demande, pièce et réservation déposées par l'API avec le jeton du compte (le formulaire en sept étapes n'a pas été rempli à l'écran). À la validation : plus de case d'ouverture du portail, avertissement sur l'adresse. Ensuite : compte et profil supprimés, consentement « absent » sans partage, pièce signée conservée, pièce déposée masquée avec la mention de provenance, rendez-vous annulé et créneau libéré, bilan en avertissement. « Créer l'accès » depuis la fiche validée exige la confirmation. |
| Plafonds d'un pré-dossier (T-04, T-05) | Conforme. Quinze dépôts simultanés : un accepté, quatorze refusés en 409 ; après plusieurs rafales, exactement dix pièces, puis 429. Sixième réservation du compte, annulées comprises, refusée en 429. Deux créneaux de même catégorie : le second refusé en 409. |
| Adresse non vérifiée ou changée hors de Diane (T-02) | Conforme, avec une réserve. Compte lié rendu non vérifié : 401, puis profil inactif, compte désactivé, journal sans adresse, référent prévenu ; l'appel suivant répond 403. Adresse changée dans l'émulateur : lecture du profil et du dossier refusées par les règles ; l'application ferme la session avec le message prévu. Un compte auto-inscrit non vérifié et sans dossier garde son parcours. Réserve : quand la personne passe par l'application, celle-ci ferme la session sans appeler l'API ; le compte n'est alors désactivé qu'au contrôle quotidien (vérifié) ou au premier appel direct à l'API. Les accès sont refusés entre-temps. |
| Rattrapage d'un refus (T-06) | Conforme. Tâche quotidienne déclenchée en local après avoir simulé l'échec de l'annulation par l'application : rendez-vous annulé, créneau libéré, journal, intervenant prévenu. |
| Non-régression | Conforme. Connexion d'un bénéficiaire, création d'un dossier complet, modification de l'identité et des coordonnées, refus d'un pré-dossier ; aucune erreur de droits inattendue dans la console. |
| Rappels par courriel suspendus (T-03) | Non rejoué : aucun fournisseur de courriel en local, donc aucun rappel n'est préparé, adresse confirmée ou non. Couvert par un test de l'API seulement. |

Observations sans correctif : sur un pré-dossier, des dépôts simultanés échouent presque tous en 409 (c'est le prix du
verrou ; le portail envoie un fichier à la fois) ; après le dépôt d'une pré-demande faite hors de l'écran, la page
« Ma demande » a affiché « Accès refusé » au lieu de l'état de la demande (l'accueil du portail était correct ;
comportement antérieur à ces correctifs, non analysé).

Corrigé avant le déploiement, hors recette : la requête du rattrapage des refus exigeait en production un index
absent (l'émulateur ne le signale pas) ; elle a été réécrite pour l'index existant, puis essayée en lecture seule sur
la base de production, comme les autres formes de requête ajoutées.

Non vérifié : le comportement du service d'authentification réel sur les codes d'action (T-02), l'envoi réel des
courriels, la simultanéité sur le Worker de production, le budget des règles en production.

### Contrôle en production après le déploiement (troisième relecture)

Lectures sans effet seulement. Pages d'accueil, de connexion et d'inscription : 200. `GET /api/public/config`
répond 200 et annonce `autoInscription` désactivé. Sans jeton, les routes d'accès au portail, de confirmation de
l'adresse, de retrait et de fusion répondent 401. Règles et Worker déployés ; intégration continue au vert.

Non vérifié en production : les parcours connectés, faute de données et pour ne rien y écrire ; les tâches
planifiées n'y ont pas encore tourné avec ce code (première exécution quotidienne à surveiller dans `systeme/taches`).

## Recette de la passe auto-inscription (4 décembre 2026)

Rejouée dans un navigateur sur émulateurs (authentification et Firestore), module `autoInscription` actif, avec des
comptes fictifs. Validations automatiques avant la recette : 128, 321 et 698 tests unitaires (partagé, API, web),
409 tests des règles, types, lint et formatage sans erreur.

| Parcours | Résultat |
| :-- | :-- |
| Inscription, confirmation de l'adresse, pré-demande | Conforme. L'accueil du portail affiche l'état de la demande. « Ma demande » ouverte ensuite ne montre plus « Accès refusé » : elle renvoie à l'accueil. |
| Compte auto-inscrit : messagerie | Conforme. Pas de zone de saisie ; texte d'attente et coordonnées de l'organisme. Aucune erreur de droits dans la console. |
| Compte auto-inscrit : mot de passe, « Télécharger mes données » | Conforme. L'entrée de journal est écrite par l'API (`source: 'serveur'`) ; aucune entrée du client. |
| Compte auto-inscrit : demandes d'accès, de correction, de retrait | Conforme. Remplacées par les coordonnées de l'organisme. Le texte du bloc « Mes informations », qui renvoyait à un bouton absent, a été corrigé après la recette. |
| Compte auto-inscrit : réservation, dépôt d'une pièce, notification marquée lue | Conforme. |
| Adresse occupée par un compte créé en ligne (compte du personnel) | Conforme. Le compte en ligne est supprimé et remplacé, avec les entrées d'audit ; à l'adresse d'un compte porteur d'un pré-dossier en attente, refus qui nomme le pré-dossier. |
| « Créer l'accès au portail » à l'adresse d'un compte porteur d'un pré-dossier | Conforme. Refus qui nomme le pré-dossier à traiter. |
| Validation du pré-dossier, confirmation de l'adresse, compte neuf | Conforme. Le compte neuf écrit à l'équipe et retrouve ses demandes de droits. |
| Adresse changée hors de Diane (T-02) | Conforme à la reconnexion, écart au rechargement. Quand la personne se reconnecte, l'application appelle l'API avant de fermer la session : compte désactivé, journal et notification au référent dans la seconde. Si elle recharge l'application avec la session ouverte, le service d'authentification a déjà révoqué la session : l'écran de connexion s'affiche sans message, et la détection attend la reconnexion ou le contrôle quotidien. Les accès sont refusés entre-temps. |
| Non-régression | Conforme. Un bénéficiaire dont le compte a été ouvert par le personnel écrit un message, l'équipe est notifiée ; le personnel marque une notification lue puis non lue. |

Corrigé après la recette, sur ses constats : au profil du portail, l'accord saisi en ligne restait affiché comme
« accord actuel » après la validation, alors que la fiche du personnel indiquait « non recueilli » ; le profil
annonce maintenant que l'équipe le recueillera. Ces deux retouches d'affichage sont couvertes par les types et les
tests existants, pas par un nouvel essai dans le navigateur.

Observations sans correctif : sur la fiche d'un dossier validé, une réservation annulée figure sous « Rendez-vous à
venir » avec la mention « Annulé » ; en local, deux liens de mot de passe sont émis à la création d'un compte (le
second sert à l'affichage du lien en développement et n'existe pas en production) ; le compte bénéficiaire des données
de démonstration n'est lié à aucun dossier ; l'enregistrement du service worker échoue dans le navigateur d'essai.

### Contrôle en production après le déploiement (passe auto-inscription)

Le 4 décembre 2026, après le déploiement du Worker et des règles : pages d'accueil, de connexion, du portail et
d'inscription en 200 ; sans jeton, `POST /api/portail/journal` et `GET /api/moi` répondent 401.

Le module `autoInscription` a ensuite été **activé en production**, à la demande du propriétaire, par une écriture
unique dans `config/portail` (seul le drapeau `actif` change ; quota mensuel et domaines inchangés) accompagnée d'une
entrée au journal d'audit, faite hors de l'interface avec les droits d'administration du projet. Vérifié ensuite : la
configuration publique annonce le module actif ; `POST /api/portail/inscription` avec un corps vide répond 400
(validation) et non plus « module inactif ».

Non vérifié en production : aucune inscription réelle n'y a été faite. Le premier essai par l'organisme vérifiera
l'envoi réel du courriel de confirmation d'adresse et du lien de mot de passe, ainsi que les parcours connectés.
