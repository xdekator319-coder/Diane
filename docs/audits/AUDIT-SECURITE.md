# Audit de sécurité et de confidentialité — Diane

> Audit indépendant, défensif, en lecture seule sur le code. Aucun fichier existant n'a été modifié, aucun commit, aucun déploiement.
> Ce document ne contient aucun secret, aucun identifiant de test ni aucune donnée personnelle.

---

## 1. Synthèse

**Niveau de risque global : MOYEN à ÉLEVÉ.**

Le socle de contrôle d'accès est solide :

- les règles Firestore refusent par défaut et vérifient le profil, la concordance du rôle, le compte actif et le TOTP du personnel ;
- les jetons sont vérifiés rigoureusement contre le JWKS ;
- la CSP utilise un nonce renouvelé à chaque requête ;
- les fichiers sont servis de façon défensive ;
- il n'y a aucun secret dans l'historique.

Les faiblesses tiennent moins à un contournement direct qu'à des **chaînes de liaison inter-dossiers** :

- comptes rattachés sans vérification ;
- `referentId` et `equipeIds` arbitraires ;
- export fondé sur `equipeIds` seul.

Elles permettent à un tiers d'accéder au dossier d'une personne. Dans un contexte de violence conjugale, la localisation d'une personne est un risque grave. S'y ajoutent :

- des lectures plus larges que la matrice d'accès (rendez-vous, notes confidentielles) ;
- un journal d'audit falsifiable ;
- une exposition au déni de service sur les quotas gratuits ;
- des écarts de conformité (Loi 25 / LPRPDE) : résidence des données, IA tierce, effacement, rappels par courriel.

| Gravité | Nombre |
| :-- | --: |
| Critique | 0 |
| Élevé | 1 |
| Moyen | 14 |
| Faible | 12 |
| Informatif | 9 |
| **Total** | **36** |

---

## 2. Périmètre, méthode et modèle de menace

### 2.1 Périmètre

| Composant | Éléments examinés |
| :-- | :-- |
| Règles Firestore | `firebase/firestore.rules` et les 188 tests de `firebase/tests/` |
| API | Worker Cloudflare (Hono) `apps/api/src` : authentification, routes portail, fusion, administration, fichiers R2, Ari, tâches planifiées, courriel, limites |
| Web | `apps/web/src` (Next.js en export statique, PWA) : session, verrouillage, cache hors ligne, service worker, exports CSV, notifications, rendu Markdown |
| Partagé | `packages/shared` : schémas, filtre de données personnelles d'Ari |
| Chaîne d'approvisionnement | CI GitHub, historique git, `.gitignore`, `npm audit --omit=dev`, scripts d'exploitation |
| Documentation | `docs/ARCHITECTURE.md`, `docs/DEPLOIEMENT.md` |
| Production | Configuration déployée observée uniquement par des requêtes GET/HEAD bénignes |

### 2.2 Méthode

1. Revue manuelle du code et des règles.
2. Preuves de concept minimales et non destructives, menées en local uniquement :
   - **Règles :** projet d'émulateur isolé et distinct du projet de recette, avec données synthétiques. Aucune donnée de recette n'a été lue ni modifiée.
   - **API :** Worker local avec les comptes de recette, en requêtes de lecture ou en requêtes refusées. Aucune écriture.
3. Production : en-têtes et réponses de `/`, `/connexion/`, `/api/sante`, `/api/moi` (sans jeton), `/manifest.webmanifest` et `/sw.js`. Aucune tentative d'intrusion, de force brute, de création de compte ni d'envoi de charge utile.
4. Hors périmètre, car couverts par l'audit qualité : qualité de code générale, accessibilité, performance.

### 2.3 Modèle de menace

| Acteur | Capacités supposées |
| :-- | :-- |
| Anonyme sur Internet | Accède aux routes publiques (`/inscription`, `/api/sante`) et à la clé API Firebase publique. |
| Agresseur d'une bénéficiaire | Connaît l'identité de la victime (nom, date de naissance, courriel) et cherche à la localiser : rendez-vous, adresse, lieux. **Menace principale.** |
| Bénéficiaire malveillant | Compte authentifié. |
| Bénévole curieux ou compromis | Rôle de personnel le plus faible. |
| Personnel interne (accueil, intervenant, admin) | Peut dépasser son besoin d'en connaître ou abuser de ses fonctions (prise de contrôle de compte). |
| Appareil perdu ou volé | Accès physique à un navigateur ayant servi à une session. |
| Fournisseurs tiers | Firebase, Cloudflare, Resend, fournisseurs d'IA. |

---

## 3. Constats

Convention de statut :

- **confirmé** : reproduit localement, ou certain à la lecture du code ;
- **à confirmer** : dépend d'une configuration non observable sans test actif.

### S-01 — Rattachement d'un compte auto-inscrit non vérifié au dossier réel d'une personne

- **Gravité :** Élevé
- **Statut :** confirmé (lecture du code ; chaîne non rejouée dynamiquement pour ne pas altérer les données de recette)
- **Emplacement :**
  - `apps/api/src/routes/portail.ts:93-161` (`/inscription`)
  - `portail.ts:236-433` (`/pre-demande`)
  - `portail.ts:439-550`, en particulier `483-504` (`/acces`)
  - `apps/api/src/routes/fusion.ts:164-180`

**Description.** Lorsque le module `autoInscription` est actif, `/inscription` crée un compte bénéficiaire avec `courrielVerifie:false`. `/pre-demande` n'exige pas de courriel vérifié. Deux chemins rattachent ensuite ce compte à un dossier existant :

- **Fusion** (`fusion.ts:164-180`) : le `beneficiaireUid` du pré-dossier est reporté sur le dossier cible. L'accueil peut fusionner via le pilotage `validation_pre_dossier`.
- **`/acces`** (`portail.ts:483-504`) : le personnel peut rattacher un compte bénéficiaire existant sans `dossierId`, y compris un compte auto-inscrit et non vérifié, s'il porte le courriel saisi.

Ni la vérification du courriel ni une confirmation d'identité par le personnel ne sont exigées.

**Scénario d'exploitation.**

1. L'agresseur s'inscrit avec une adresse qu'il contrôle, ou avec une adresse proche de celle de la victime.
2. Il dépose une pré-demande au nom de la victime.
3. La détection de doublons propose la fusion avec le dossier réel. Un membre du personnel pressé fusionne. Variante : le personnel ouvre l'accès portail avec l'adresse pré-enregistrée.
4. L'agresseur voit le portail de la victime : rendez-vous (dates, lieux), plan d'intervention, messages, documents.

**Impact.** Divulgation du dossier et localisation de la victime. Le risque pour l'intégrité physique est grave.

- **Condition :** module `autoInscription` actif. Il est désactivé par défaut, mais un admin disposant de `basculePortail` peut l'activer (`routes/admin-config.ts`).

