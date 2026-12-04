# firebase/ — règles de sécurité Firestore

Les règles Firestore sont la **frontière de sécurité** de Diane : l'interface n'en est pas une.

| Fichier | Rôle |
| :-- | :-- |
| `firestore.rules` | Règles (refus par défaut) — matrice `docs/ARCHITECTURE.md` §3.2 |
| `firestore.indexes.json` | Index composites |
| `REQUETES.md` | Contrat de requêtes pour l'interface (filtres obligatoires, champs interdits) |
| `tests/*.test.ts` | Tests sur émulateur (`@firebase/rules-unit-testing`, Vitest) ; `tests/outils.ts` = fabrique d'acteurs et jeu de données |

## Tests

```sh
npm run test:regles            # depuis la racine : émulateur Firestore (port 8080) + Vitest
```

Java 21+ est requis ; à défaut, un JRE portable placé dans `.tools/jdk-*` est utilisé automatiquement. Le projet `demo-diane` ne contacte
aucune ressource réelle. Chaque test repart d'un jeu de données de référence (`amorcer()`), écrit sans règles.
409 tests en 11 fichiers ; `tests/budget.test.ts` garde les écritures légitimes les plus coûteuses (voir « Budget »).
Le jeton simulé porte `email_verified: true` par défaut (`courrielVerifie` dans la fabrique d'acteurs) ; le compte
auto-inscrit sans dossier (`beneficiaireSansDossier`) ne l'a pas. Les comptes auto-inscrits de test (`beneficiairePre`,
`beneficiaireSansDossier`) portent `origine: 'auto_inscription'` ; `benef` et `benef-autre` sont créés par le personnel.
Le 2FA est simulé en passant `firebase: { sign_in_provider: 'password', sign_in_second_factor: 'totp' }` dans le jeton de test
(rules-unit-testing 6.x fusionne ces options dans le JWT simulé).

## Déploiement

```sh
npx firebase deploy --only firestore --project diane-dossiers-sociaux   # règles + index
```

Avant tout déploiement : `npm run test:regles` au vert. Les index en trop sur le projet ne sont pas supprimés automatiquement.

## Ce que les règles garantissent

