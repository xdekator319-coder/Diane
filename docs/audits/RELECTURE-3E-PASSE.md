# Diane — Relecture indépendante des correctifs de la relecture (3ᵉ passe)

> Date : 3 décembre 2026. Révision relue : `main` à `37f2c93` (correctifs de `e7897db`, arbre de travail propre).
> Relecture **en lecture seule** des correctifs des scénarios R-01 à R-08 de
> [`RELECTURE-CONTRE-AUDIT.md`](RELECTURE-CONTRE-AUDIT.md), dont l'état annoncé figure dans [`SUIVI.md`](SUIVI.md).
> Les nouveaux scénarios de ce rapport sont numérotés T-01 à T-08.

## 1. Périmètre et méthode

- **Lu en entier** : `firebase/firestore.rules` ; `apps/api/src/lib/auth.ts`, `comptes-portail.ts`, `identite.ts`,
  `limites.ts` ; `apps/api/src/routes/portail.ts`, `fusion.ts`, `fichiers.ts`.
- **Lu en partie** : `apps/api/src/routes/session.ts` et `admin-utilisateurs.ts`, `apps/api/src/planifie/horaire.ts`
  et `quotidien.ts`, `packages/shared/src/api.ts` et `fichiers.ts`, côté web
  `features/dossiers/pre-dossiers/` (`actions.ts`, `DialoguesPreDossier.tsx`, `regles.ts`),
  `features/dossiers/fiche/accesPortail.ts`, `features/dossiers/creation/formulaire.ts`,
  `features/portail/logique/depot.ts`, `lib/auth/AuthProvider.tsx`.
- **Méthode** : pour chaque correctif, recherche d'un contournement avant toute confirmation ; comparaison avec
  `SUIVI.md` ensuite.
- **Tests existants lancés** (aucun ajouté) : API 283/283, web 660/660, règles Firestore sur émulateur 374/374.
  Tous passent.
- **Essais jetables** (hors dépôt, supprimés) sur les émulateurs Firestore et Authentification, projet
  `demo-diane` : mesure de la marge du budget de 1 000 expressions des règles sur les écritures légitimes
  (section 5) ; sort des codes d'action d'un compte supprimé puis recréé à la même adresse (T-02).
- **Non fait** : aucune requête vers la production ni vers un projet Firebase réel, aucun essai contre l'API
  (les scénarios T-04 et T-05 sont établis par lecture), aucun fichier de code modifié, rien de commité.
- **Documentation consultée** : pages publiques de Firebase Authentication et d'Identity Platform (codes d'action,
  protection contre l'énumération d'adresses, révocation des sessions). Ce qu'elles permettent d'affirmer est
  résumé en section 7.

Vocabulaire des verdicts : Confirmé, Confirmé avec réserve, Insuffisant, Contournable, Non vérifiable.

## 2. Synthèse

**Peut-on activer `autoInscription` en l'état ? Non.**

Les correctifs font ce qu'ils annoncent : aucun chemin, ni dans les règles ni dans l'API, ne laisse un compte créé
en ligne lié à un dossier `actif` ou `en_attente` ; `beneficiaireUid` n'est écrit que par l'API ; l'ordre des
suppressions est sûr ; la fusion ne reprend ni compte, ni consentement, ni message.

Mais l'objet du correctif R-01 n'est pas atteint. Le compte créé en ligne est supprimé, puis un compte neuf est
ouvert **à l'adresse courriel de la fiche, et cette adresse a été saisie par l'auteur de la pré-demande**. Un
tiers qui dépose une demande au nom d'une personne avec sa propre adresse reçoit donc le lien du compte neuf et
retrouve l'accès au dossier devenu actif, sans aucun contournement technique : la case « Ouvrir l'accès au portail
à cette adresse » est cochée par défaut et rien, côté serveur, ne demande qu'un membre du personnel ait confirmé
l'adresse avec la personne (T-01). Le remplacement change l'identifiant du compte, pas son titulaire.

Quatre autres points pèsent sur la décision :

- **Codes d'action (T-02).** Sur l'émulateur, un code de *changement d'adresse* émis pour l'ancien compte s'applique
  au compte neuf. Ce code arrive dans la boîte du tiers, pas dans celle de la personne : la réserve écrite dans
  `SUIVI.md` (lien « mot de passe oublié », qui suppose de lire la boîte de la personne) sous-estime le risque.
  Le contrôle R-02 arrête l'accès aux données tant que l'adresse du compte diffère du profil ; mais il n'exige pas
  une adresse vérifiée, et sur l'émulateur le tiers remet l'adresse d'origine sans vérification et passe.
  La documentation ne dit pas ce que fait le service réel.