**Correctif.**

1. Dans `/acces` et dans la fusion, refuser de rattacher un compte dont `emailVerified !== true`, en lisant l'Identity Toolkit `accounts:lookup`.
2. Refuser aussi si le compte a été auto-inscrit (champ `origine: 'auto-inscription'` à écrire dans `/inscription`), sauf case explicite « identité vérifiée en personne » cochée par le personnel et journalisée.
3. Dans `fusion.ts`, ne **jamais** reporter `beneficiaireUid` automatiquement. Exiger une étape distincte « ouvrir l'accès portail », qui crée un nouveau compte, ou ne rattache un compte existant qu'aux conditions des points 1 et 2.
4. À tout rattachement, révoquer les sessions (`validSince`) et forcer une réinitialisation du mot de passe envoyée à l'adresse figurant **au dossier**.
5. Restreindre l'activation de `autoInscription` au superadmin.

**Test de non-régression.** Test d'API :

- un compte créé par `/inscription` (non vérifié), puis `/acces` sur un dossier avec la même adresse, renvoie 409 ou 422 ;
- la fusion d'un pré-dossier dont le `beneficiaireUid` n'est pas vérifié laisse `dossiers/{cible}.beneficiaireUid` inchangé.

---

### S-02 — L'accueil ou un intervenant pilote peut désigner n'importe quel utilisateur comme référent

- **Gravité :** Moyen
- **Statut :** confirmé (PoC B1)
- **Emplacement :** `firebase/firestore.rules:410-415` (`equipeInitialeAutorisee`) et `459-469` (`accueilPilotageAutorise`)

**Description.** La règle vérifie que `referentId` figure dans `equipeIds`, mais jamais que ce uid est un **intervenant actif**. On peut donc y placer un bénéficiaire tiers, un bénévole ou soi-même. Tout uid présent dans `equipeIds` obtient les droits « équipe » sur le dossier dans les règles comme dans l'API (voir S-03).

**Preuve (émulateur isolé).** B1 : un compte accueil met à jour un dossier avec `referentId` et `equipeIds` égaux au uid d'**un autre bénéficiaire**. Résultat : AUTORISÉ.

**Impact.** Escalade horizontale : un compte quelconque devient membre de l'équipe d'un dossier.

**Correctif.** Dans les deux fonctions :

```
&& get(/databases/$(database)/documents/utilisateurs/$(request.resource.data.referentId)).data.role == 'intervenant'
&& get(/databases/$(database)/documents/utilisateurs/$(request.resource.data.referentId)).data.actif == true
```

Pour les autres entrées de `equipeIds` ajoutées par diff (`request.resource.data.equipeIds.toSet().difference(resource.data.equipeIds.toSet())`), limiter l'ajout à un seul uid par écriture et vérifier son rôle de la même façon : les boucles sont impossibles dans les règles. Variante : déplacer l'affectation dans une route d'API qui valide les rôles.

**Test de non-régression.** `firebase/tests` :

- accueil : `referentId` = bénéficiaire → `assertFails` ;
- `referentId` = bénévole → `assertFails` ;
- `referentId` = intervenant actif → `assertSucceeds`.

---

### S-03 — Export de dossier autorisé sur `equipeIds` seul, rendez-vous non filtrés

- **Gravité :** Moyen
- **Statut :** confirmé (lecture du code ; PoC API : un bénévole hors équipe reçoit 404, l'autorisation repose donc uniquement sur l'appartenance)
- **Emplacement :** `apps/api/src/routes/admin-dossiers.ts:206-274`

**Description.** La route `/api/admin/dossiers/:id/export` est accordée si `superadmin || dossier.equipeIds.includes(uid)`, sans vérifier que l'appelant est du personnel ni qu'il possède `peut('dossier.lireBase')`. La réponse contient :

- le document dossier brut ;
- **tous** les `rendezVous` liés, sans filtrage ;

alors que les sous-collections, elles, sont filtrées par `peut()`.

**Scénario.** Combiné à S-02 : l'accueil, par erreur ou par malveillance, ajoute un bénévole ou un bénéficiaire tiers à l'équipe. Ce compte appelle l'export et obtient l'identité, les coordonnées et l'agenda complet.

**Impact.** Divulgation massive d'un dossier à un rôle non habilité.

**Correctif.**

```ts
if (!(moi.role === 'superadmin' ||
      (estPersonnel(moi.role) && moi.role !== 'benevole' &&
       dossier.equipeIds.includes(moi.uid) && peut(moi, 'dossier.lireBase', dossier)))) {
  return c.json({ erreur: 'introuvable' }, 404);
}
// rendez-vous : appliquer le même filtre que la lecture (peut('rdv.lire', …))
```

Journaliser l'export côté serveur avec le nombre d'éléments exportés.

**Test de non-régression.** Test d'API :

- bénéficiaire ou bénévole présent dans `equipeIds` → 404 ;
- intervenant de l'équipe → 200, et les rendez-vous non visibles pour lui sont absents.

---

### S-04 — Déni de service non authentifié sur le quota gratuit de Firestore

- **Gravité :** Moyen
- **Statut :** confirmé (lecture du code ; aucun test de charge effectué)
- **Emplacement :**
  - `apps/api/src/lib/limites.ts` (incrément systématique)
  - `apps/api/src/routes/portail.ts:93-161` (limite écrite avant la vérification du module)
  - `wrangler` : liaison `LIMITE_RAFALE` absente

**Description.** Chaque appel à `/inscription` écrit un compteur `limites/{portee}_{hmac}_{fenetre}` **avant** de vérifier que le module est actif. L'écriture a lieu même lorsque la limite est déjà dépassée. Ordres de grandeur sur le plan gratuit :

- Firestore Spark : 20 000 écritures par jour ;
- Workers : 100 000 requêtes par jour.

Environ 20 000 requêtes anonymes, réparties sur plusieurs IP, suffisent donc à épuiser les écritures du jour et à rendre l'application inutilisable pour tout le personnel. Un utilisateur authentifié peut obtenir le même effet en inondant l'audit, les notifications et les messages, que les règles n'encadrent pas en débit.

**Impact.** Indisponibilité du service de gestion des dossiers jusqu'à la réinitialisation quotidienne.

**Correctif.**

1. Configurer la liaison `LIMITE_RAFALE` (Workers Rate Limiting) **et** une règle de limitation de débit du WAF Cloudflare sur `/api/portail/*`.
2. Dans `/inscription`, vérifier `autoInscription.actif` **avant** toute écriture.
3. Dans `limites.ts`, ne plus écrire au-delà du plafond : lire d'abord, ou s'appuyer sur la liaison seule.
4. Activer les alertes de budget et de quota Firebase.
5. Prévoir le passage au plan Blaze avec un plafond budgétaire.

