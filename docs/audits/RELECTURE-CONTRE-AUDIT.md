# Diane — Relecture indépendante des correctifs du contre-audit

> Date : 3 décembre 2026. Révision relue : `main` à `7ae0915` (arbre de travail propre).
> Relecture **en lecture seule** des correctifs des constats N-01 à N-16 de
> [`CONTRE-AUDIT-SECURITE.md`](CONTRE-AUDIT-SECURITE.md), dont l'état annoncé figure dans [`SUIVI.md`](SUIVI.md).

## 1. Périmètre et méthode

- **Lu en entier** : `firebase/firestore.rules` ; `apps/api/src/lib/rattachement.ts`, `identite.ts`, `auth.ts`,
  `limites.ts`, `config.ts`, `dossiers.ts` ; `apps/api/src/routes/portail.ts`, `fusion.ts`, `fichiers.ts`,
  `public.ts`, `session.ts`, `admin-config.ts`, `admin-utilisateurs.ts`.
- **Lu en partie** : `apps/api/src/planifie/horaire.ts` et `quotidien.ts`, `apps/api/src/ari/`,
  `apps/api/src/routes/admin-dossiers.ts`, `apps/web/src/features/dossiers/fiche/` (consentement),
  `apps/web/src/features/dossiers/pre-dossiers/` (validation, fusion), `apps/web/src/lib/auth/AuthProvider.tsx`,
  `packages/shared/src/api.ts` et `fichiers.ts`, les tests `firebase/tests/dossiers.test.ts`,
  `apps/api/test/contre-audit.test.ts` et `fusion.test.ts` (titres et cas N-02).
- **Méthode** : relecture du code d'abord, comparaison avec le tableau de `SUIVI.md` ensuite.
- **Tests existants lancés** (aucun ajouté) : API 258/258, partagé 124/124, web 638/638, règles Firestore sur
  émulateur local 361/361. Tous passent.