- **Contenus du tiers à la validation directe (T-03).** Le consentement coché en ligne reste `valide` ; il ouvre
  les partages choisis par le tiers et les rappels de rendez-vous envoyés à l'adresse de la fiche, donc au tiers,
  même sans compte.
- **Plafonds contournables (T-04, T-05).** Le plafond de 10 pièces cède à des envois simultanés ; trois requêtes
  bornées sans tri peuvent laisser une réservation en ligne active sur le dossier validé.
- **Budget des règles (section 5).** La création d'un dossier complet passe avec 0,6 % de marge pour le profil
  d'administrateur le plus coûteux. Quand le second facteur n'est pas obligatoire, cette création est refusée, et
  le commit relu a fait basculer un cas de plus dans le refus.

## 3. Verdict scénario par scénario

| Réf. | État annoncé | Verdict | Où | Observation |
| --- | --- | --- | --- | --- |
| R-01 | Corrigé | **Confirmé à la lettre, contournable dans son objet** | `firestore.rules:604-607`, `:690`, `:743-748`, `:797`, `:803` ; `portail.ts:601-609`, `:641-673` | Aucun client ne valide un pré-dossier lié (`preDossierSansCompte`), ne pose `beneficiaireUid` (création : nul ; mise à jour : interdit), ni ne passe par `clos` ou `archive`. Seule `/acces` lie un compte, toujours neuf. Mais l'adresse de ce compte est celle que l'auteur a saisie : T-01. Résidu : la branche « déjà lié » (`portail.ts:614-639`) renvoie une invitation sans remplacer le compte ; un compte en ligne lié avant le correctif reste en place (à vérifier en production). |
| R-02 | Corrigé | **Confirmé avec réserve** | `firestore.rules:60-65`, `:84-86` ; `auth.ts:74-83` | La comparaison porte bien sur l'adresse du jeton, dans les règles et dans l'API, avant les tolérances. Réserves : `email_verified` n'est pas exigé (T-02, étape 6) ; le profil reste lisible par son titulaire sans `profil()` (`firestore.rules:299-303` : nom, prénom, courriel, `dossierId`). |
| R-03 | Corrigé autrement | **Insuffisant tant que non rejoué sur le service réel** | `portail.ts:506-577`, `:651-664`, `:709-718` ; `comptes-portail.ts:34-42` | Ordre des suppressions, réponses 409 et 503, courses avec une inscription simultanée : confirmés (profil supprimé avec précondition, puis compte ; `EMAIL_EXISTS` → 409, rien de lié ; un compte orphelin sans profil n'ouvre rien). Point ouvert des codes d'action : plus large qu'annoncé, voir T-02. |
| R-04 | Partiel | **Insuffisant** (validation directe) ; **Confirmé** (fusion) | `portail.ts:346-352`, `:829-866` ; `horaire.ts:55-70` ; `fusion.ts:181-199` | Le retrait masque les pièces mais ne touche ni au consentement, ni aux coordonnées, et n'appose aucune mention de provenance : T-03. |
| R-05 | Corrigé | **Confirmé** | `fusion.ts:144-169` | Existence contrôlée avant la copie, refus au-delà de 40 pièces. Course résiduelle (pièce créée dans la cible entre le contrôle et la copie) négligeable : identifiants aléatoires. |
| R-06 | Corrigé | **Insuffisant** | `fichiers.ts:216-229`, `:312-322`, `:375-384` ; `firestore.rules:1030-1054` | Le titulaire d'un pré-dossier ne crée plus de fiche par les règles ; en-têtes validés par le schéma partagé (`api.ts:493`), fiche construite par l'API (`fichiers.ts:230-240`) : confirmé. Le plafond, lui, ne tient pas face à des envois simultanés : T-04. Résidu : le titulaire d'un dossier `actif` ou `en_attente` crée toujours des fiches sans plafond. |
| R-07 | Partiel | **Confirmé** (l'état « Partiel » est exact) | `portail.ts:522-536` | Un compte à l'adresse de la fiche est remplacé, vérifié ou non ; refus 409 tant qu'il porte un pré-dossier en attente. Blocages restants : T-07. |
| R-08 | Partiel | **Confirmé avec réserve** | `firestore.rules:743-748` ; `quotidien.ts:436-516` ; `actions.ts:184-213` | `pre_dossier` → `clos` fermé, purge dans le bon ordre, fusion sans liaison de compte : confirmés. Réserves : requêtes bornées sans tri (T-05), annulation des réservations au refus laissée au client (T-06). |

## 4. Nouveaux scénarios

### T-01 — L'auteur de la pré-demande retrouve un compte par l'adresse qu'il a saisie (élevé)

**Où.** `portail.ts:336-341` (la pré-demande enregistre les coordonnées telles que saisies), `:601-609` (`/acces`
exige l'adresse de la fiche), `:651-657` (compte neuf, adresse marquée vérifiée), `:721` (lien envoyé) ;
`pre-dossiers/actions.ts:110-175` ; `DialoguesPreDossier.tsx:74` (case cochée par défaut), `:138-176`.

**Scénario.**
1. `autoInscription` est ouvert. Le tiers s'inscrit avec sa propre adresse et la confirme.
2. Il dépose une pré-demande au nom de la personne (identité qu'il connaît), avec cette adresse dans les
   coordonnées, et coche le consentement.
3. L'accueil valide. Le dialogue annonce que le compte sera supprimé et « remplacé par un compte neuf à l'adresse
   courriel de la fiche » ; la case d'ouverture du portail est cochée.
4. L'API supprime le compte, la validation passe, puis `/acces` crée un compte neuf à l'adresse de la fiche, le lie
   au dossier actif et envoie le lien de définition du mot de passe à cette adresse.
5. Le tiers définit son mot de passe : il lit et écrit dans le dossier de la personne comme son titulaire
   (messagerie, plan partagé, rendez-vous, pièces visibles, selon les modules ouverts).

Variante : la case est décochée. L'adresse du tiers reste sur la fiche ; « Créer l'accès au portail », plus tard,
donne le même résultat.

`SUIVI.md` (N-02) écrit que « la preuve reste le contrôle de cette boîte de courriel ». Pour un pré-dossier venu
du portail, cette boîte est celle de l'auteur de la demande : la preuve ne dit rien de la personne.

**Correctif proposé.** Côté serveur, pas dans l'écran :
- au retrait de l'accès d'un pré-dossier `canal: 'portail'`, l'API marque l'adresse de la fiche « à confirmer »
  (dans un document que seule l'API écrit, pour ne rien ajouter au budget des règles du dossier) ;
- `/acces` répond 409 tant qu'un membre du personnel n'a pas confirmé ou ressaisi l'adresse par un acte distinct
  et journalisé ;
- l'écran décoche la case par défaut et dit que l'adresse a été saisie par l'auteur de la demande, à confirmer
  avec la personne en personne ou à un numéro connu par une autre voie ;
- mieux : remettre le lien ou un code en main propre, comme le prévoyait le contre-audit.

### T-02 — Un code de changement d'adresse émis pour l'ancien compte s'applique au compte neuf (élevé sous conditions, à rejouer)

**Où.** `portail.ts:506-577` et `:651-657` (suppression puis recréation à la même adresse) ;
`firestore.rules:60-65` et `auth.ts:74-83` (concordance d'adresse sans exigence de vérification).

**Scénario** (rejoué de bout en bout sur l'émulateur d'authentification, adresses `…@exemple.test`).
1. Le tiers crée un compte à l'adresse A de la personne. Il n'a pas besoin de lire la boîte A : un compte non
   vérifié suffit pour ouvrir une session.
2. Avec cette session, il demande un changement d'adresse vers B, la sienne (appel direct au service
   d'authentification, hors API de Diane). Le lien arrive dans **sa** boîte B. Il le garde.
3. L'équipe ouvre le portail de la personne à l'adresse A de la fiche : `supprimerCompteExistant` supprime le
   compte du tiers, un compte neuf est créé à A et lié au dossier.
4. Le tiers applique son code : l'adresse du compte **neuf** devient B, marquée vérifiée.
5. « Mot de passe oublié » sur B : le tiers ouvre une session sur le compte neuf. À ce stade le contrôle R-02
   refuse tout (jeton B, profil A) : confirmé. La personne, elle, a perdu son compte.
6. Le tiers remet l'adresse A par un changement direct, sans vérification : l'émulateur l'accepte, le jeton porte
   `email: A`, `email_verified: false`. La concordance R-02 est satisfaite : accès complet au dossier.

Sur l'émulateur, les codes sont rangés par adresse et survivent à la suppression du compte ; l'ancien jeton de
session, lui, est bien refusé. Le code « mot de passe oublié » et le code de vérification de l'ancien compte
s'appliquent aussi au compte neuf, mais ils n'arrivent qu'à la boîte A.

**Deux conditions décident de la gravité sur le service réel**, et la lecture ne tranche aucune des deux :
- que le code survive à la suppression suivie d'une recréation à la même adresse (étape 4) ;
- qu'un changement d'adresse sans vérification soit permis (étape 6). D'après la documentation, il est refusé
  quand la protection contre l'énumération d'adresses est activée sur le projet.

Si seule la première tient : la personne est privée de son compte et le tiers lit son profil (nom, prénom,
courriel, identifiant du dossier), rien de plus. Si les deux tiennent : prise de contrôle du portail.

L'étape 1 passe par l'inscription du portail, donc par `autoInscription`. Mais si le projet Firebase accepte la
création de comptes depuis les clients (réglage de la console, hors dépôt), elle se fait sans l'API de Diane, et le
scénario ne dépend plus d'`autoInscription`.

**Parade côté application.**
- Exiger `email_verified == true` pour le rôle bénéficiaire, dans `courrielConcordant` et dans `auth.ts`. Cela
  ferme l'étape 6 quel que soit le réglage du projet. Les comptes ouverts par `/acces` naissent vérifiés
  (`portail.ts:655`). À mesurer : le coût dans `profil()` ne touche que la branche bénéficiaire.
- Détecter : quand `authentifier()` constate une adresse discordante, journaliser, prévenir le référent et
  désactiver le compte ; une tâche quotidienne compare l'adresse des comptes bénéficiaires à celle de leur profil.
- Si le rejeu sur un projet réel montre que le code survit : mémoriser côté serveur la date de suppression du
  dernier compte à cette adresse et créer le compte neuf désactivé jusqu'à l'expiration des codes (la documentation
  indique qu'un code est refusé quand son compte est désactivé). La durée de vie de ces codes n'est pas
  documentée : à mesurer.
- Dans la console : vérifier que la protection contre l'énumération est activée et que la création de comptes par
  les clients est désactivée (l'API crée déjà les comptes côté serveur).

### T-03 — Validation directe : le consentement du tiers reste valide et oriente les rappels (moyen)

**Où.** `portail.ts:346-352` (consentement `valide` posé par la pré-demande), `:829-866` (le retrait ne modifie que
`beneficiaireUid`, les rendez-vous et `visiblePortail` des pièces) ; `horaire.ts:55-70`.

**Scénario.**
1. Le tiers dépose une pré-demande avec sa propre adresse, « courriel » comme préférence de contact, et coche le
   consentement avec les deux partages.
2. L'accueil valide **sans** ouvrir le portail (case décochée).
3. Le dossier actif porte un consentement `valide` jamais donné par la personne, avec les partages choisis par le
   tiers, dont le partage avec les partenaires.
4. L'équipe pose un rendez-vous : le rappel (date et heure, sans lieu ni motif) part à l'adresse de la fiche, donc
   au tiers, qui n'a aucun compte.

Ce qui reste du tiers dans le dossier validé, sous l'apparence de la personne : identité, coordonnées (téléphones,
adresse, courriel, préférence de contact), foyer, auto-évaluation, consentement `valide` avec sa pièce signée
électroniquement, messages (`auteurRole: 'beneficiaire'`), pièces masquées au portail **sans mention de
provenance**. La fusion, elle, ne garde que des pièces masquées avec mention, le foyer et l'auto-évaluation
marqués `fusionDepuis`, et des réservations annulées.

**Correctif proposé.** Le retrait est un passage obligé pour tout pré-dossier venu du portail : c'est là que l'API
peut neutraliser. Remettre le résumé du consentement à un état non valide (la pièce reste comme trace), apposer
sur les pièces la mention de la fusion, et suspendre les rappels par courriel tant que l'adresse n'est pas
confirmée (même marque que T-01).

### T-04 — Le plafond des pièces d'un pré-dossier cède à des envois simultanés (moyen, non rejoué)

**Où.** `fichiers.ts:216-229` (décompte lu avant l'écriture), `:312-322` (compteur du jour lu avec le contexte),
`:375-384` (incrément sans précondition). Aucune limite par compte sur cette route.

**Scénario.**
1. Un compte auto-inscrit a un pré-dossier en attente.
2. Il lance K envois `PUT /api/fichiers/{dossier}/{identifiant}` en même temps, identifiants distincts, en-têtes
   `X-Piece-Nom` et `X-Piece-Categorie` valides, 15 Mo chacun.
3. Chaque requête lit moins de 10 pièces et un compteur sous le plafond avant le commit des autres ; chacune
   crée sa fiche et son fichier. Le dépassement est de K fichiers, pas d'un seul.

Conséquences : stockage (K × 15 Mo par rafale ; la rafale suivante est bloquée) ; au-delà de 40 pièces la fusion
est refusée (`fusion.ts:144-153`) ; au-delà de 100, le retrait n'en masque que 100 (`portail.ts:791-801`) et les
autres restent visibles au portail sur le dossier validé.

**Correctif proposé.** Rendre la réservation atomique : dix emplacements à identifiant déterministe créés en
création stricte (l'emplacement pris fait office de verrou), ou un compteur modifié avec précondition avant
l'écriture du fichier. Paginer la requête du retrait.

### T-05 — Requêtes bornées sans tri : une réservation en ligne peut rester active (faible à moyen, non rejoué)

**Où.** `portail.ts:789` (retrait, 200 rendez-vous), `fusion.ts:223` (100), `portail.ts:976-981` (contrôle « un
rendez-vous par catégorie », 200).

**Scénario.**
1. Le compte d'un pré-dossier réserve puis annule un créneau en boucle, dans la limite de 20 réservations par
   heure : les rendez-vous annulés s'accumulent sur le pré-dossier.
2. Au-delà de 200 documents, il réserve un dernier créneau.
3. À la validation, le retrait ne lit que 200 rendez-vous, sans tri. Si la réservation active n'en fait pas
   partie, elle n'est ni annulée ni détachée, et `/acces` la laisse en l'état (`portail.ts:678`).
4. Le dossier validé porte un rendez-vous planifié dont le tiers connaît la date, l'heure et le lieu.

Le même plafond laisse contourner la règle d'un rendez-vous par catégorie, et la fusion a le sien, plus bas.

**Correctif proposé.** Filtrer dans la requête (réservations en ligne actives de ce compte), paginer jusqu'au
bout, et plafonner le nombre total de réservations d'un compte de pré-dossier.

### T-06 — Refus d'un pré-dossier : l'annulation des réservations repose sur le client (faible)

**Où.** `pre-dossiers/actions.ts:184-213` ; `firestore.rules:743-748` (le passage à `refuse` n'exige rien des
rendez-vous) ; `quotidien.ts:436-516`.

**Scénario.** La lecture des rendez-vous échoue (réseau, droits) ou le client est modifié : le refus est
enregistré seul. Les réservations restent planifiées sur un dossier refusé et leurs créneaux bloqués. Le compte
garde la lecture de son pré-dossier refusé et n'est jamais purgé (son profil porte un `dossierId`).

**Correctif proposé.** Une route d'API pour le refus, sur le modèle du retrait, ou une tâche planifiée qui annule
les réservations des dossiers refusés et purge leurs comptes après un délai.

### T-07 — Blocages par des comptes auto-inscrits (faible)

- Un compte à l'adresse de la fiche qui porte un pré-dossier en attente bloque « Accès au portail » (409,
  `portail.ts:528-533`) ; rien n'empêche le tiers d'en déposer une autre, depuis un nouveau compte, après chaque
  refus.
- Un compte auto-inscrit à l'adresse d'un futur membre du personnel fait refuser la création de son compte
  (`admin-utilisateurs.ts:97-99`) jusqu'à la purge.
- `/session/connexion` modifie le profil (10 appels par 10 minutes) : appelé au bon moment, il fait échouer la
  suppression par sa précondition (`portail.ts:539-541`, 409 « modifié entre-temps »). Un nouvel essai passe.

### T-08 — Messages et fiches sans plafond pour un compte lié (faible, déjà connu)

`firestore.rules:1221-1231` (messages, y compris sur un pré-dossier) et `:1030-1042` (fiches de pièces sur un
dossier `actif` ou `en_attente`) n'ont aucun plafond. `SUIVI.md` le dit pour les messages (N-07). Après T-01, le
tiers est le titulaire d'un dossier actif : le résidu de R-06 lui revient.

## 5. Régressions et budget des règles

**Parcours légitimes.** Aucun parcours cassé relevé à la lecture ni par les tests. La correction de l'adresse d'un
pré-dossier encore lié, que l'écran recommande, passe pour l'accueil. Aucun droit élargi : le commit ne fait que
restreindre.

**Les deux refus par dépassement.** Confirmés : validation d'un pré-dossier lié (accueil, administrateurs,
superadmin) et mise à jour d'un pré-dossier par son titulaire renvoient à la fois le dépassement du plafond et la
valeur `false`. Les conditions explicites existent (`firestore.rules:796`, `:803`). Un dépassement ne peut
produire qu'un refus : le budget menace la disponibilité, pas la confidentialité.

**Marge des écritures légitimes.** Mesure sur émulateur : nombre d'unités neutres ajoutables en tête de la règle
avant le refus ; 164 unités épuisent le budget, soit environ 6 expressions par unité. Fiche « complète » : 20
langues, 10 téléphones, adresse, domiciliation, tous les champs facultatifs.

| Écriture légitime (second facteur présent) | Marge | En % du budget |
| --- | --- | --- |
| Création par un admin `dossiers: 1` + `assignations: 2`, équipe de 3 | 1 unité | 0,6 % |
| Création par un admin étendu, équipe de 3 | 4 | 2,4 % |
| Création par le superadmin (équipe de 3) ou l'accueil (référent seul) | 10 | 6 % |
| Création par un intervenant, lui-même référent | 16 | 10 % |
| Identité et coordonnées, intervenant de l'équipe | 23 | 14 % |
| Identité et coordonnées d'un pré-dossier lié, accueil | 29 | 18 % |
| Validation d'un pré-dossier sans compte, accueil (seule ou dans le lot du web) | 31 | 19 % |
| Validation, admin assignations 2 / admin étendu / superadmin | 33 / 39 / 45 | 20 à 27 % |
| Consentement (pièce et résumé), remplacement du référent | 36 | 22 % |
| Clôture | 40 | 24 % |
| Urgences après une évaluation | 55 | 34 % |
| Refus d'un pré-dossier lié, accueil | 58 | 35 % |

**Une écriture légitime peut-elle échouer de même ? Oui, à la création.**
- Avec `mfaObligatoire: false` et un compte sans second facteur (configuration que `mfaOk()` admet), la création
  d'un dossier complet avec une équipe de 3 est **refusée par dépassement** pour un admin étendu et pour un admin
  `dossiers: 1` + `assignations: 2`. Le superadmin et l'accueil gardent 6 unités, l'intervenant 12.
- **Régression du commit relu** : avec les règles d'avant `e7897db`, la même création par un admin étendu passait,
  à marge nulle. Le second profil était déjà refusé. Avec second facteur, les marges de création sont inchangées ;
  les mises à jour ont perdu une unité.
- Le test du dépôt (`firebase/tests/dossiers.test.ts:806`) ne couvre ni le profil d'administrateur le plus
  coûteux, ni la configuration sans second facteur.
- À 0,6 % de marge, il n'est pas exclu qu'une fiche réelle plus coûteuse que celle de l'essai échoue, et toute
  condition ajoutée à `profil()`, à `securite()` ou à la création fera échouer la création. Les correctifs
  proposés ici doivent vivre dans l'API.

## 6. Côté web : ce qui repose sur le client

L'ordre retrait, validation, ouverture est imposé par les règles et par l'API, pas par l'écran : confirmé. La
déconnexion pour adresse discordante (`AuthProvider.tsx`) est un confort ; le refus est dans les règles et l'API.
En revanche, quatre garanties annoncées ne reposent que sur l'écran ou sur l'intervenant :

- **l'adresse du compte neuf** : aucune confirmation exigée, case cochée par défaut (T-01) ;
- **le consentement saisi en ligne** : « à confirmer avec la personne » est une ligne de texte, le résumé reste
  `valide` (T-03) ;
- **la relecture des pièces et des messages** du compte retiré : consigne à l'écran, aucun marquage (T-03) ;
- **l'annulation des réservations au refus** : faite par le client (T-06).

Le journal « compte retiré » est écrit par l'API ; l'identifiant d'une pièce déposée est choisi par le client mais
créé en création stricte par l'API (`fichiers.ts:356-361`) : sans conséquence.

## 7. Ce que la lecture ne permet pas de trancher

- **Codes d'action sur le service réel.** La documentation prévoit qu'un code échoue quand son compte a été
  supprimé avant l'application, et quand son compte est désactivé. Elle ne dit pas si le code est rattaché à
  l'identifiant du compte ou à l'adresse, ni ce qui se passe quand un compte a été recréé à la même adresse, ni la
  durée de vie des codes de changement d'adresse. La description REST de la réinitialisation parle de l'adresse
  associée au code, ce qui ne tranche pas. Elle confirme que suppression, désactivation, changement de mot de
  passe ou d'adresse révoquent les sessions. **On ne peut donc affirmer ni que le service réel invalide ces codes,
  ni qu'il les conserve.** À rejouer sur un projet d'essai : les six étapes de T-02, une dizaine d'appels REST.
- **Réglages du projet de production** (console, hors dépôt) : protection contre l'énumération d'adresses,
  création de comptes par les clients, valeur de `mfaObligatoire`.
- **Données de production** : existence de comptes créés en ligne déjà liés à un dossier `actif` ou `en_attente`
  avant le correctif (R-01, branche « déjà lié »).
- **T-04 et T-05** : établis par lecture ; la simultanéité réellement atteignable sur le Worker et l'ordre de
  retour d'une requête bornée n'ont pas été mesurés.
- **Budget** : mesuré sur émulateur ; le décompte en production est supposé identique.

## 8. Écarts avec `SUIVI.md`

| Réf. | `SUIVI.md` dit | Constat |
| --- | --- | --- |
| R-01, N-01, N-02 | Corrigé ; « la preuve reste le contrôle de cette boîte de courriel » | Exact pour le compte, pas pour la personne : sur un pré-dossier du portail, la boîte est celle de l'auteur (T-01). À ramener à « Partiel ». |
| R-02 | Corrigé ; limite : jeton antérieur valable une heure | Ajouter : adresse non vérifiée acceptée ; profil lisible sans concordance. |
| R-03 | Réserve limitée au lien « mot de passe oublié », qui suppose de lire la boîte de la personne | Le code de changement d'adresse arrive chez le tiers et, sur l'émulateur, mène à l'accès complet (T-02). Réserve à élargir. |
| R-04 | Partiel ; messages et consentement « restent dans le dossier » | Omet que le consentement reste `valide` (partages, rappels envoyés à l'adresse du tiers) et que les pièces masquées n'ont pas de mention. |
| R-06, N-11 | Corrigé ; « plafond non transactionnel », « dépassement possible d'un fichier » | Dépassement de K fichiers par rafale, avec effets sur le retrait (100) et la fusion (40) : T-04. À ramener à « Partiel ». |
| N-03 | Au refus, les réservations en ligne sont « toujours » annulées | Annulation faite par le client, non imposée (T-06). |
| R-08 | Restent : fusion non atomique, messages conservés | Ajouter les requêtes bornées sans tri (T-05). |
| Budget des règles | « Les écritures légitimes rejouées passent » | Vrai avec second facteur, à 0,6 % de marge à la création ; faux sans second facteur, avec une régression du commit (section 5). |

## 9. Avis et ordre de traitement

**Ne pas activer `autoInscription`.** Le correctif R-01 est exact dans sa lettre, mais un tiers obtient encore, par
un parcours ordinaire, un compte sur le dossier d'une personne (T-01), et le contenu qu'il a saisi agit dans ce
dossier même sans compte (T-03).

Ordre proposé :

1. **T-01** : adresse à confirmer, verrou dans `/acces`, case décochée.
2. **T-03** : consentement neutralisé et mention de provenance au retrait, rappels suspendus.
3. **T-02** : exiger une adresse vérifiée, vérifier les deux réglages de la console, rejouer les six étapes sur un
   projet réel, puis décider de la quarantaine. Le réglage « création de comptes par les clients » est à vérifier
   **dès maintenant** : s'il est ouvert, T-02 ne dépend pas d'`autoInscription`.
4. **T-04, T-05** : plafond atomique, requêtes filtrées et paginées.
5. **T-06** : refus par l'API ou rattrapage planifié.
6. **Budget** : alléger la création avant toute nouvelle condition ; ajouter au dépôt un test de budget pour
   l'admin `dossiers: 1` + `assignations: 2` et pour la configuration sans second facteur.

Tant que `autoInscription` reste désactivé, T-01, T-03, T-04 et T-05 ne sont pas atteignables de l'extérieur.