**Test de non-régression.** Test unitaire de `limites.ts` : au-delà du plafond, aucune écriture n'est émise (simulacre de `commit`). Test d'API : module inactif → 404 sans appel à Firestore.

---

### S-05 — Journal d'audit falsifiable et non exhaustif

- **Gravité :** Moyen
- **Statut :** confirmé (PoC E1)
- **Emplacement :** `firebase/firestore.rules:268-290` (`match /audit/{id}`)

**Description.** Tout utilisateur valide, bénéficiaire compris, peut créer des entrées d'audit dont `acteurNom`, `action`, `cible` et `details` sont libres. Seul `acteurId == request.auth.uid` est vérifié. Par ailleurs, la journalisation des mutations faite par le client est optionnelle : rien n'impose qu'une modification sensible produise une entrée.

**Preuve.** E1 : un bénéficiaire crée une entrée `action: "effacement"`, `acteurNom: "Super Administrateur"`, ciblant un dossier tiers, avec le détail « Effacement définitif terminé ». Résultat : AUTORISÉ.

**Impact.** Le journal perd sa valeur probante pour les enquêtes sur les incidents de confidentialité (Loi 25, art. 3.5 et suivants). Il peut aussi servir à brouiller des traces ou à inonder (S-04).

**Correctif.**

```
allow create: if valide()
  && request.resource.data.acteurNom == moi().prenom + ' ' + moi().nom
  && request.resource.data.acteurRole == moi().role
  && request.resource.data.action in ['consultation', 'export_csv', /* actions client seulement */]
  && request.resource.data.details.size() <= 500
  && (moi().role != 'beneficiaire' || request.resource.data.cible.dossierId == moi().dossierId);
```

Les actions sensibles (effacement, fusion, rôles, MFA) doivent être journalisées **uniquement par l'API**, avec un champ `source: 'serveur'` interdit au client. Pour les mutations client critiques, exiger un `auditId` dans le document et vérifier `existsAfter(/databases/$(database)/documents/audit/$(request.resource.data.auditId))`.

**Test de non-régression.** Bénéficiaire avec `action: 'effacement'` → `assertFails`. `acteurNom` différent du profil → `assertFails`.

---

### S-06 — Notifications arbitraires vers n'importe quel utilisateur, expéditeur invisible

- **Gravité :** Moyen
- **Statut :** confirmé (PoC A1, A2 et A3)
- **Emplacement :**
  - `firebase/firestore.rules:295-344`
  - `apps/web/src/features/notifications/logique.ts` (`estLienInterne`)

**Description.**