- **Non fait** : aucun scénario rejoué (ni émulateur d'authentification, ni navigateur), aucune requête vers la
  production, aucun fichier de code modifié, rien de commité. Les scénarios de la section 4 sont établis par
  lecture ; ceux qui dépendent du comportement de Firebase Authentication sont signalés comme tels.

Vocabulaire des verdicts : celui du contre-audit (Confirmé, Confirmé avec réserve, Insuffisant, Contournable, Non
vérifiable).

## 2. Synthèse

**Peut-on activer `autoInscription` en l'état ? Non.**

Les deux chemins de liaison que les correctifs visaient (« Accès au portail » et fusion) sont correctement
traités à la lecture. Mais il existe un **troisième chemin de liaison, la validation directe d'un pré-dossier**,
qui ne passe pas par l'API : le compte auto-inscrit y reste lié au dossier devenu actif, avec le mot de passe de
celui qui l'a créé, sans reprise en main ni révocation (R-01). La règle ajoutée pour ce chemin compare le courriel
de la fiche à un champ du profil figé à l'inscription, pas à l'adresse réelle du compte (R-02). Ces deux points
donnent chacun un scénario concret où un tiers obtient et garde l'accès au portail d'un dossier réel.

Trois autres points pèsent sur la décision :

- la reprise en main change le mot de passe et ferme les sessions, mais ne touche ni aux liens d'action déjà émis
  par Firebase (changement ou récupération d'adresse), ni aux autres moyens de connexion, ni au second facteur ;
  après la liaison, rien ne relie plus l'accès à l'adresse (R-03, à rejouer) ;
- quand le compte est rattaché, la fusion reprend comme venant de la personne le consentement, les rendez-vous
  réservés et les messages de celui qui a rempli la pré-demande, alors que le rattachement ne prouve que le
  contrôle de la boîte courriel, pas l'auteur de la pré-demande (R-04) ;
- un titulaire de pré-dossier peut créer des fiches de pièces sans limite, ce qui pollue le dossier cible à la
  fusion et consomme le quota d'écritures (R-06).

Sur les seize constats : 8 confirmés (dont 3 avec réserve), 3 partiels (dont 1 au résidu plus large qu'annoncé),
4 insuffisants, 1 contournable. `SUIVI.md` est honnête sur N-02, N-07, N-12 et N-16 (annoncés « Partiel ») ; il est
trop optimiste sur N-01, N-03, N-04 et N-05 (annoncés « Corrigé »).

Module désactivé, le risque retombe nettement : il ne reste que les comptes auto-inscrits et pré-dossiers
**déjà présents** (la validation et la fusion ne dépendent pas du module), R-05, et les réserves sur N-09 et N-15.

## 3. Constat par constat

| N° | Annoncé | Verdict | Preuve, réserve |
| :-- | :-- | :-- | :-- |
| N-01 | Corrigé | **Insuffisant** | Tiennent : « Accès au portail » reprend le compte existant avant de le lier (`apps/api/src/routes/portail.ts:572`), pose `jetonsValidesApres` dans le commit de la liaison (`portail.ts:577`, `582`), n'écrit rien si la reprise échoue (`apps/api/src/lib/rattachement.ts:36-50`) ; la fusion fait de même (`apps/api/src/routes/fusion.ts:472`, `428`). Le mot de passe et la révocation partent en une seule requête (`apps/api/src/lib/identite.ts:174-176`). Ne tient pas : la validation directe d'un pré-dossier lie le compte sans aucune reprise → R-01. Réserve : la reprise ne couvre ni les liens d'action en attente, ni les autres fournisseurs, ni le second facteur → R-03. |
| N-02 | Partiel | **Contournable** | Fusion : l'attestation a disparu du contrat (`packages/shared/src/api.ts:419-422`) et du code ; le rattachement exige l'adresse vérifiée du compte, lue dans Firebase, égale à celle de la fiche cible (`fusion.ts:183-193`). Confirmé. Validation : la règle `compteConcordant` (`firebase/firestore.rules:574-577`, appliquée en `770-771`) compare à `utilisateurs/{uid}.courriel`, jamais mis à jour après l'inscription → R-02 ; et même satisfaite honnêtement, elle ne prouve pas qui détient le mot de passe → R-01. Le suivi reconnaît l'absence de preuve de contrôle du compte ; il ne dit pas que la règle se contourne. |
| N-03 | Corrigé autrement | **Insuffisant** | Tiennent : réservation refusée hors `actif` et `pre_dossier`, et sur un pré-dossier sans courriel vérifié (`portail.ts:706-718`) ; compte détaché → rendez-vous annulé, créneau libéré, intervenant prévenu (`fusion.ts:346-384`). Ne tient pas : compte rattaché → le rendez-vous réservé par l'auteur de la pré-demande est repris tel quel (`fusion.ts:385-397`) → R-04. Réserve : tout compte à adresse jetable vérifiée bloque jusqu'à trois créneaux (un par catégorie) dès sa pré-demande. |
| N-04 | Corrigé | **Insuffisant** | Tiennent : compte détaché → messages laissés (`fusion.ts:248`), pièces masquées (`fusion.ts:224`), rattrapage des pièces déplacées par un appel antérieur (`fusion.ts:292-302`, `319-326`) ; messages écrits en création stricte (`fusion.ts:259-263`). Ne tiennent pas : compte rattaché → messages et pièces visibles repris (R-04) ; fiches de pièces sans plafond déplacées dans la cible même détaché (R-06) ; fichier de la cible écrasé avant le contrôle d'existence (R-05). |
| N-05 | Corrigé | **Insuffisant** | Compte détaché : ni pièces de consentement ni résumé repris (`fusion.ts:282-284`, `402-408`). Confirmé. Compte rattaché : un consentement « valide » du pré-dossier rend « valide » une cible qui ne l'était pas (`fusion.ts:100-122`) → R-04. |
| N-06 | Corrigé | Confirmé | `clotures` dans `SOUS_COLLECTIONS_DOSSIER` (`apps/api/src/lib/dossiers.ts:14-29`), utilisée par l'effacement et l'export (`apps/api/src/routes/admin-dossiers.ts:125`, `297`) ; le test `apps/api/test/sous-collections.test.ts` compare la liste aux règles. Reste hors lecture : repasser l'effacement sur les dossiers déjà effacés en production. |
| N-07 | Partiel | Partiel, résidu plus large qu'annoncé | Faits : lecture anonyme de `config/*` fermée (`firestore.rules:310-313`), route publique en cache (`apps/api/src/routes/public.ts:19-39`, `apps/api/src/lib/config.ts:182-193`), inscription sans lecture quand le module est inactif (`portail.ts:119-121`), `/session/connexion` plafonnée (`apps/api/src/routes/session.ts:58-59`), IPv6 par /64 (`apps/api/src/lib/limites.ts:59-78`), audit client fermé au bénéficiaire sans dossier (`firestore.rules:357-359`). Résidu : le suivi ne cite que l'audit d'un titulaire de pré-dossier ; s'y ajoutent ses messages (`firestore.rules:1185-1195`) et ses fiches de pièces (`firestore.rules:995-1006`), sans plafond ; et les lectures : tout compte connecté, même non vérifié et sans dossier, lit en boucle son profil et `config/*`, et chaque appel authentifié à l'API coûte deux lectures avant toute limite (`apps/api/src/lib/auth.ts:55`). |
| N-08 | Corrigé | Confirmé | Aucun courriel si `visiblePortail === false` (`apps/api/src/planifie/horaire.ts:165-168`). |
| N-09 | Corrigé | Confirmé avec réserve | Résumé « valide » adossé à une pièce existante, non révoquée, aux mêmes partages et échéance (`firestore.rules:555-568`, `769`) ; révocation d'une pièce citée refusée sans réécriture du résumé (`firestore.rules:859-867`) ; le web écrit pièce et résumé dans le même lot (`apps/web/src/features/dossiers/fiche/donnees.ts:268-287`, `logique.ts:89-104`) ; la pré-demande cite sa pièce (`portail.ts:337-342`). Réserves : la pièce peut être créée par le même rédacteur, accueil compris, en mode « verbal consigné » (`firestore.rules:838`, `863`) : la règle impose une trace, pas une preuve ; un résumé « expiré » peut être remis à « valide » sur la même pièce échue (aucune comparaison de date), ce qui rouvre les rappels jusqu'au passage de la tâche quotidienne ; sur un dossier clos, réduire un partage sans retirer le consentement n'est plus possible (aucune pièce ne peut y être créée). |
| N-10 | Corrigé | Confirmé | Champ présent et non horodatage → jeton refusé (`apps/api/src/lib/auth.ts:65-71`) ; même comparaison que les règles (`firestore.rules:64-67`). |
| N-11 | Corrigé | Confirmé avec réserve | Refus sur dossier clos, refusé ou archivé (`apps/api/src/routes/fichiers.ts:177-182`) ; plafonds par dossier et par jour, 10 fichiers et 40 Mo pour la personne sur un pré-dossier (`fichiers.ts:184-205`, `packages/shared/src/fichiers.ts:13-17`). Réserves : plafond non transactionnel (annoncé) ; il ne porte que sur les fichiers, pas sur les fiches de pièces créées par les règles → R-06 ; le cumul n'est borné que par jour. |
| N-12 | Partiel | Partiel conforme | Lecture réservée au titulaire d'un dossier `actif` ou `pre_dossier` (`firestore.rules:1314-1323`). Un compte à adresse jetable vérifiée, après une pré-demande, lit toujours tous les créneaux libres avec les noms des intervenants et les lieux. |
| N-13 | Corrigé | Confirmé | Bascule déléguée refusée pour `autoInscription` (`apps/api/src/routes/admin-config.ts:45`, `127-132`). Interface non relue. |
| N-14 | Corrigé | Confirmé | Acceptation liée au fournisseur, datée, attribuée, caduque au changement, journal détaillé (`admin-config.ts:57-97`) ; contrôle à l'usage (`apps/api/src/ari/fournisseurs/index.ts:67`) ; le client ne peut pas poser l'acceptation lui-même (`packages/shared/src/api.ts:246-248`). |
| N-15 | Corrigé | Confirmé avec réserve | Adresse imposée égale à celle de la fiche, dossier `actif` ou `en_attente`, référent notifié (`portail.ts:503-517`, `614-627`). Réserves : le même rôle modifie le courriel de la fiche puis ouvre l'accès, et la modification de la fiche n'est journalisée que par le client ; un compte non vérifié créé par un tiers à l'adresse de la personne bloque l'ouverture du portail → R-07. |
| N-16 | Partiel | Partiel conforme | Faits : identifiant des clôtures imposé (`firestore.rules:918`), `dossierId` du journal d'Ari vérifié (`apps/api/src/ari/routes.ts:186-188`), purge des comptes auto-inscrits sans dossier après 30 jours (`apps/api/src/planifie/quotidien.ts:436-516`), destinataires d'une pré-demande plafonnés à 10 (`portail.ts:436-455`). Restent, comme annoncé : fusion non atomique, archivage de la clôture non imposé. Réserve : `modifiePar` n'est plus public, mais reste lisible par tout compte connecté, bénéficiaire auto-inscrit compris, dans `config/securite` et `config/ari` (`firestore.rules:311`). |
| S-17 | — | Confirmé | `planRevisions.parNom` imposé au nom du profil (`firestore.rules:1140`). |
| S-27 | — | Partiel conforme | Toute pré-demande exige un courriel vérifié (`portail.ts:265-270`) ; plafonds par compte, par IP et global (`limites.ts:181-185`). Une adresse jetable se vérifie en un clic ; le plafond global de 100 par jour peut être consommé par un tiers, ce qui bloque les demandes légitimes du jour. |

## 4. Scénarios concrets

### R-01 — La validation directe d'un pré-dossier lie le compte sans reprise en main (élevé)

- **Où** : `firebase/firestore.rules:696-706` et `770-771` (validation par un client, accueil compris) ;
  `apps/web/src/features/dossiers/pre-dossiers/actions.ts:43-63` ;
  `apps/web/src/features/dossiers/pre-dossiers/DialoguesPreDossier.tsx:108-165`. Le test
  `firebase/tests/dossiers.test.ts:452-460` montre la validation acceptée avec un compte lié.
- **Scénario** (auto-inscription active) :
  1. Un tiers s'inscrit avec l'adresse de la personne et un mot de passe qu'il choisit. La personne reçoit le
     courriel de confirmation de l'organisme et clique : c'est la précondition du constat N-01 d'origine.
  2. Le tiers dépose une pré-demande au nom de la personne, avec cette même adresse.
  3. La personne se présente. L'intervenant ouvre « Valider », lit l'adresse, la personne confirme que c'est la
     sienne, l'intervenant coche la case et valide. La règle est satisfaite : l'adresse de la fiche est bien
     celle du profil.
  4. Le dossier est actif, lié au compte du tiers, dont le mot de passe n'a pas changé et dont les sessions ne
     sont pas révoquées. Le tiers lit les messages, les pièces partagées, les rendez-vous (date, heure, lieu) et
     le plan partagé, aussi longtemps que la personne ne réinitialise pas elle-même le mot de passe.
- La case à cocher est une attestation du personnel : c'est ce que N-02 a retiré de la fusion comme insuffisant.
  La question posée (« cette adresse est-elle la vôtre ? ») reçoit une réponse vraie et ne dit rien du mot de passe.
- Renvoyer l'invitation ensuite ne corrige rien : pour un dossier déjà lié, « Accès au portail » envoie un lien
  sans remplacer le mot de passe ni révoquer les sessions (`portail.ts:522-543`).
- **Correctif proposé** : faire passer par l'API la validation d'un pré-dossier lié à un compte, avec la même
  reprise en main que les deux autres chemins ; ou détacher systématiquement le compte à la validation, puis
  rouvrir le portail par « Accès au portail ». Dans les règles, refuser `pre_dossier` → `actif` ou `en_attente`
  tant que `beneficiaireUid` est renseigné.

### R-02 — La règle de validation compare un champ figé, pas l'adresse du compte (élevé, à rejouer)

- **Où** : `firebase/firestore.rules:574-577`. Le champ `utilisateurs/{uid}.courriel` est écrit à l'inscription
  (`portail.ts:159`) et n'est plus jamais mis à jour ni comparé au jeton (`apps/api/src/lib/acteur.ts:50`).
- **Scénario**, sans aucun clic de la personne :
  1. Le tiers s'inscrit avec l'adresse de la personne : le profil enregistre cette adresse.
  2. Connecté avec le SDK Firebase, il demande le changement d'adresse vers la sienne
     (`verifyBeforeUpdateEmail`), clique le lien reçu chez lui : le compte porte désormais son adresse, vérifiée.
     Le profil Diane garde l'adresse de la personne.
  3. Il dépose la pré-demande au nom de la personne, avec l'adresse de la personne sur la fiche.
  4. À la validation, fiche et profil concordent : la règle passe. Le compte validé se connecte avec l'adresse
     du tiers.
- La fusion n'est pas concernée : elle lit l'adresse réelle du compte (`fusion.ts:183`).
- **Dépend de Firebase** : le changement d'adresse par le client est possible par défaut ; un avis est en principe
  envoyé à l'ancienne adresse. À rejouer sur émulateur.
- **Correctif proposé** : celui de R-01 le rend sans objet. À défaut, comparer dans l'API à l'adresse lue dans
  Firebase, et refuser un bénéficiaire dont le courriel du jeton diffère de celui du profil.

### R-03 — La reprise en main ne neutralise pas tout ce que le créateur du compte a préparé (à rejouer)

- **Où** : `apps/api/src/lib/identite.ts:174-176` (mot de passe et `validSince` seulement) ; après la liaison,
  ni l'API (`apps/api/src/lib/auth.ts:60-71`) ni les règles (`firestore.rules:60-78`) ne comparent l'adresse du
  jeton à quoi que ce soit.
- **Ce qui survit à la reprise, selon le comportement de Firebase** :
  - un lien de **récupération d'adresse** : si le compte a été créé avec l'adresse du tiers puis basculé vers
    celle de la personne, Firebase envoie à l'ancienne adresse un lien qui rétablit celle-ci. Ce lien existe
    précisément pour survivre à un changement de mot de passe. Utilisé après la liaison, il rend le compte, déjà
    lié au dossier réel, à l'adresse du tiers, qui n'a plus qu'à demander un nouveau mot de passe ;
  - un lien de **changement d'adresse** demandé avant la reprise et cliqué après ;
  - un **autre moyen de connexion** lié au compte (téléphone, fournisseur tiers), si le projet en active un ;
  - un **second facteur** inscrit par le tiers : il ne lui donne pas l'accès, mais il empêche la personne
    d'entrer après avoir défini son mot de passe.
- Je n'ai pas pu établir par lecture la durée de vie de ces liens ni leur invalidation au changement de mot de
  passe. Le premier cas me paraît le plus probable.
- **Correctif proposé** : ne jamais réutiliser un compte existant. Le supprimer et en créer un neuf à l'adresse
  de la fiche (comme la branche « compte absent », `portail.ts:589-595`) : nouvel identifiant, donc plus aucun
  lien, facteur ou fournisseur hérité. En complément, refuser dans l'API et les règles un bénéficiaire dont le
  courriel du jeton n'est pas celui du profil.

### R-04 — Compte rattaché : les contenus de l'auteur de la pré-demande entrent comme ceux de la personne (moyen)

- **Où** : `fusion.ts:183-193` (décision), `248-278` (messages), `282-284` et `402-408` (consentement),
  `385-397` (rendez-vous), `217-229` (pièces, visibilité conservée).
- **Scénario** : même précondition que N-01 (le tiers a créé le compte à l'adresse de la personne, qui a cliqué
  le lien de confirmation). Le tiers dépose la pré-demande, coche les partages du consentement, réserve un
  créneau, écrit des messages, dépose des pièces. À la fusion, le compte est rattaché et repris : le tiers perd
  le compte. Mais le dossier réel reçoit son consentement (qui devient « valide » si la cible n'en avait pas, ce
  qui ouvre les rappels et les partages), ses messages et ses pièces, visibles au portail de la personne, et le
  rendez-vous qu'il a réservé, dont il connaît la date, l'heure et le lieu.
- L'interface signale les rendez-vous repris et demande de les vérifier
  (`apps/web/src/features/dossiers/pre-dossiers/regles.ts:107-112`) ; rien de tel pour le consentement et les
  messages.
- **Correctif proposé** : traiter le contenu comme non vérifié même quand le compte est rattaché : consentement
  non importé, réservations annulées ou soumises à confirmation, messages laissés dans le pré-dossier. Le
  rattachement prouve le contrôle de la boîte, pas l'auteur.

### R-05 — Fusion : le fichier d'une pièce de la cible est écrasé avant le contrôle d'existence (faible)

- **Où** : `fusion.ts:208-213` (copie R2 vers `dossiers/{cible}/{id}`) puis `fusion.ts:217-235` (création
  stricte des métadonnées).
- **Scénario** : l'identifiant d'une fiche de pièce est choisi par le client. Si un pré-dossier contient une
  pièce portant l'identifiant d'une pièce de la cible, le fichier de la cible est remplacé par celui du
  pré-dossier, puis le commit échoue (« Les pièces ont été modifiées entre-temps ») et la fusion reste bloquée.
  Les métadonnées de la cible décrivent alors un fichier qui n'est plus le sien.
- Il faut connaître un identifiant de pièce de la cible. Il figure dans les adresses de téléchargement
  (`/api/fichiers/{dossier}/{pièce}`), donc dans l'historique d'un navigateur partagé.
- **Correctif proposé** : vérifier l'absence de `documents/{id}` dans la cible avant toute copie, ou copier sous
  un nouvel identifiant.

### R-06 — Fiches de pièces sans plafond sur un pré-dossier (moyen)

- **Où** : `firebase/firestore.rules:995-1006` (création par le titulaire, sans limite de nombre, identifiant et
  texte libres jusqu'à 2 200 caractères) ; `fusion.ts:198-245` (8 pièces par appel) ;
  `apps/web/src/features/dossiers/pre-dossiers/regles.ts:59` (30 appels par lancement).
- **Scénario** : le titulaire d'un pré-dossier crée quelques milliers de fiches de pièces sans fichier. Chaque
  lancement de la fusion en déplace 240 dans le dossier réel, puis échoue (« La fusion n'a pas pu être
  terminée »). Les fiches déjà déplacées restent dans la cible, masquées au portail mais visibles de l'équipe, et
  aucune règle ne permet de les supprimer (`firestore.rules:1022`). Le même geste consomme le quota d'écritures.
- **Correctif proposé** : plafonner le nombre de pièces d'un pré-dossier (compteur tenu par l'API, ou création
  des fiches du portail par l'API seulement), et refuser la fusion au-delà d'un seuil en renvoyant vers le refus.

### R-07 — « Accès au portail » bloqué par un compte non vérifié créé par un tiers (faible)

- **Où** : `portail.ts:552-557`.
- **Scénario** : un tiers s'inscrit avec l'adresse de la personne sans jamais confirmer. Quand l'équipe veut
  ouvrir le portail à cette adresse, l'API refuse (« Ce compte n'a pas confirmé son adresse »). Le blocage dure
  jusqu'à la purge du compte, 30 jours après sa création, et le tiers peut recommencer.
- Depuis la reprise en main, ce refus ne protège plus rien : le lien de définition du mot de passe ne part qu'à
  l'adresse, comme pour un compte neuf.
- **Correctif proposé** : reprendre aussi un compte non vérifié, ou le supprimer et le recréer (voir R-03).

### R-08 — Points divers

- **Règle de validation contournable par un pilote** : `pre_dossier` → `clos` puis réouverture → `actif` ne passe
  pas par `compteConcordant` (`firestore.rules:711-715`, `745-747`, `770`). Réservé à un rôle de pilotage, donc
  pas un chemin d'attaque externe.
- **Renvoi à une route qui n'existe pas** : le commentaire de la règle et un test parlent de « retirer l'accès au
  portail (API) » (`firestore.rules:572-573`, `firebase/tests/dossiers.test.ts:441`). Aucune route ne détache un
  compte hors fusion : un pré-dossier dont le compte n'est pas celui de la personne ne peut qu'être refusé ou
  fusionné.
- **Échec du commit final de la fusion après la reprise** (`fusion.ts:472-481`) : le compte est réinitialisé et
  le courriel envoyé, mais rien n'est lié ; chaque nouvel essai renvoie un courriel. Sans gravité, déroutant
  pour la personne.
- **Purge des comptes auto-inscrits** (`quotidien.ts:486-505`) : le compte d'authentification est supprimé avant
  le profil ; si le profil a changé entre-temps (pré-demande en cours), il reste un profil et un pré-dossier
  sans compte.
- **Rattrapage des pièces** borné à 200 (`fusion.ts:294-300`) : au-delà, des pièces déplacées visibles par un
  appel antérieur ne seraient pas masquées. Cas très étroit.

## 5. Régressions et parcours légitimes touchés

- R-07 : ouverture du portail bloquée par un compte tiers non vérifié.
- Validation d'un pré-dossier impossible si la personne ne se souvient pas de l'adresse de son compte : seul le
  super administrateur lit `utilisateurs/{uid}` (`firestore.rules:285-289`), l'accueil ne peut ni voir l'adresse
  attendue ni fusionner.
- Titulaire d'un dossier `en_attente` : plus de lecture des créneaux ni de réservation (`firestore.rules:1319`,
  `portail.ts:683`). Voulu d'après les commentaires ; à confirmer avec l'organisme.
- Réduction d'un partage sur un dossier clos (voir N-09).
- Aucun droit élargi relevé dans les règles relues. Les pages non connectées passent bien par
  `/api/public/config` (`apps/web/src/lib/config-publique.ts:19-21`) et les lectures de `config/*` n'ont lieu
  qu'une fois connecté (`apps/web/src/lib/auth/AuthProvider.tsx:226-245`).

## 6. Ce que la lecture ne permet pas de trancher

- **Firebase Authentication** : durée de vie et invalidation des liens de récupération et de changement
  d'adresse après un changement de mot de passe (R-03) ; possibilité de changer d'adresse depuis le client et
  avis envoyé à l'ancienne adresse (R-02) ; fournisseurs de connexion activés ; inscription côté client et
  connexion anonyme désactivées ou non (elles suffiraient à lire `config/*`, voir N-07).
- **Émulateur** : R-01 se rejoue avec les seules règles ; R-02 et R-03 demandent l'émulateur d'authentification,
  dont le comportement sur les liens d'action peut différer de la production.
- **Production** : présence de comptes auto-inscrits ou de pré-dossiers créés quand le module était actif ;
  dossiers déjà effacés avant l'ajout de `clotures` (N-06) ; consommation réelle des quotas.
- **Budget des règles** : la validation d'un pré-dossier cumule plusieurs lectures (`compteConcordant`, équipe,
  consentement) ; les 361 tests passent, les cas limites combinés n'ont pas été cherchés.
- **Non relu** : écrans d'administration (bascule du portail, configuration d'Ari), `apps/api/src/ari/` hors
  choix du fournisseur et journal, scripts.

