# Diane — Déploiement et exploitation

Ce document décrit l'infrastructure réellement en place et la façon de la reproduire. Aucun secret ne figure
dans le dépôt : les seules valeurs versionnées sont publiques (identifiants de projet, configuration web Firebase).

## 1. Ce qui est en place

| Élément | Valeur |
| :-- | :-- |
| Application (PWA + API) | Worker Cloudflare `diane` — `https://diane.xdekator319.workers.dev` |
| Fichiers (GED) | Bucket R2 `diane-documents` (Amérique du Nord, chiffrement AES-256 natif), liaison `DOCUMENTS` |
| IA (Ari) | Liaison Workers AI `AI` (palier gratuit) ; Gemini ou Claude activables par secret |
| Tâches planifiées | `0 * * * *` (rappels de rendez-vous) et `0 9 * * *` (alertes, échéances, statistiques, purges) |
| Projet Firebase | `diane-dossiers-sociaux` (palier Spark, sans moyen de paiement) |
| Base de données | Firestore `(default)` à **Montréal** (`northamerica-northeast1`), protection contre la suppression |
| Authentification | Firebase Authentication avec Identity Platform : courriel + mot de passe, **TOTP** activé, inscription publique désactivée (les comptes sont créés par l'API), protection contre l'énumération des courriels, politique de mot de passe (12 caractères min., majuscule, minuscule, chiffre) |
| Compte de service de l'API | `diane-worker@…` avec les seuls rôles `datastore.user` et `firebaseauth.admin` ; sa clé n'existe que comme secret chiffré du Worker (`FIREBASE_SERVICE_ACCOUNT`) |

## 2. Première connexion du Super Administrateur

Le compte a été créé sans mot de passe utilisable et sans envoi de courriel.

1. Ouvrir l'application, écran de connexion → **« Mot de passe oublié »**, saisir son adresse.
2. Suivre le lien reçu par courriel (expéditeur Firebase) et choisir un mot de passe conforme à la politique.
3. Se connecter : l'application exige alors l'inscription du **second facteur** (application d'authentification TOTP).
4. Créer les comptes de l'équipe depuis *Administration → Utilisateurs* et régler les modules du portail.

## 3. Secrets du Worker

```
npx wrangler secret put FIREBASE_SERVICE_ACCOUNT   # obligatoire (JSON du compte de service, une ligne)
npx wrangler secret put RESEND_API_KEY             # facultatif : envoi de courriels
npx wrangler secret put GEMINI_API_KEY             # facultatif : Ari via Gemini
npx wrangler secret put ANTHROPIC_API_KEY          # facultatif : Ari via Claude
```

Variables non secrètes (dans `apps/api/wrangler.jsonc`) : `FIREBASE_PROJECT_ID`, `ENVIRONMENT`, `APP_URL`,
`COURRIEL_EXPEDITEUR` (expéditeur Resend sur un domaine vérifié).

Rotation de la clé du compte de service : créer une nouvelle clé (console IAM), `wrangler secret put`, vérifier,
puis supprimer l'ancienne clé. Une clé fraîchement créée peut être refusée (`invalid_grant`) pendant environ
une minute.

## 4. Déployer

```
npm ci
npm run typecheck && npm run lint && npm test && npm run test:regles
npm run build                                   # export statique + service worker (apps/web/out)
npx firebase deploy --only firestore --project diane-dossiers-sociaux   # règles + index
cd apps/api && npx wrangler deploy              # API + fichiers statiques
```

`npm run test:regles` lance l'émulateur Firestore (Java requis ; un JRE portable peut être déposé dans `.tools/`).

## 5. Développement local (émulateurs)

```
npx firebase emulators:start --only auth,firestore --project diane-dossiers-sociaux
# apps/api/.dev.vars : ENVIRONMENT=dev (+ hôtes des émulateurs, voir .dev.vars.example)
npm run dev:api
NEXT_PUBLIC_UTILISER_EMULATEURS=1 npm run dev:web
```

`scripts/amorcer-superadmin.mjs` et `scripts/donnees-demo.mjs` fonctionnent aussi contre les émulateurs
(données fictives marquées `demo: true`, purge par `--purger`).

## 6. Limites du palier gratuit à connaître

- **Firestore Spark** : 50 000 lectures et 20 000 écritures par jour, 1 Gio ; pas de sauvegarde gérée ni de
  politique TTL (les compteurs de limitation sont purgés par la tâche quotidienne). Prévoir un export périodique
  (*Administration → Conformité*) tant que la facturation n'est pas activée.
- **Identity Platform** : 3 000 utilisateurs actifs par jour.
- **Workers gratuit** : 100 000 requêtes par jour, ~10 ms de CPU par requête ; **R2** : 10 Gio.
- **SMS** : non inclus (payant). **Courriel** : inactif tant que `RESEND_API_KEY` et un domaine vérifié ne sont
  pas fournis ; les notifications internes fonctionnent toujours.

## 7. Domaine personnalisé

Ajouter le domaine au Worker (Cloudflare → Workers → Domaines), puis :
1. l'ajouter aux **domaines autorisés** de Firebase Authentication ;
2. mettre à jour `APP_URL` et redéployer.