- Tout le personnel, **bénévoles compris**, peut créer une notification vers n'importe quel `destinataireId`, même un uid inexistant, avec type, titre et corps libres.
- Un bénéficiaire peut notifier un intervenant de son équipe.
- La règle valide `lien` avec `^/([^/].*)?$`, qui accepte `/\evil.example`. Certains navigateurs normalisent ce lien en `//evil.example`, donc vers un hôte externe.
- Le client bloque ce cas (`estLienInterne` rejette `\` et les caractères de contrôle). La défense n'existe donc que d'un côté.
- L'interface n'affiche jamais l'expéditeur.

**Preuves.**

| Test | Action | Résultat |
| :-- | :-- | :-- |
| A1 | Bénévole vers un bénéficiaire quelconque, type « consentement », titre d'hameçonnage, `lien "/\evil.example/x"` | AUTORISÉ |
| A2 | Bénévole vers un uid inexistant | AUTORISÉ |
| A3 | Bénéficiaire vers un intervenant, `lien "/\evil.example"` | AUTORISÉ |

**Impact.** Hameçonnage interne crédible, avec une notification « officielle » d'apparence légitime. Harcèlement d'un bénéficiaire par un bénévole. Redirection ouverte si un autre client, ou une future version, ne reproduit pas le filtre.

**Correctif.**

```
&& request.resource.data.lien.matches('^/([^/\\\\][^\\\\\\s]*)?$')   // interdit « \ » et les espaces
&& (moi().role != 'benevole' || request.resource.data.type == 'tache')
&& (request.resource.data.destinataireId == request.auth.uid
    || exists(/databases/$(database)/documents/equipe/$(request.resource.data.destinataireId))
    || (request.resource.data.dossierId is string
        && request.auth.uid in get(/databases/$(database)/documents/dossiers/$(request.resource.data.dossierId)).data.equipeIds))
```

Afficher le nom de l'expéditeur, résolu depuis `emetteurId` et non depuis un champ libre, dans le centre de notifications.

**Test de non-régression.**

- `lien: '/\\x'` → `assertFails` ;
- bénévole avec `type: 'consentement'` → `assertFails` ;
- destinataire hors périmètre → `assertFails`.

---

### S-07 — Rendez-vous lisibles hors du périmètre autorisé

- **Gravité :** Moyen
- **Statut :** confirmé (PoC F1 et `poc-rdv`)
- **Emplacement :** `firebase/firestore.rules:883-887` (`match /rendezVous/{id}`, `allow read`)

**Description.** La lecture est accordée :

- au superadmin ;
- à **tout admin**, même avec `permissions.dossiers == 0` ;
- à **tout intervenant**, même quand `config/securite.partageEquipeBase == false` et qu'il n'appartient pas à l'équipe du dossier ;
- à l'accueil.

Les rendez-vous contiennent `beneficiaireNom`, `lieu` (dont `domicile` avec adresse) et `notesLogistiques`.

**Preuves.**

| Test | Résultat |
| :-- | :-- |
| F1 : admin `dossiers=0` lit un rendez-vous nominatif | AUTORISÉ |
| `poc-rdv` : avec `partageEquipeBase=false`, un intervenant hors équipe lit le dossier | 403 |
| `poc-rdv` : le même intervenant lit le rendez-vous | 200 |
| `poc-rdv` : le même intervenant liste tout l'agenda | 200 |

**Impact.** Le cloisonnement promis par la matrice d'accès (`ARCHITECTURE.md` §3.2) est contourné par l'agenda, qui révèle qui est suivi, quand et où.

**Correctif.**

```
allow read: if estSuperadmin()
  || (estAdmin() && moi().permissions.dossiers >= 1)
  || (estIntervenant() && (request.auth.uid in resource.data.intervenantIds
        || (partageEquipeBase() && request.auth.uid in dossierDe(resource).equipeIds)))
  || (estAccueil() && resource.data.categorie in ['accueil', 'collectif'])
  || (estBeneficiaire() && resource.data.beneficiaireUid == request.auth.uid && resource.data.visiblePortail);
```

Côté client, faire correspondre les requêtes de liste (`where('intervenantIds', 'array-contains', uid)`), puisque les règles ne filtrent pas.

**Test de non-régression.** Avec `partageEquipeBase=false`, un intervenant hors équipe : `get` → `assertFails`, liste non filtrée → `assertFails`. Admin `dossiers=0` → `assertFails`.

---

### S-08 — Notes confidentielles lisibles par un membre du « cercle » sorti de l'équipe

- **Gravité :** Moyen
- **Statut :** confirmé (PoC C1)
- **Emplacement :** `firebase/firestore.rules:699-744` (`match /notes/{noteId}`)

**Description.** Une note `confidentialite: 'confidentielle'` est lisible par tout intervenant listé dans `cercle`, **sans** vérifier qu'il appartient encore à `equipeIds`. Quand quelqu'un quitte l'équipe, le cercle n'est pas révoqué.

**Preuve.** C1 : un intervenant présent dans `cercle` mais pas dans l'équipe lit la note. Résultat : AUTORISÉ.

**Impact.** Un ancien intervenant conserve l'accès aux notes les plus sensibles.

**Correctif.** Ajouter `&& request.auth.uid in get(/databases/$(database)/documents/dossiers/$(dossierId)).data.equipeIds` à la branche « cercle ». Lors du retrait d'un membre de l'équipe, côté API ou client, retirer aussi son uid des `cercle`.

**Test de non-régression.** Intervenant dans `cercle` mais hors `equipeIds` → `assertFails`.

---

### S-09 — Le personnel peut prendre le contrôle d'un compte via le lien de réinitialisation renvoyé

- **Gravité :** Moyen
- **Statut :** confirmé (lecture du code)
- **Emplacement :**
  - `apps/api/src/routes/portail.ts:474` et `546` (`/acces`)
  - `apps/api/src/routes/admin-utilisateurs.ts` (création de personnel, réinitialisation)

**Description.** Quand aucun courriel n'est envoyé (fournisseur non configuré ou option choisie), `/acces` renvoie **à l'accueil ou à l'intervenant** le lien de définition du mot de passe du bénéficiaire. Côté administration, le lien est toujours renvoyé au superadmin.

**Scénario.** Un membre du personnel ouvre ou rouvre l'accès d'un bénéficiaire, utilise lui-même le lien, puis se connecte au portail sous l'identité du bénéficiaire. Il peut ainsi envoyer des messages en son nom ou accepter un consentement.

**Impact.** Usurpation d'identité et non-répudiation compromise. Le risque d'abus interne est réel dans le secteur.

**Correctif.**

1. Ne renvoyer le lien au personnel que si l'envoi par courriel est impossible, et seulement après une confirmation explicite.
2. Dans ce cas, journaliser côté serveur « lien remis en main propre ».
3. Faire expirer le lien rapidement.
4. Notifier le bénéficiaire, par courriel ou au portail, de toute réinitialisation.
5. Mieux : un code à usage unique affiché une seule fois et lié à la session du bénéficiaire.

**Test de non-régression.** Test d'API : avec courriel configuré, la réponse de `/acces` ne contient pas de champ `lien`.

---

### S-10 — Enrôlement du second facteur « au premier usage » et fenêtre de jeton après réinitialisation

- **Gravité :** Moyen
- **Statut :** confirmé (lecture du code)
- **Emplacement :**
  - `apps/api/src/lib/auth.ts` (absence de contrôle `validSince` / `auth_time`)
  - `apps/api/src/routes/admin-utilisateurs.ts` (réinitialisation MFA)
  - écran d'enrôlement web

**Description.**

- Un compte de personnel sans facteur, qu'il soit neuf ou réinitialisé, peut enrôler un TOTP sur la seule base du mot de passe ou du lien de réinitialisation. Quiconque intercepte le lien d'accueil ou connaît le mot de passe devient titulaire du second facteur.
- La réinitialisation MFA révoque les sessions côté Firebase, mais l'API ne vérifie pas `validSince`. Un jeton d'ID déjà émis reste accepté par l'API jusqu'à son expiration, au plus une heure.
- La désactivation d'un compte, elle, est immédiate, car l'API relit le profil.

**Impact.** Prise de contrôle d'un compte de personnel au moment le plus vulnérable de son cycle de vie.

**Correctif.**

1. Après une réinitialisation MFA ou la création d'un compte, exiger un code d'enrôlement à usage unique remis hors bande par le superadmin, ou une vérification du courriel suivie d'un délai.
2. Dans `auth.ts`, comparer `auth_time` à un champ `utilisateurs/{uid}.sessionsRevoqueesLe`, écrit lors de la réinitialisation MFA ou de la révocation, et refuser les jetons antérieurs.
3. Notifier l'utilisateur par courriel de tout enrôlement d'un facteur.

**Test de non-régression.** Test unitaire de `auth.ts` : un jeton dont `auth_time` est antérieur à `sessionsRevoqueesLe` → 401.

---

### S-11 — Ari : données personnelles transmises à des fournisseurs d'IA hors Canada

- **Gravité :** Moyen
- **Statut :** confirmé (code) ; les conditions contractuelles des fournisseurs sont **à confirmer**
- **Emplacement :**
  - `apps/api/src/ari/routes.ts`
  - `apps/api/src/ari/invites.ts`
  - `packages/shared/src/ari.ts` (filtre par expressions régulières)
  - `apps/web/src/features/ari/contexte.ts`
  - `PanneauAriDossier.tsx`

**Description.** Le contexte de dossier envoyé à Ari est pseudonymisé côté client, et un filtre serveur masque le courriel, le téléphone, le NAS, la RAMQ, le code postal et l'adresse. Il **ne** traite **pas** :

- les noms de tiers (conjoint, enfants, employeurs) présents dans le texte libre des notes d'équipe et des messages ;
- les détails circonstanciés, qui sont réidentifiants.

Les notes confidentielles sont bien exclues côté client. Ces textes partent :

- vers Workers AI, l'option par défaut ;
- vers Gemini (`generativelanguage.googleapis.com`), dont le niveau gratuit permet à Google d'utiliser les données pour améliorer ses produits ;
- vers Anthropic.

Ce sont des communications hors Québec.

**Impact.** Communication de renseignements sensibles hors Québec sans évaluation des facteurs relatifs à la vie privée (EFVP, Loi 25, art. 17), avec un risque de réutilisation par le fournisseur.

**Correctif.**

1. Interdire `gemini` lorsque la clé est de niveau gratuit, ou n'autoriser que les offres payantes sans entraînement ; le documenter dans la configuration.
2. Maintenir `contexteDossier` désactivé par défaut et conditionner son activation à une EFVP consignée (champ `config/ari.efvpLe`).
3. Ajouter au filtre un masquage des noms propres présents dans le dossier : liste des membres du foyer et des contacts, remplacés par des jetons.
4. Afficher à l'intervenant quel fournisseur reçoit les données.

**Test de non-régression.** Test unitaire du pseudonymiseur : un nom de membre du foyer présent dans une note est remplacé dans la charge envoyée.

---

### S-12 — Résidence des données au Canada surévaluée dans la documentation

- **Gravité :** Moyen (conformité)
- **Statut :** à confirmer (dépend des régions effectivement configurées)
- **Emplacement :**
  - `docs/ARCHITECTURE.md` §1 (« résidence des données au Canada »)
  - configuration R2 et `wrangler`
  - Firebase Auth

**Description.** Firestore peut être en `northamerica-northeast1`, mais :

| Service | Localisation |
| :-- | :-- |
| Firebase Authentication / Identity Platform | Global (États-Unis) |
| R2 avec indication `ENAM` | Indication d'emplacement nord-américaine, pas une juridiction canadienne |
| Journaux Workers et exécution | Mondiale |
| Resend (courriel) | États-Unis |
| Fournisseurs d'IA | Voir S-11 |

**Impact.** Information inexacte aux personnes concernées et à l'organisme. Transferts hors Québec non évalués (Loi 25, art. 17 ; LPRPDE, principe 4.1.3).

**Correctif.**

1. Corriger la documentation en listant chaque sous-traitant et sa localisation.
2. Réaliser et consigner une EFVP.
3. Pour R2, utiliser une juridiction contrôlée si elle est offerte, sinon documenter le risque.
4. Mettre à jour la politique de confidentialité affichée au portail.

**Test de non-régression.** Revue documentaire : liste des sous-traitants tenue à jour dans `docs/` et vérifiée à chaque ajout de service.

---

### S-13 — Effacement incomplet et durées de conservation non définies

- **Gravité :** Moyen (conformité)
- **Statut :** confirmé (lecture du code)
- **Emplacement :** `apps/api/src/routes/admin-dossiers.ts:38-166`

**Description.** L'effacement d'un dossier purge les sous-collections et R2, mais **pas** :

- le compte Auth et le profil `utilisateurs/{uid}` du bénéficiaire : désactivés, ils conservent nom et courriel ;
- les entrées d'audit, qui contiennent le **texte du motif** d'effacement, potentiellement nominatif ;
- le pré-dossier source fusionné et ses sous-collections (`foyer`, `contacts`, `messages`, non purgés par `fusion.ts`) ;
- les notifications sans `dossierId`.

Aucune durée de conservation n'est appliquée à `audit`, `notifications` et `courriels` (pas de TTL sur Spark).

**Impact.** Non-respect du droit à l'effacement et de la limitation de la conservation (Loi 25, art. 23 et 28.1 ; LPRPDE, principe 4.5).

**Correctif.**

1. Supprimer le compte Auth et anonymiser le profil (`nom`, `prenom`, `courriel` remplacés par `null`).
2. Purger le pré-dossier fusionné et ses sous-collections, dans `fusion.ts` au moment de la fusion et lors de l'effacement.
3. Remplacer le motif par une catégorie fermée dans l'audit.
4. Ajouter une tâche planifiée de purge (audit au-delà de N années, notifications lues au-delà de 90 jours, `courriels` au-delà de 30 jours) et documenter les durées.

**Test de non-régression.** Test d'intégration sur émulateur : après effacement, aucun document ne contient le `dossierId` ni l'uid du bénéficiaire hors de l'entrée d'audit minimale, et `accounts:lookup` renvoie « introuvable ».

---

### S-14 — Appareil perdu : cache Firestore en clair, verrouillage sans purge

- **Gravité :** Moyen
- **Statut :** confirmé (lecture du code)
- **Emplacement :**
  - `apps/web/src/lib/auth/VerrouillageInactivite.tsx`
  - `apps/web/src/lib/hors-ligne/chiffrement.ts`
  - initialisation Firestore (`persistentLocalCache`)

**Description.**

- Le cache IndexedDB de Firestore (dossiers et notes consultés) n'est pas chiffré.
- Le verrouillage après inactivité masque l'interface sans purger le cache, et **ne se déclenche pas hors ligne**.
- La file de téléversement est chiffrée en AES-GCM, mais la clé non extractible réside dans la même base IndexedDB. Elle ne protège donc pas contre une analyse du disque ou un profil de navigateur copié.
- La purge à la déconnexion est correcte.

**Impact.** Vol d'un poste ou d'une tablette partagée resté connecté : lecture des dossiers mis en cache.

**Correctif.**

1. Verrouiller aussi hors ligne.
2. Après N minutes de verrouillage, appeler la purge de session (`clearIndexedDbPersistence`).
3. Proposer un mode « poste partagé » sans cache persistant (`memoryLocalCache`), activé par défaut pour l'accueil et les bénévoles.
4. Documenter l'exigence de chiffrement du disque et de verrouillage du système dans la politique d'usage.

**Test de non-régression.** Test de composant : hors ligne, l'inactivité déclenche le verrouillage ; au-delà du délai, la fonction de purge est appelée.

---

### S-15 — Rappels de rendez-vous par courriel sans consentement ni respect de `preferenceContact`

- **Gravité :** Moyen
- **Statut :** confirmé (lecture du code)
- **Emplacement :** `apps/api/src/planifie/horaire.ts`

**Description.** Les rappels sont envoyés à `coordonnees.courriel` sans tenir compte de `preferenceContact`, par exemple « ne pas contacter » ou « téléphone seulement », et sans consentement explicite. Ils peuvent contenir l'adresse du lieu, y compris `domicile`. Les rendez-vous `visiblePortail:false` sont bien exclus.

**Impact.** Dans un contexte de violence conjugale, une boîte courriel partagée ou surveillée révèle le suivi et le lieu. Le risque pour la sécurité de la personne est réel.

**Correctif.**

1. N'envoyer que si `preferenceContact` inclut le courriel **et** si un champ `consentementRappels === true` est présent au dossier.
2. Ne jamais inclure l'adresse ; rester générique (« Vous avez un rendez-vous demain à 14 h »).
3. Ajouter un indicateur « contact sécuritaire seulement » qui bloque tout envoi automatique.

**Test de non-régression.** Test unitaire de la sélection des destinataires : `preferenceContact: 'telephone'` ou absence de consentement → aucun envoi ; le corps du message ne contient jamais `lieu.adresse`.

---

### S-16 — Validation de schéma trop permissive sur les dossiers

- **Gravité :** Faible
- **Statut :** confirmé (PoC D1)
- **Emplacement :** `firebase/firestore.rules:362-407` (`identiteValide`, `coordonneesValides`, `dossierCoherent`)

**Description.**

- Pas de `hasOnly` sur `identite` et `coordonnees` : clés arbitraires, imbrications et tailles non bornées.
- `domaines` n'est pas vérifié contre l'énumération.
- `urgences` accepte n'importe quelle valeur.
- `consentement.statut: 'valide'` est accepté sans pièce de consentement associée.

**Preuve.** D1 : création d'un dossier avec `identite.cleArbitraire` de 100 ko, `coordonnees.telephones[0].numero` de 50 ko, `domaines: ['inexistant']`, `urgences: {foo:'bar'}` et un consentement « valide » sans pièce. Résultat : AUTORISÉ.

**Impact.** Pollution des données, contournement de l'interface (consentement non tracé), contribution à l'épuisement des quotas.

**Correctif.** `identite.keys().hasOnly([...])`, `coordonnees.keys().hasOnly([...])`, tailles maximales (`size() <= 200`), `domaines.hasOnly([...énumération...])`, `urgences is map && urgences.keys().hasOnly([...])`. Un consentement `valide` ne peut être posé que par la route ou la sous-collection consentement (`existsAfter`).

**Test de non-régression.** Chaque champ hors schéma → `assertFails`.

---

### S-17 — Nom d'auteur libre sur les notes et les messages

- **Gravité :** Faible
- **Statut :** confirmé (PoC G1 et G2)
- **Emplacement :** `firebase/firestore.rules:699-744` (notes) et `842-871` (messages)

**Description.** `auteurNom` n'est pas lié au profil.

| Test | Action | Résultat |
| :-- | :-- | :-- |
| G1 | Note signée « Direction générale » | AUTORISÉ |
| G2 | Message de bénéficiaire signé « Votre intervenante » | AUTORISÉ |

**Impact.** Usurpation d'identité visuelle ; hameçonnage au sein de la messagerie.

**Correctif.** `request.resource.data.auteurNom == moi().prenom + ' ' + moi().nom`. Mieux : ne plus stocker le nom et l'afficher depuis `auteurId`.

**Test de non-régression.** `auteurNom` différent du profil → `assertFails`.

---

### S-18 — Identifiants non encodés dans les chemins REST Firestore et les clés R2

- **Gravité :** Faible (durcissement)
- **Statut :** confirmé (lecture du code) ; non exploitable lors du PoC (`%2F`, `%3F` et `..` renvoient 404 sans plantage)
- **Emplacement :**
  - `apps/api/src/lib/firestore.ts:401-403` et `423`
  - `packages/shared/src/schemas.ts:92-93` (`idDocumentSchema`)
  - `apps/api/src/routes/fichiers.ts` (clé `dossiers/{dossierId}/{documentId}`)

**Description.** Les identifiants sont concaténés sans encodage. `idDocumentSchema` accepte n'importe quel caractère, de 1 à 200.

**Correctif.** `z.string().regex(/^[A-Za-z0-9_-]{1,128}$/)` sur tous les paramètres d'identifiant, et `encodeURIComponent` à chaque segment dans `nom()`.

**Test de non-régression.** Test unitaire : `idDocumentSchema.safeParse('a/b').success === false`.

---

### S-19 — Objet R2 écrit avant la validation conditionnelle Firestore

- **Gravité :** Faible
- **Statut :** confirmé (lecture du code)
- **Emplacement :** `apps/api/src/routes/fichiers.ts` (téléversement)

**Description.** `R2.put` précède le `commit` à précondition. En cas de conflit, l'objet R2 reste sans métadonnées : orphelin non effacé lors de l'effacement du dossier si la clé diffère, et stockage consommé.

**Correctif.** En cas d'échec du commit, `await env.FICHIERS.delete(cle)` dans un `catch`. Ajouter un balayage périodique des orphelins.

**Test de non-régression.** Test d'API avec commit simulé en échec : l'objet R2 n'existe plus.

---

### S-20 — Ressources statiques servies sans en-têtes de sécurité

- **Gravité :** Faible
- **Statut :** confirmé (production, requêtes GET/HEAD)
- **Emplacement :** `apps/api/src/lib/securite.ts` (application des en-têtes limitée au HTML)

**Description.** `/_next/*`, `/sw.js` et `/manifest.webmanifest` sont servis sans `X-Content-Type-Options`, HSTS ni `Cross-Origin-Resource-Policy`.

**Correctif.** Appliquer un jeu minimal (`nosniff`, HSTS, `CORP: same-origin`) à toutes les réponses d'actifs.

**Test de non-régression.** Test du Worker : `GET /sw.js` contient `x-content-type-options: nosniff`.

---

### S-21 — CSP : joker `*.googleapis.com` et `style-src 'unsafe-inline'`

- **Gravité :** Faible
- **Statut :** confirmé
- **Emplacement :** `apps/api/src/lib/securite.ts`

**Description.** `connect-src https://*.googleapis.com https://*.firebaseio.com` autorise l'exfiltration vers n'importe quel service Google, par exemple un bucket contrôlé par un attaquant, en cas d'injection de script. `style-src 'unsafe-inline'` permet l'injection CSS.

**Correctif.** Lister les hôtes exacts (`firestore.googleapis.com`, `identitytoolkit.googleapis.com`, `securetoken.googleapis.com`). Supprimer `*.firebaseio.com` s'il n'est pas utilisé. Passer les styles en nonce lorsque c'est possible.

**Test de non-régression.** Test unitaire de la fonction CSP : aucune valeur ne contient `*.`.

---

### S-22 — Actions GitHub épinglées par étiquette et non par empreinte

- **Gravité :** Faible
- **Statut :** confirmé
- **Emplacement :** `.github/workflows/ci.yml`

**Description.** `actions/checkout@v4`, `actions/setup-node@v4`, etc. Une étiquette compromise exécute du code dans la CI. L'impact est limité par `permissions: contents: read` et l'absence de `pull_request_target`.

**Correctif.** Épingler par SHA complet, avec commentaire de version, et activer Dependabot pour les actions.

**Test de non-régression.** Contrôle en CI (par exemple une expression régulière) refusant `uses: …@v`.

---

### S-23 — Avis de vulnérabilité `@grpc/grpc-js` via `firebase`

- **Gravité :** Faible
- **Statut :** confirmé (`npm audit --omit=dev` : 4 élevées, toutes par cette dépendance)
- **Emplacement :** `package-lock.json`

**Description.** La vulnérabilité concerne l'usage de gRPC côté Node, non exécuté dans le navigateur, où le SDK utilise WebChannel ou fetch. L'exposition réelle est donc faible.

**Correctif.** Mettre à jour `firebase`, ou forcer `overrides: { "@grpc/grpc-js": ">=1.13.6" }`.

**Test de non-régression.** `npm audit --omit=dev --audit-level=high` en CI.

---

### S-24 — Statistiques : petits effectifs stockés en clair

- **Gravité :** Faible
- **Statut :** confirmé (lecture du code)
- **Emplacement :** documents de statistiques Firestore ; masquage limité aux exports de `features/statistiques`

**Description.** Les exports masquent les effectifs inférieurs à 5, mais les documents agrégés bruts, lisibles par les admins disposant de `statistiques`, contiennent les petits effectifs. Rien n'empêche la réidentification par croisement de plusieurs ventilations.

**Correctif.** Appliquer le seuil à l'écriture des agrégats ou à la lecture, via une route d'API. Limiter les croisements à deux dimensions.

**Test de non-régression.** Test unitaire de l'agrégation : aucune cellule non nulle inférieure à 5 n'est restituée.

---

### S-25 — Oracle d'existence via `beneficiaireCoherent`

- **Gravité :** Faible
- **Statut :** confirmé (lecture des règles)
- **Emplacement :** `firebase/firestore.rules:893-898`

**Description.** La validation d'un rendez-vous lit un dossier que l'appelant n'a pas forcément le droit de lire. Le succès ou l'échec révèle l'existence du dossier et la correspondance entre bénéficiaire et dossier.

**Correctif.** Ajouter en tête de la condition `peutLireDossier(dossierId)`.

**Test de non-régression.** Création d'un rendez-vous sur un dossier non accessible : refus identique, que le bénéficiaire corresponde ou non.

---

### S-26 — Énumération de comptes à la connexion malgré la réponse neutre de `/inscription`

- **Gravité :** Faible
- **Statut :** à confirmer (dépend de la protection contre l'énumération dans Identity Platform, non sondée en production)
- **Emplacement :** `apps/api/src/routes/portail.ts:93-161` ; configuration Identity Platform

**Description.** `/inscription` répond de façon neutre. En revanche, si la protection contre l'énumération des courriels est désactivée dans la console, `signInWithPassword` et `sendOobCode` distinguent un compte existant d'un compte inexistant. Selon `DEPLOIEMENT.md`, elle est activée.

**Correctif.** Vérifier que la protection est active. Afficher le même message pour « mot de passe erroné » et « compte inconnu ».

**Test de non-régression.** Liste de contrôle de déploiement.

---

### S-27 — Quota mensuel de pré-demandes épuisable par un tiers

- **Gravité :** Faible
- **Statut :** confirmé (lecture du code)
- **Emplacement :** `apps/api/src/routes/portail.ts:236-433`

**Description.** Le quota mensuel de pré-demandes est global. Des comptes auto-inscrits en série peuvent l'épuiser et bloquer les demandes légitimes.

**Correctif.** Exiger un courriel vérifié avant `/pre-demande`, plafonner les demandes par compte et par IP, et alerter les admins à 80 % du quota.

**Test de non-régression.** Compte non vérifié → 403 sur `/pre-demande`.

---

### S-28 — `docs/SECURITE.md` référencé mais absent

- **Gravité :** Informatif
- **Statut :** confirmé
- **Emplacement :** `docs/ARCHITECTURE.md` §7

**Correctif.** Créer le document : modèle de menace, sous-traitants, procédure d'incident, rotation des clés.

---

### S-29 — Pas d'accès autonome du bénéficiaire à ses données ni de portabilité

- **Gravité :** Informatif
- **Statut :** confirmé (PoC : export du propre dossier par le bénéficiaire → 404)

**Description.** Le droit d'accès et le droit à la portabilité (Loi 25, art. 27, en vigueur depuis septembre 2024) passent nécessairement par le personnel. C'est acceptable si la procédure est documentée et suivie.

**Correctif.** Documenter la procédure. À terme, fournir un export structuré filtré, sans les notes internes, au portail.

---

### S-30 — Clé API Firebase publique non restreinte, domaines autorisés à vérifier

- **Gravité :** Informatif
- **Statut :** à confirmer
- **Emplacement :** `apps/web/.env.production`, commise volontairement

**Description.** La clé est publique par conception, mais elle doit être restreinte. Il faut aussi retirer `localhost` des domaines autorisés d'Auth en production.

**Correctif.** Restrictions de référent HTTP (domaine de production) et d'API (Identity Toolkit, Secure Token, Firestore) dans la console Google Cloud ; mise à jour des domaines autorisés.

---

### S-31 — Adresse courriel personnelle dans les métadonnées du premier commit

- **Gravité :** Informatif
- **Statut :** confirmé

**Description.** L'auteur du premier commit est identifié par une adresse courriel personnelle, non reproduite ici. Elle est visible publiquement si le dépôt est public.

**Correctif.** Utiliser l'adresse `noreply` de GitHub pour les commits futurs. Réécrire l'historique seulement si la divulgation pose problème.

---

### S-32 — Production sur un domaine `workers.dev`

- **Gravité :** Informatif
- **Statut :** confirmé

**Description.** Le domaine est partagé : HSTS preload impossible, réputation partagée et confiance moindre des utilisateurs face à l'hameçonnage.

**Correctif.** Utiliser un domaine propre à l'organisme, puis désactiver la route `workers.dev`.

---

### S-33 — Paramètres de la console Firebase à confirmer

- **Gravité :** Informatif
- **Statut :** à confirmer (non sondé, conformément aux contraintes)

**Description.** Selon `docs/DEPLOIEMENT.md`, les points suivants sont en place, mais n'ont pas pu être vérifiés :

- inscription publique désactivée ;
- protection contre l'énumération activée ;
- politique de mot de passe de 12 caractères ;
- rôles du compte de service limités à `datastore.user` et `firebaseauth.admin`.

**Correctif.** Ajouter ces vérifications à une liste de contrôle signée à chaque déploiement.

---

### S-34 — Liens dans les réponses d'Ari (injection de prompt)

- **Gravité :** Informatif
- **Statut :** à confirmer

**Description.** Le Markdown est rendu avec `skipHtml`, mais les liens restent actifs. Un contenu de dossier piégé, inséré par exemple via un message de bénéficiaire, pourrait amener Ari à produire un lien d'hameçonnage.

**Correctif.** Désactiver les liens externes dans le rendu d'Ari, ou afficher l'URL en clair avec un avertissement.

---

### S-35 — Historique « assistant » contrôlé par le client dans Ari

- **Gravité :** Informatif
- **Statut :** confirmé (lecture du code)
- **Emplacement :** `apps/api/src/ari/routes.ts`

**Description.** Le client peut fabriquer des tours « assistant » et ainsi faciliter le contournement des consignes du modèle. L'impact est limité, car le serveur reconstitue l'audience et le contexte.

**Correctif.** Signer l'historique (HMAC des tours renvoyés par le serveur) ou le stocker côté serveur.

---

### S-36 — Garde-fou si `ENVIRONMENT=dev` était défini par erreur en production

- **Gravité :** Informatif
- **Statut :** confirmé (lecture du code)
- **Emplacement :** `apps/api/src/lib/jetons.ts`

**Description.** Les jetons non signés de l'émulateur ne sont acceptés que si `ENVIRONMENT==='dev'` **et** si l'émulateur est configuré. Cette double condition est saine, mais une erreur de configuration suffirait à ouvrir l'accès.

**Correctif.** Refuser en plus si l'hôte de la requête n'est pas `127.0.0.1` ou `localhost`. Émettre un journal d'erreur au démarrage si `dev` est défini avec un domaine de production.

---

## 4. Ce qui est bien fait

- Règles Firestore refusant par défaut, avec la fonction `profil()` (concordance rôle/profil, compte actif, TOTP obligatoire pour le personnel) ; le PoC H1 confirme le refus sans second facteur.
- Vérification des jetons : RS256 contre le JWKS, `iss`, `aud` et `auth_time` contrôlés ; profil relu à chaque requête, donc désactivation immédiate ; `alg=none` refusé.
- Fichiers :
  - droits relus avec le jeton de l'appelant puis `peut()` ;
  - vérification des octets magiques ;
  - plafond de 15 Mo appliqué en flux ;
  - `Content-Disposition` sûr, `nosniff`, CSP `sandbox`, `CORP` ;
  - aperçu en ligne limité aux formats sûrs.
- CSP avec nonce renouvelé à chaque requête, `strict-dynamic` ; HSTS, `X-Frame-Options: DENY`, COOP, `Referrer-Policy: no-referrer` et `Permissions-Policy` en production.
- API en `Cache-Control: no-store` ; service worker sans cache d'exécution et excluant `/api`.
- Purge complète à la déconnexion (cache IndexedDB, file de téléversement, clé de chiffrement).
- Neutralisation des formules dans les exports CSV ; liens et redirections validés côté client ; texte de recherche jamais placé dans l'URL.
- Ari :
  - désactivé par défaut ;
  - audience dérivée du rôle ;
  - contexte encadré comme non fiable ;
  - audit sans contenu ;
  - quotas en place ;
  - Markdown rendu avec `skipHtml`.
- Clés de limitation hachées (HMAC) ; réponses neutres contre l'énumération ; adresse masquée dans le journal d'envoi de courriel.
- Historique git sans secret ; `.gitignore` correct ; CI avec permissions minimales ; scripts d'exploitation protégés contre l'exécution hors émulateur.
- Compte de service à privilèges réduits (selon la documentation) ; suite de 188 tests de règles.
- Registre des incidents de confidentialité et retrait du consentement présents.

---

## 5. Risques résiduels à accepter ou à documenter

1. **Plan gratuit :**
   - quotas Firestore et Workers faciles à épuiser (voir S-04) ;
   - pas de sauvegarde (PITR ou exports planifiés) ni de TTL sur Spark.

   Il faut documenter le plan de reprise et la perte de données maximale acceptée, ou passer au plan Blaze avec un plafond budgétaire.
2. **Cache hors ligne non chiffré :** inhérent au SDK Firestore. Il faut l'accepter, avec les obligations suivantes :
   - postes chiffrés ;
   - sessions verrouillées ;
   - mode « poste partagé » (voir S-14).
3. **Sous-traitants hors Canada :**
   - Firebase Auth ;
   - Cloudflare (exécution, journaux, R2) ;
   - Resend ;
   - fournisseurs d'IA.

   Une EFVP est requise, avec des clauses contractuelles, une mention dans la politique de confidentialité et un registre des sous-traitants (voir S-11 et S-12).
4. **Confiance envers le personnel :** le superadmin et les intervenants ont un accès étendu par conception. Atténuations : journal d'audit fiable (S-05), revue périodique des accès, comptes nominatifs.
5. **Ari :** même pseudonymisé, le texte libre peut rester réidentifiant. Il faut l'accepter explicitement, après EFVP, ou maintenir `contexteDossier` désactivé.
6. **Compromission d'un appareil du personnel déverrouillé :** hors de portée applicative ; relève de la gestion des postes.

---

## 6. Correctifs par ordre de priorité

| Priorité | Constat | Action | Effort |
| :-- | :-- | :-- | :-- |
| P1 | S-01 | Interdire le rattachement de comptes auto-inscrits ou non vérifiés ; ne plus reporter `beneficiaireUid` lors d'une fusion ; révoquer les sessions au rattachement | Moyen |
| P1 | S-02, S-03 | Vérifier le rôle `intervenant` du référent dans les règles ; restreindre l'export au personnel habilité et filtrer les rendez-vous | Faible |
| P1 | S-07, S-08 | Resserrer la lecture des rendez-vous et des notes confidentielles (équipe et `partageEquipeBase`) | Faible |
| P1 | S-15 | Respecter `preferenceContact`, exiger le consentement, retirer l'adresse des rappels | Faible |
| P2 | S-04 | `LIMITE_RAFALE` plus règle WAF ; vérifier le module avant d'écrire ; ne plus écrire au-delà du plafond ; alertes de quota | Faible |
| P2 | S-05, S-17 | Lier `acteurNom` et `auteurNom` au profil ; actions sensibles journalisées par le serveur seulement | Moyen |
| P2 | S-06 | Corriger l'expression régulière de `lien`, restreindre destinataires et types, afficher l'expéditeur | Faible |
| P2 | S-09, S-10 | Ne plus remettre les liens de réinitialisation au personnel ; code d'enrôlement hors bande ; contrôle de révocation dans `auth.ts` | Moyen |
| P2 | S-11, S-12 | EFVP ; interdire Gemini en niveau gratuit ; masquer les noms de tiers ; corriger la documentation de résidence | Moyen |
| P3 | S-13 | Compléter l'effacement (Auth, profil, pré-dossier, motif) et définir des purges planifiées | Moyen |
| P3 | S-14 | Verrouillage hors ligne avec purge différée ; mode « poste partagé » | Moyen |
| P3 | S-16, S-18, S-25 | `hasOnly`, bornes de taille, énumérations ; expression régulière stricte des identifiants ; garde de l'oracle | Faible |
| P3 | S-19 à S-24, S-26, S-27 | Durcissements : nettoyage R2, en-têtes des actifs, CSP précise, épinglage par SHA, mise à jour de `firebase`, seuil statistique, courriel vérifié pour les pré-demandes | Faible |
| P4 | S-28 à S-36 | Documentation (`SECURITE.md`, sous-traitants, procédure d'accès), restriction de la clé API, domaine propre, liste de contrôle de déploiement | Faible |

**Tests de règles à ajouter en priorité** dans `firebase/tests/`, tous absents des 188 tests actuels :

- `lien` contenant une barre oblique inverse ;
- notification émise par un bénévole ;
- `referentId` non intervenant ;
- note confidentielle lue via `cercle` hors équipe ;
- clés supplémentaires dans `identite` ou `coordonnees` ;
- entrée d'audit forgée ;
- lecture de rendez-vous avec `partageEquipeBase=false` ;
- admin `dossiers=0` lisant l'agenda.