## 7. Écarts avec `SUIVI.md`

| N° | Suivi | Relecture | Écart |
| :-- | :-- | :-- | :-- |
| N-01 | Corrigé | Insuffisant | « À chaque liaison » est faux : la validation directe lie sans reprise (R-01). |
| N-02 | Partiel | Contournable | La règle de validation se contourne par un changement d'adresse du compte (R-02). |
| N-03, N-04, N-05 | Corrigé | Insuffisant | Vrai pour un compte détaché seulement ; un compte rattaché fait entrer les contenus du tiers (R-04). |
| N-07 | Partiel | Partiel, plus large | Messages et fiches de pièces sans plafond, lectures sans plafond pour tout compte connecté. |
| N-11 | Corrigé | Confirmé avec réserve | Les fiches de pièces ne sont pas plafonnées (R-06). |
| N-15 | Corrigé | Confirmé avec réserve | Blocage par un compte tiers non vérifié (R-07). |

Les autres lignes du suivi concordent avec la relecture.

## 8. Avis et ordre de traitement

**Ne pas activer `autoInscription`.** Avant de l'envisager :

1. R-01 et R-02 : la validation d'un pré-dossier lié à un compte passe par l'API avec reprise en main, ou
   détache le compte ; la règle refuse la transition tant qu'un compte est lié.
2. R-03 : supprimer et recréer le compte au lieu de le réutiliser, dans « Accès au portail » et dans la fusion ;
   rejouer les liens de récupération et de changement d'adresse sur émulateur.
3. R-04 : décider ce que la fusion reprend quand le compte est rattaché (au minimum le consentement et les
   rendez-vous réservés).
4. R-06 : plafonner les fiches de pièces d'un pré-dossier.
5. R-05, R-07, R-08.
6. Mettre à jour `SUIVI.md` : N-01, N-03, N-04 et N-05 ne devraient pas y figurer comme « Corrigé ».

Module désactivé, vérifier dès maintenant en production s'il existe des pré-dossiers ou des comptes
auto-inscrits : ils restent validables et fusionnables, donc exposés à R-01 et R-04.