- Refus par défaut ; aucune requête `collectionGroup` client ; `courriels`, `limites`, `systeme`, `mfaAide`, `interne/*` (écriture), `utilisateurs`, `equipe`, `config`, `statistiques` : aucune écriture client (`limites`, `systeme` : aucun accès).
- Aucune lecture anonyme, `config/*` compris (N-07) : la configuration des pages non connectées est servie par l'API (`GET /api/public/config`).
- Sessions révoquées (S-10) : `utilisateurs/{uid}.jetonsValidesApres` (posé par l'API) invalide tout jeton dont `auth_time` est antérieur.
- Tout accès du personnel exige : connecté, `utilisateurs/{uid}.actif == true`, claim `role` == rôle du document, 2FA TOTP (sauf `mfaObligatoire == false` ; config absente ⇒ 2FA exigé). Le bénéficiaire : connecté, actif, claim concordant, courriel du jeton = courriel du profil, adresse vérifiée s'il est lié à un dossier (voir 12).
- `utilisateurs/{uid}` : lisible par son titulaire (personnel : sans autre condition, pour l'amorçage de session ; bénéficiaire : courriel du jeton = courriel du profil, T-02) et par le superadmin ; document absent lisible comme inexistant.
- Désactivation d'un compte, changement de permissions, de `partageEquipeBase` ou d'un module du portail : effet **immédiat** (lus à chaque requête).
- Matrice §3.2 en lecture et en écriture, avec validation des champs (liste fermée, types, tailles), champs d'audit horodatés par le serveur et attribués à l'appelant, champs immuables.
- Journal d'audit : création seule, `acteurId`/`acteurRole`/`acteurNom`/`date`/`source` non falsifiables, actions et cibles limitées au rôle (S-05), jamais modifié ni supprimé.
- Champs écrits par l'API seule : `fusionDepuis` (documents, évaluations, foyer, messages), `alertesPour`, `rappels.pourDebut`, `jetonsValidesApres`, `origine` (utilisateurs).

### Interprétations plus strictes que `peut()` (packages/shared)

1. **Notes confidentielles** (S-08) : un membre du cercle ne lit que s'il est intervenant de l'équipe actuelle ou admin `notes ≥ 1` ; l'auteur retiré de l'équipe perd l'accès à ses propres notes (`peut()` garde encore l'exception d'auteur : à aligner) ; hors cercle : superadmin, admin `notes == 3`.
2. **Tâches** : un admin `assignations == 1` ne voit que les tâches de ses pôles ou qu'il a créées (`peut()` : toutes) ; il crée avec un `pole` obligatoire et sans `dossierId`.
3. **Notes** : l'auteur ne modifie sa note dans les 24 h que s'il est **toujours** habilité à écrire (p. ex. toujours dans l'équipe).
4. **Rendez-vous** : lecture complète réservée à superadmin, accueil, admin `dossiers ≥ 1`, intervenant si `partageEquipeBase` (S-07) ; sinon ses rendez-vous ou ceux de son équipe. Le bénéficiaire ne lit que ceux où `visiblePortail == true` (en plus de `beneficiaireUid == uid`) ; `beneficiaireUid` doit être le titulaire du `dossierId` lié, dossier lisible et ouvert (S-25).
5. **Dossier, création** : équipe initiale bornée selon le créateur (intervenant : lui seul ; accueil : le référent ; admin `dossiers == 1` : personne), au plus 3 membres, tous du personnel habilité actif (S-02) ; consentement initial `absent`.
   **Équipe** (Q-08, S-02) : modifiée par opérations élémentaires (un ajout et un retrait par écriture) ; un tableau périmé est refusé. **Dossier fermé** (Q-20) : lecture seule hors réouverture, archivage et conservation ; la clôture effacée est conservée dans `clotures` (Q-04), sous un identifiant automatique du SDK (N-16).
   **Consentement** (N-09) : un résumé écrit `valide` cite une pièce `consentements/{pieceId}` existante après le lot, non révoquée, aux mêmes partages et échéance, et non échue (`valideJusquau` absent ou pas encore dépassé, tolérance de fuseau de 36 h après minuit UTC) ; la pièce citée ne peut pas être révoquée sans réécrire le résumé dans le même lot.
   **Pré-dossier lié à un compte** (R-01, R-02, sans fusion) : passage à `actif`/`en_attente` **refusé** tant que `beneficiaireUid` est renseigné ; le web appelle d'abord `POST /api/portail/acces/retrait` (l'API supprime le compte et remet `beneficiaireUid` à `null`), valide, puis rouvre le portail par « Accès au portail » (compte neuf). Le refus reste permis avec un compte lié. **Sorties d'un pré-dossier** (R-08) : `actif`, `en_attente` (sans compte lié) ou `refuse` seulement ; `clos` seulement depuis `actif` ou `en_attente`.
6. **Accueil** : ne modifie pas `domaines` (le résumé `consentement` lui est ouvert, forme validée) ; ses changements d'équipe se limitent au remplacement du référent.
7. **Évaluations** : une évaluation validée (`valide`) est figée ; `planRevisions` jamais lisibles par le bénéficiaire.
8. **Documents** : `sensibilite` doit être dérivée de `categorie` ; aucune suppression client (API). Le titulaire ne crée une fiche que sur un dossier `actif` ou `en_attente` (R-06) : sur un pré-dossier, la fiche d'une nouvelle pièce est créée par l'API (plafonnée) ; il ne modifie jamais une fiche (fichier : `PUT /api/fichiers/…`).
9. **Créneaux** : statut `reserve` et `rendezVousId` réservés à l'API, sauf libération d'un créneau dont le rendez-vous est annulé dans le même lot (Q-21). Le bénéficiaire ne lit les créneaux libres que titulaire d'un dossier `actif` ou `pre_dossier` (N-12 ; la réservation depuis un pré-dossier exige en plus, côté API, un courriel vérifié). `lieu` fermé sur les créneaux et rendez-vous (S-16).
10. **Notifications** : `emetteurId == uid` obligatoire ; type `systeme` réservé à l'API ; liens internes stricts ; destinataire lié à l'émetteur selon le type (S-06) ; bénévole exclu ; le bénéficiaire ne crée que des notifications `message` courtes vers l'équipe de son dossier (module `messagerie`), jamais s'il est auto-inscrit (N-07 : un pré-dossier peut avoir un référent avant validation).
11. **Audit, messages** : le bénéficiaire sans dossier lié ne crée aucune entrée d'audit (N-07) ; un compte auto-inscrit (`utilisateurs/{uid}.origine == 'auto_inscription'`, champ exposé par `profil()`), même titulaire d'un pré-dossier, ne crée ni entrée d'audit, ni message, ni notification (l'API journalise à sa place) ; il lit les messages et pose `luPar`. **Révisions du plan** : `parNom` = nom du profil (S-17).
12. **Bénéficiaire : courriel du jeton** (R-02, R-03, T-02) : en plus du compte actif et du claim concordant, le courriel du jeton (`email`) doit être `utilisateurs/{uid}.courriel` (casse ignorée ; l'API l'écrit en minuscules sans espaces) et, si le profil porte un `dossierId` (dossier ou pré-dossier lié), le jeton doit porter `email_verified == true` (même condition dans l'API, `lib/auth.ts`) ; sinon `profil()` rend le rôle `refuse` et tout est refusé (hors `utilisateurs/{uid}` et `config/*`). Le compte auto-inscrit sans dossier lié n'a pas à avoir confirmé son adresse (sans dossier lié, aucun dossier ne lui est lisible : son parcours d'inscription reste ouvert). Un compte qui a déposé une pré-demande sans confirmer son adresse ne lit donc plus son pré-dossier avant de l'avoir confirmée. Aucun contrôle pour le personnel.
13. **Configuration absente** (Q-25) : `config/securite` absent ⇒ `DEFAUT_CONFIG_SECURITE` (`mfaObligatoire` et `partageEquipeBase` vrais) ; `config/portail` absent ⇒ modules **inactifs** (même convention que l'API ; `DEFAUT_CONFIG_PORTAIL` est la valeur d'amorçage). Le client doit appliquer les mêmes défauts.
14. **Profil d'un bénéficiaire** (T-02) : `utilisateurs/{uid}` n'est lisible par son titulaire que si le courriel du jeton est celui du profil (sans exigence d'adresse vérifiée) ; un compte dont l'adresse a été changée hors API ne lit plus son profil (nom, prénom, courriel, `dossierId`). Le client doit traiter ce refus (déconnexion). Le profil du personnel reste lisible par son titulaire sans autre condition.

## Ce qui relève de l'API (compte de service, hors règles)

Comptes, claims et `utilisateurs`/`equipe` ; configuration ; pré-dossiers (`pre_dossier`, canal `portail`, doublons, quotas, module `autoInscription`) ;
lien bénéficiaire ↔ dossier (`beneficiaireUid`, `utilisateurs.dossierId`) ; fichiers (`fichier`, `sha256`, suppression des documents, R2) ;
réservations (`creneaux`, `rendezVous` du bénéficiaire) ; rappels ; statistiques ; Ari (module `ari`) ; effacement définitif ; `courriels`.

## Limites connues (non vérifiables par les règles)

- Le cache hors-ligne côté client n'est pas chiffré par le SDK (voir `docs/ARCHITECTURE.md` §7).
- La journalisation des **consultations** côté client est « au mieux » : les règles ne peuvent pas forcer l'écriture d'une entrée d'audit.
- Le contenu textuel (notes, consignes de tâches, titres de notifications) n'est pas analysé : un membre du personnel peut y écrire une donnée sensible.
- Les uid placés dans `cercle` et `assigneIds` ne sont pas vérifiés (rôle, existence) faute de budget `get()` (`equipeIds`, `referentId`, `destinataireId` le sont).
- Budget de 1 000 expressions par requête : équipe initiale plafonnée à 3 membres ; le contenu de chaque carte `coordonnees.telephones` n'est pas validé (seul leur nombre, ≤ 10). Remesuré au contre-audit (S-16) : une validation par carte épuise le budget de la création dès 2 numéros avec 3 membres (5 numéros sans équipe). Marges actuelles : section « Budget » ci-dessous.
- Le résumé `consentement` n'est adossé à une pièce que lorsqu'il est écrit `valide` (N-09) : un résumé `valide` antérieur, sans `pieceId`, reste tel quel tant qu'il n'est pas réécrit ; l'API (pré-demande, fusion) doit écrire `pieceId`. L'échéance n'est contrôlée qu'à l'écriture d'un résumé `valide` : un résumé déjà `valide` le reste jusqu'à ce que la tâche quotidienne (ou le client) pose `expire` ; les règles ignorent le fuseau de l'organisme (tolérance : refus 36 h après minuit UTC de `valideJusquau`, soit 7 à 8 h de plus à Toronto).
- Clôtures archivées (N-16) : l'identifiant est imposé (automatique), mais la présence de la copie dans le lot de réouverture ne l'est pas, ni l'unicité d'une copie par clôture. Il faudrait un identifiant déterministe dérivé de `cloture.date` (p. ex. `String(cloture.date.toMillis())`) écrit par le web, que la règle du dossier exigerait par `existsAfter` à la réouverture.
- Notifications `tache` (S-06) : le destinataire doit être un membre actif du personnel, mais rien ne prouve qu'il est assigné à une tâche de l'émetteur (la notification ne référence pas la tâche ; titre et corps libres). Il faudrait un champ `tacheId` (ou un lien `/taches/?id=…`) vérifié par `getAfter(taches/{id})` : assigné = destinataire, tâche créée dans le lot par l'émetteur.
- Accueil : peut remplacer le référent de tout dossier ouvert, pas seulement d'un pré-dossier — conforme à la matrice (`dossier.piloter`, contexte `referent`, et `docs/ARCHITECTURE.md` §3.2).
- Validation d'un pré-dossier (R-01) : les règles imposent qu'aucun compte ne soit lié au moment de la validation ; le retrait du compte et la création d'un compte neuf relèvent de l'API (`POST /api/portail/acces/retrait`, « Accès au portail »).
- Courriel du bénéficiaire (R-02, R-03, T-02) : les règles comparent le courriel du jeton à celui du profil et exigent l'adresse vérifiée (`email_verified`) d'un compte lié à un dossier, mais ne voient ni les autres moyens de connexion ni le second facteur d'un compte réutilisé, ni la survie des codes d'action à la suppression d'un compte (T-02, à rejouer sur un projet réel) ; elles ne protègent que si l'API tient `utilisateurs/{uid}.courriel` à jour (adresse de la fiche, minuscules) et ne crée de compte lié qu'à une adresse vérifiée.
- `config/securite` et `config/ari` restent lisibles par un bénéficiaire (N-16, réserve) : le portail lit `securite.verrouillageInactiviteMin` et `ari.actif`, `ari.audiences` ; `modifiePar` y reste donc visible. Fermer ces lectures demanderait de servir ces champs par l'API.
- Audit : dans son périmètre, un client peut omettre une entrée ou en créer une fausse ; les actions sensibles doivent être journalisées par l'API.
- Un `serverTimestamp()` écrit hors ligne prend l'heure de synchronisation : la fenêtre de 24 h des notes court jusqu'à la synchronisation.

## Budget de 1 000 expressions

Chaque nœud évalué compte (littéral, accès à un champ, appel, opérateur ; une liste ou une carte littérale coûte un
nœud par élément). Le budget est surtout menacé par la **création** d'un dossier complet avec une équipe initiale
de 3 (trois `get()` d'`equipe/{uid}`) et, sans second facteur avec `mfaObligatoire == false`, par la lecture de
`config/securite` dans `mfaOk()` (environ 4 unités).

**Méthode de mesure** (relecture 3ᵉ passe) : nombre d'unités neutres ajoutables en tête de la règle avant le refus ;
unité = `request.auth.token.role != null`, placée dans une liste littérale (164 unités épuisent le budget d'une
règle presque vide, soit environ 6 nœuds par unité). Fiche « complète » de `tests/budget.test.ts` : 20 langues,
10 téléphones, adresse, domiciliation, tous les champs facultatifs (plus lourde que celle de la relecture).

| Écriture légitime | 2FA présent | Sans 2FA, `mfaObligatoire: false` |
| --- | --- | --- |
| Création, admin `dossiers: 1` + `assignations: 2`, équipe de 3 | 30 | 26 |
| Création, admin étendu, équipe de 3 | 31 | 27 |
| Création, superadmin, équipe de 3 | 37 | 33 |
| Création, accueil (référent seul) | 42 | 38 |
| Création, intervenant lui-même référent | 46 | 42 |
| Validation d'un pré-dossier sans compte, accueil | 34 | 30 |
| Identité et coordonnées complètes, intervenant de l'équipe | 29 | 25 |

Avant l'allègement (même fiche) : création refusée par dépassement pour les deux profils d'administrateur dans les
deux configurations (−5 et −2 unités avec 2FA, −9 et −6 sans), 4 / 0 unités pour le superadmin et l'accueil, 10 / 6
pour l'intervenant ; validation 31 / 27 ; identité et coordonnées 24 / 20. L'exigence d'adresse vérifiée (T-02) ne
coûte rien au personnel (branche bénéficiaire de `profil()` seulement) et 2 unités aux écritures d'un bénéficiaire.

Allègements (formes équivalentes, aucune condition retirée ; commentaires de `creationValide` et `identiteChamps`) :
champs requis de la création lus directement au lieu d'un `hasAll` redondant ; `cles()` réduit à `hasOnly` à la
création (`resource` nul) ; structures de la création validées sans les tests `ch.hasAny` ; `x is map` non répété
avant `x.keys()` ; énumérations par `matches('a|b')` (correspondance entière) au lieu de listes littérales, et
rôle du créateur par un seul `matches`, jamais sous une négation (une valeur non textuelle échoue : refus, comme
`in` rendait faux) ; `is string` non répété avant `matches` dans `dateCivileOpt`. Ces refus sont vérifiés par
`tests/budget.test.ts`. Champ `origine` de `profil()` (N-07, passe auto-inscription) : son coût est compensé par le rôle du
personnel testé par `matches` au lieu d'une liste littérale (marges du tableau inchangées, remesurées) ; écritures
d'un bénéficiaire : −1 à −2 unités (message 104 → 103, `luPar` 120 → 119, audit 99 → 97, notification vers l'équipe
78 → 76). Toute condition ajoutée à `profil()`, `mfaOk()` ou à la création doit être remesurée.
