# Diane — Déploiement et exploitation

Ce document décrit l'infrastructure réellement en place, la façon de la reproduire et de l'exploiter. Aucun
secret ne figure dans le dépôt : les seules valeurs versionnées sont publiques (identifiants de projet,
configuration web Firebase). Sécurité et consignes : [`SECURITE.md`](SECURITE.md) ; renseignements personnels :
[`VIE-PRIVEE.md`](VIE-PRIVEE.md).

## 1. Ce qui est en place

| Élément | Valeur |
| :-- | :-- |
| Application (PWA + API) | Worker Cloudflare `diane` — `https://diane.xdekator319.workers.dev` (exécution sur le réseau mondial de Cloudflare) |
| Fichiers (GED) | Seau R2 `diane-documents`, indication d'emplacement « Amérique du Nord Est » (meilleur effort, **sans garantie de pays**), chiffrement au repos, liaison `DOCUMENTS` |
| IA (Ari) | Liaison Workers AI `AI` (palier gratuit) ; Gemini ou Claude activables par secret — voir `VIE-PRIVEE.md` § 5 avant tout usage |
| Tâches planifiées | `0 * * * *` (rappels de rendez-vous, pointage) et `0 9 * * *` UTC (inactivité, échéances, consentements, statistiques, conservation, purge des compteurs) |
| Projet Firebase | `diane-dossiers-sociaux` (palier Spark, sans moyen de paiement) |
| Base de données | Firestore `(default)` à **Montréal** (`northamerica-northeast1`), protection contre la suppression |
| Authentification | Firebase Authentication avec Identity Platform (**traitement aux États-Unis**) : courriel + mot de passe, **TOTP** activé, inscription publique désactivée (les comptes sont créés par l'API), protection contre l'énumération des courriels, politique de mot de passe (12 caractères min., majuscule, minuscule, chiffre) |
| Compte de service de l'API | `diane-worker@…` avec les seuls rôles `datastore.user` et `firebaseauth.admin` ; sa clé n'existe que comme secret chiffré du Worker (`FIREBASE_SERVICE_ACCOUNT`) |

Les paramètres de console ci-dessus sont déclarés, mais l'audit n'a pas pu les observer (S-33) : les confirmer
avec la liste de contrôle du § 10. Lieux de traitement de chaque service : `VIE-PRIVEE.md` § 2.

## 2. Créer l'infrastructure (nouvelle instance)

1. **Firebase** : créer un projet ; *Authentication* → passer à **Identity Platform** ; activer le fournisseur
   courriel/mot de passe, l'**authentification multifacteur TOTP**, la protection contre l'énumération, la
   politique de mot de passe ; **désactiver** la création de comptes par les utilisateurs (« sign-up »).
   Régler la **langue des modèles de courriel** sur le français (*Authentication → Modèles*) et ajouter le
   domaine de l'application aux **domaines autorisés** : les courriels de réinitialisation du mot de passe
   (envoyés par Firebase à la demande de l'API) et de vérification d'adresse (portail) y renvoient.
2. **Firestore** : créer la base `(default)` en mode natif, emplacement **`northamerica-northeast1`**
   (définitif), activer la protection contre la suppression.
3. **Compte de service de l'API** (console Google Cloud → IAM) : rôles `Cloud Datastore User` et
   `Firebase Authentication Admin` seulement ; créer une clé JSON, la passer en secret (§ 3) puis **supprimer le
   fichier local**.
4. **Cloudflare** : créer le seau R2 (`npx wrangler r2 bucket create diane-documents --location enam`) ; adapter
   `apps/api/wrangler.jsonc` (`FIREBASE_PROJECT_ID`, `APP_URL`).
5. **Règles et index**, puis **Worker** : § 4.
6. **Amorçage** (obligatoire : sans `config/portail`, les modules sont inactifs) :
   `GOOGLE_APPLICATION_CREDENTIALS=… node scripts/amorcer-superadmin.mjs --courriel … --nom … --prenom …`
   (idempotent ; crée le super administrateur et les documents `config/*`).
7. Dérouler la **liste de contrôle** du § 10 avant d'y saisir la moindre donnée réelle.

## 3. Première connexion du Super Administrateur

Le compte a été créé sans mot de passe utilisable et sans envoi de courriel.

1. Ouvrir l'application, écran de connexion → **« Mot de passe oublié »**, saisir son adresse.
2. Suivre le lien reçu par courriel (expéditeur Firebase) et choisir un mot de passe conforme à la politique.
3. Se connecter : l'application exige alors l'inscription du **second facteur** (application d'authentification TOTP).
4. Créer les comptes de l'équipe depuis *Administration → Utilisateurs* et régler les modules du portail.

## 4. Secrets du Worker

Depuis `apps/api` :

```
cd apps/api
npx wrangler secret put FIREBASE_SERVICE_ACCOUNT   # obligatoire (JSON du compte de service, une ligne)
npx wrangler secret put RESEND_API_KEY             # facultatif : envoi de courriels (voir S-15 avant activation)
npx wrangler secret put GEMINI_API_KEY             # facultatif : Ari via Gemini (palier PAYANT seulement)
npx wrangler secret put ANTHROPIC_API_KEY          # facultatif : Ari via Claude
```

Variables non secrètes (dans `apps/api/wrangler.jsonc`) : `FIREBASE_PROJECT_ID`, `ENVIRONMENT`, `APP_URL`,
`COURRIEL_EXPEDITEUR` (expéditeur Resend sur un domaine vérifié, requis avec `RESEND_API_KEY`).

Rotation de la clé du compte de service : créer une nouvelle clé (console IAM), `wrangler secret put`, vérifier,
puis supprimer l'ancienne clé. Une clé fraîchement créée peut être refusée (`invalid_grant`) pendant environ
une minute. Calendrier de rotation de tous les secrets : `SECURITE.md` § 4.5.

## 5. Déployer

```
npm ci
npm run typecheck && npm run lint && npm test && npm run test:regles
npm run build                                   # export statique + service worker (apps/web/out)
npx firebase deploy --only firestore --project diane-dossiers-sociaux   # règles + index
cd apps/api && npx wrangler deploy              # API + fichiers statiques
```

`npm run test:regles` lance l'émulateur Firestore (Java requis ; un JRE portable peut être déposé dans `.tools/`).

- **Ordre** lors d'un changement de schéma : d'abord des règles qui acceptent l'ancien **et** le nouveau
  format, puis le Worker et l'interface, puis des règles qui n'acceptent plus que le nouveau. Les index doivent
  être construits (console Firestore → Index) avant de déployer le code qui les utilise.
- **Retour arrière** du Worker : `cd apps/api && npx wrangler deployments list` puis `npx wrangler rollback`
  (version précédente). Les règles se redéploient depuis le commit précédent (`git checkout <commit> -- firebase/`).
- **Clients** : le service worker se met à jour au rechargement suivant ; un poste resté ouvert garde
  l'ancienne interface jusqu'au rechargement.

## 6. Développement local (émulateurs)

```
npx firebase emulators:start --only auth,firestore --project diane-dossiers-sociaux
# apps/api/.dev.vars : ENVIRONMENT=dev (+ hôtes des émulateurs, voir .dev.vars.example)
npm run dev:api
NEXT_PUBLIC_UTILISER_EMULATEURS=1 npm run dev:web
```

`scripts/amorcer-superadmin.mjs`, `scripts/donnees-demo.mjs`, `scripts/sauvegarde.mjs` et
`scripts/restaurer.mjs` fonctionnent aussi contre les émulateurs (`FIRESTORE_EMULATOR_HOST` + `--projet`).
Un identifiant de projet distinct (p. ex. `--projet demo-essai`) isole les données dans un émulateur déjà lancé.

## 7. Limites du palier gratuit à connaître

- **Firestore Spark** : 50 000 lectures et 20 000 écritures par jour, 1 Gio ; **aucune sauvegarde gérée**, ni
  restauration à un instant donné, ni politique TTL (les compteurs de limitation sont purgés par la tâche
  quotidienne). La seule reprise possible est la sauvegarde par script du § 8. Quota dépassé : lectures et
  écritures refusées jusqu'à minuit, heure du Pacifique (les écritures hors ligne restent en file).
- **Identity Platform** : 3 000 utilisateurs actifs par jour.
- **Workers gratuit** : 100 000 requêtes par jour, environ 10 ms de CPU par invocation (risque pour la tâche
  quotidienne : Q-12) ; **Workers AI** : quota quotidien gratuit limité ; **R2** : 10 Gio.
- **SMS** : non inclus (payant). **Courriel** : inactif tant que `RESEND_API_KEY` et un domaine vérifié ne sont
  pas fournis ; les notifications internes fonctionnent toujours.

## 8. Sauvegarde et reprise

L'export de *Administration → Conformité* ne sert **qu'un dossier à la fois** (droit d'accès) : ce n'est pas une
sauvegarde. La sauvegarde de l'instance se fait avec `scripts/sauvegarde.mjs`, depuis le poste d'une personne
habilitée.

### 8.1 Ce qui est sauvegardé

| Inclus | Non inclus |
| :-- | :-- |
| Tous les documents Firestore, à toute profondeur (dossiers et sous-collections, agenda, configuration, audit, statistiques…), valeurs conservées sans perte | Comptes **Firebase Authentication** (mots de passe, seconds facteurs) : voir § 8.5 |
| Avec `--avec-fichiers` : les fichiers R2 des pièces référencées par Firestore | Objets R2 orphelins (sans métadonnées, S-19) ; secrets du Worker ; configuration de console |

Format : un fichier `diane-<projet>-<horodatage>.sauvegarde` — JSONL compressé, **chiffré AES-256-GCM** avec une
clé dérivée (scrypt) d'une phrase secrète ; toute altération ou troncature est détectée. Le fichier n'est écrit
qu'une fois complet, avec des droits restreints, et jamais à l'intérieur du dépôt.

### 8.2 Prérequis

- Un **compte de service dédié aux sauvegardes** avec le seul rôle `Cloud Datastore Viewer` (lecture seule) ;
  sa clé reste sur le poste chiffré de l'exploitant, jamais dans le dépôt ni dans un courriel.
- Une **phrase secrète** d'au moins 16 caractères (recommandé : 5 mots aléatoires ou plus), conservée dans le
  gestionnaire de mots de passe de l'organisme et connue de **deux** personnes. Sans elle, les sauvegardes
  sont irrécupérables.
- Pour `--avec-fichiers` : `npx wrangler login` (ou `CLOUDFLARE_API_TOKEN` avec lecture R2). Les objets sont
  lus un par un par `wrangler r2 object get` (lent mais sans clé supplémentaire). Pour un seau volumineux,
  préférer une copie S3 (`rclone sync`) avec un jeton R2 en lecture seule, vers un support chiffré.

### 8.3 Sauvegarder

```
# PowerShell : $env:GOOGLE_APPLICATION_CREDENTIALS="C:\…\compte-sauvegarde.json"; $env:DIANE_SAUVEGARDE_PHRASE="…"
export GOOGLE_APPLICATION_CREDENTIALS=/chemin/compte-sauvegarde.json
read -rs DIANE_SAUVEGARDE_PHRASE && export DIANE_SAUVEGARDE_PHRASE   # saisie masquée, hors historique
npm run sauvegarde -- --sortie /chemin/hors-depot --avec-fichiers
```

- **Fréquence conseillée** : hebdomadaire (dimanche soir), plus avant chaque déploiement qui modifie les règles
  ou le schéma. Coût : une lecture par document. Au-delà d'environ 30 000 documents, une sauvegarde complète
  ne tient plus dans le quota de lectures quotidien du palier gratuit : passer au palier Blaze (avec plafond
  budgétaire) et utiliser en plus les exports gérés et la restauration à un instant donné de Firestore.
- **Conservation** : 5 sauvegardes hebdomadaires et 12 mensuelles (à adapter dans la politique de
  conservation, `VIE-PRIVEE.md` § 4). Un dossier effacé reste dans les sauvegardes antérieures jusqu'à leur
  destruction.
- **Hors ligne** : copier chaque sauvegarde sur **deux** supports (p. ex. deux clés USB chiffrées, dont une
  hors des locaux) ; l'ordinateur de l'exploitant n'est pas un lieu de conservation. Le fichier est chiffré,
  mais il doit tout de même être traité comme confidentiel.
- Le script se termine par le code 2 si des fichiers R2 n'ont pas pu être lus : relire les avertissements.

### 8.4 Restaurer

```
npm run restaurer -- /chemin/diane-<projet>-<horodatage>.sauvegarde --verifier-seulement   # à blanc
npm run restaurer -- /chemin/…sauvegarde --projet <projet-cible> --oui [--avec-fichiers]
```

Garde-fous : l'archive est lue et **authentifiée entièrement** avant toute écriture ; hors émulateur, `--oui`
est obligatoire ; la base cible doit être **vide** (`--forcer` écrit malgré tout : les documents de même chemin
sont remplacés, les autres conservés). Les références internes sont réécrites vers le projet cible. Le compte de
service de restauration doit avoir `Cloud Datastore User` sur la cible.

Procédure de reprise après sinistre :

1. Geler l'instance (modules du portail fermés, personnel prévenu) et **conserver les traces** de l'incident.
2. Choisir la sauvegarde (la plus récente antérieure à l'incident) et la vérifier à blanc.
3. Restaurer de préférence dans un **projet neuf ou une base vide** ; sur le palier gratuit, une restauration
   de plus de 20 000 documents dépasse le quota d'écritures du jour : activer temporairement la facturation
   (coût de quelques cents) ou reprendre le lendemain avec `--forcer`.
4. Rétablir les comptes (§ 8.5), redéployer règles et Worker vers le projet (§ 5), vérifier un échantillon de
   dossiers, de pièces et de rendez-vous, puis rouvrir.
5. Consigner la reprise (registre des incidents si des données ont été perdues ou exposées) : données perdues
   entre la sauvegarde et l'incident, personnes à informer.

### 8.5 Comptes d'authentification

Les comptes ne sont pas dans Firestore. Si le projet Firebase lui-même est perdu, il faut les recréer **avec les
mêmes uid** (les dossiers y font référence). Exporter périodiquement :
`npx firebase auth:export comptes.json --format=json --project <projet>` — le fichier contient les empreintes
des mots de passe : le chiffrer immédiatement (p. ex. archive 7-Zip AES-256) et le conserver avec les
sauvegardes. Réimport : `firebase auth:import` avec les paramètres de hachage du projet d'origine (console →
Authentication → Utilisateurs → paramètres de hachage). Les seconds facteurs TOTP ne sont pas garantis par cet
export : prévoir leur réinscription par le personnel.

### 8.6 Test de restauration

- **Trimestriel** : `--verifier-seulement` sur la dernière sauvegarde (authenticité, décompte).
- **Annuel** : restauration complète dans un projet de test isolé (ou un émulateur avec un identifiant de projet
  dédié), comparaison du nombre de documents, ouverture de quelques dossiers et pièces, puis suppression du
  projet de test. Noter la date et le résultat.
- Aller-retour vérifié lors de la vague 6 sur un projet d'émulateur isolé : sauvegarde → restauration →
  nouvelle sauvegarde, documents identiques champ par champ (y compris réels, entiers, octets, horodatages,
  références, points géographiques, sous-collections sous un document absent) ; phrase erronée et fichier
  altéré refusés.

## 9. Supervision

| Quoi | Où | Fréquence |
| :-- | :-- | :-- |
| Journaux du Worker (erreurs d'API) | Tableau de bord Cloudflare → *Workers et Pages* → `diane` → *Observabilité / Journaux* ; en direct : `cd apps/api && npx wrangler tail diane --format pretty` | En cas de signalement ; revue mensuelle des erreurs |
| Tâches planifiées | Même page → *Déclencheurs* → historique des exécutions cron ; chaque exécution écrit une ligne `{"niveau":"info","tache":"quotidienne","bilan":…}` (ou `"horaire"`) ; les échecs d'étape apparaissent en `console.error` | Hebdomadaire : vérifier qu'une ligne `quotidienne` existe chaque jour et que son bilan n'a pas d'erreur. Une absence de ligne signale souvent un dépassement de CPU (Q-12) |
| Quotas Firestore | Console Firebase → *Firestore* → *Utilisation* (lectures, écritures, stockage) | Hebdomadaire ; alerter à 70 % du quota quotidien |
| Authentification | Console Firebase → *Authentication* → *Utilisation* | Mensuelle |
| Disponibilité | Sonde externe gratuite sur `GET /api/sante` (toutes les 5 min) | Continue |
| Dépendances | Demandes Dependabot ; étape « Audit des dépendances » de la CI | Hebdomadaire |

Croissance des collections (aucune purge automatique sauf mention, S-13/Q-24) :

| Collection | Croissance | Purge existante |
| :-- | :-- | :-- |
| `audit` | Chaque ouverture de fiche est journalisée : environ 750 entrées par jour pour 15 personnes, 300 à 400 Mo par an | Aucune — principale menace pour le stockage de 1 Gio |
| `notifications` | Rappels, alertes, messages ; les lues s'accumulent | Aucune |
| `courriels` | Une entrée par envoi tenté | Aucune |
| `limites` | Une clé par fenêtre de limitation (Ari : une par minute et par personne) | Quotidienne, plafonnée à 400 par jour |
| `statistiques` | Nombre fixe de documents, réécrits | — |

En attendant une purge planifiée, faire une revue annuelle : sauvegarde, puis suppression manuelle des
notifications lues anciennes, selon la politique de conservation décidée (`VIE-PRIVEE.md` § 4).

## 10. Liste de contrôle de mise en production

À dérouler avant la première donnée réelle, puis à chaque changement d'infrastructure ; à dater et signer.

**Google Cloud / Firebase**

- [ ] Clé API web (`apps/web/.env.production`) **restreinte** dans la console Google Cloud (*API et services →
      Identifiants*) : référents HTTP limités au domaine de production ; API limitées à Identity Toolkit, Token
      Service et Cloud Firestore (S-30).
- [ ] *Authentication → Paramètres → Domaines autorisés* : seulement le domaine de production (retirer
      `localhost` et le domaine `workers.dev` une fois le domaine propre en place).
- [ ] Création de comptes par les utilisateurs désactivée ; protection contre l'énumération activée ; politique
      de mot de passe ; TOTP activé (S-26, S-33).
- [ ] Compte de service de l'API : rôles `datastore.user` et `firebaseauth.admin` seulement ; aucune autre clé
      active que celle du Worker ; compte de sauvegarde en lecture seule.
- [ ] Firestore à `northamerica-northeast1`, protection contre la suppression activée.
- [ ] Alertes : suivi hebdomadaire des quotas (§ 9) ; au palier Blaze, **budget avec alertes** et plafond.
- [ ] Facultatif : **App Check** (reCAPTCHA Enterprise) pour limiter l'usage de la clé API par des clients
      non légitimes — à tester avant d'imposer l'application des règles App Check.

**Cloudflare**

- [ ] **Domaine propre** à l'organisme associé au Worker, `APP_URL` mis à jour, puis route `workers.dev`
      désactivée (`"workers_dev": false`) (S-32).
- [ ] Limitation de débit : liaison `LIMITE_RAFALE` et/ou règle WAF de limitation sur `/api/portail/*` (S-04).
- [ ] Double authentification et au moins deux administrateurs sur le compte Cloudflare.

**Application**

- [ ] `config/securite.mfaObligatoire = true`. `autoInscription` : activée pour la phase d'essai par l'organisme
      (décision du propriétaire, 4 décembre 2026) ; à réexaminer au lancement public au vu des limites connues
      (`audits/SUIVI.md`). La bascule est réservée au super administrateur.
- [ ] Console Firebase (Authentification) : création de comptes par les clients désactivée et protection contre
      l'énumération d'adresses activée (état vérifié le 4 décembre 2026).
- [ ] Ari : désactivée, ou Workers AI seul ; `contexteDossier` désactivé sauf EFVP (`VIE-PRIVEE.md` § 5).
- [ ] Courriel (Resend) : non activé avant la correction de S-15 si des personnes à risque sont suivies.
- [ ] Texte de consentement et coordonnées du responsable des renseignements personnels à jour
      (*Administration → Organisme*).

**Organisation**

- [ ] EFVP signée et ententes avec les fournisseurs (`VIE-PRIVEE.md` § 7 et 8).
- [ ] Appareils conformes (`SECURITE.md` § 4.2) ; personnel formé.
- [ ] Première sauvegarde réalisée **et** vérifiée à blanc ; phrase secrète détenue par deux personnes.
- [ ] Sonde de disponibilité et revue hebdomadaire des tâches planifiées en place.

## 11. Domaine personnalisé

Ajouter le domaine au Worker (Cloudflare → Workers → Domaines), puis :
1. l'ajouter aux **domaines autorisés** de Firebase Authentication et aux référents de la clé API web ;
2. mettre à jour `APP_URL` et redéployer ;
3. désactiver la route `workers.dev` une fois le nouveau domaine vérifié.
