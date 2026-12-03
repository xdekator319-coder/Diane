# Contrat de requêtes Firestore (interface)

> Source de vérité : `firebase/firestore.rules` (testé par `firebase/tests/*.test.ts`).
> Firestore **refuse une requête de liste entière** dès qu'un seul document possible du résultat serait illisible :
> les règles ne filtrent pas, elles **prouvent**. Chaque requête de liste doit donc porter les filtres indiqués
> ci-dessous, même si l'interface « sait » que le résultat serait autorisé.
> Aucune requête `collectionGroup` côté client (toutes refusées).

Exemples en SDK modulaire (`firebase/firestore`). `uid` = `auth.currentUser.uid`.

## 0. Règles générales d'écriture

- **Personnel** : toute opération exige compte actif, claim `role` == `utilisateurs/{uid}.role`, et 2FA TOTP
  (`sign_in_second_factor == 'totp'`) sauf si `config/securite.mfaObligatoire == false`. Le bénéficiaire n'a pas de 2FA exigé.
- **Bénéficiaire** (R-02, R-03) : compte actif, claim concordant, et courriel du jeton (`email`) == `utilisateurs/{uid}.courriel`, casse
  ignorée. Sinon TOUT est refusé (`permission-denied`), lectures comprises, sauf `utilisateurs/{uid}` (soi-même) et `config/*`. Après un
  changement d'adresse fait hors de l'API, le compte n'a plus accès tant que l'API n'a pas remis le profil en accord.
- **Champs d'audit** (tout document métier) :
  - création : `creeLe: serverTimestamp()`, `creePar: uid`, `modifieLe: serverTimestamp()`, `modifiePar: uid` (les quatre obligatoires) ;
  - mise à jour : `modifieLe: serverTimestamp()`, `modifiePar: uid` **à chaque écriture** ; `creeLe`/`creePar` jamais modifiés.
  - Exceptions : `consentements` (`creeLe`, `creePar` seulement), `messages` (`creeLe`), `planRevisions` (`date: serverTimestamp()`, `par: uid`), `notifications` (`creeLe`), `audit` (`date`).
- **Champs inattendus refusés** : chaque collection a une liste fermée de champs (celle de `docs/ARCHITECTURE.md` §4).
- **Tailles** : textes courts ≤ 200, moyens ≤ 2 000, longs ≤ 20 000 (contenu de note ≤ 50 000, message ≤ 5 000) ; listes bornées.
- **Suppression** : interdite partout sauf `contacts`, `foyer`, `objectifs`, `etapes`, `creneaux` (non réservés) et ses propres `notifications`.

### Champs qu'un client ne doit JAMAIS tenter d'écrire (refus garanti)

| Collection | Champs réservés à l'API / au serveur |
| :-- | :-- |
| `utilisateurs` (dont `jetonsValidesApres`, `origine`), `equipe`, `config/*`, `statistiques/*`, `courriels`, `limites/*`, `systeme/*`, `…/interne/*` | tout (aucune écriture client ; `systeme/*` et `limites/*` : aucune lecture non plus) |
| `dossiers` | `numero`, `canal`, `creeLe`, `creePar` après création ; `beneficiaireUid` (toujours `null` à la création, puis immuable) ; `statut: 'pre_dossier'` ; `pre_dossier → actif\|en_attente` tant que `beneficiaireUid` est renseigné (R-01) ; `pre_dossier → clos` (R-08) |
| `…/documents` | `fichier` (et donc `fichier.sha256`), `sha256`, `alertesEnvoyees`, `alertesPour`, `fusionDepuis`, `origine` après création |
| `…/foyer` | `fusionDepuis` (fusion de dossiers = API) |
| `…/notes` | `auteurId`, `auteurNom` (= « prénom nom » du profil `utilisateurs/{uid}`, tronqué à 200), `creeLe` après création |
| `dossiers` (résumé) | `consentement.statut: 'valide'` sans `pieceId` désignant une pièce existante, non révoquée et conforme (N-09) |
| `…/clotures` | toute modification ou suppression (création seule, au moment d'une réouverture) ; identifiant choisi (seul l'identifiant automatique du SDK est accepté) |
| `…/consentements` | tout sauf l'ajout unique de `revocation` (refusé si le résumé du dossier reste `valide` sur cette pièce après le lot) |
| `…/planRevisions` | `parNom` ≠ « prénom nom » du profil (S-17) |
| `…/messages` | tout sauf `luPar` (ajout de soi-même) |
| `…/evaluations` | tout, une fois `valide` posé |
| `rendezVous` | `rappels` (≠ `{ envoyes: [] }` à la création, dont `rappels.pourDebut`), `creneauId` |
| `creneaux` | `statut: 'reserve'`, `rendezVousId` (réservation = API ; seule exception : libération à l'annulation, §3) |
| `taches` | `commentaireAssigne`, `termineLe` à la création |
| `notifications` | `lu: true` à la création, type `systeme`, `emetteurId` ≠ uid |
| `audit` | `source: 'serveur'` ; `acteurNom` ≠ profil ; tout après création |

## 1. `dossiers`

Lecture : superadmin ; admin `dossiers ≥ 1` ; accueil ; intervenant (tous si `config/securite.partageEquipeBase`, sinon son équipe) ; bénéficiaire titulaire.

```ts
// Personnel (superadmin, admin dossiers≥1, accueil, intervenant si partageEquipeBase) : libre.
query(collection(db, 'dossiers'), where('statut', '==', 'pre_dossier'), orderBy('modifieLe', 'desc'));
query(collection(db, 'dossiers'), where('recherche', 'array-contains', jeton), where('statut', '==', 'actif'));
query(collection(db, 'dossiers'), where('cleDoublon', '==', cle)); // index simple automatique

// Intervenant — OBLIGATOIRE si partageEquipeBase == false (et recommandé pour « mes dossiers ») :
query(collection(db, 'dossiers'), where('equipeIds', 'array-contains', uid), orderBy('modifieLe', 'desc'));

// Bénéficiaire : uniquement son dossier.
query(collection(db, 'dossiers'), where('beneficiaireUid', '==', uid));
// ou directement : getDoc(doc(db, 'dossiers', utilisateur.dossierId))
```

Refusé : bénévole (toute requête), admin `dossiers == 0`, bénéficiaire sans filtre.

**Création** (superadmin, admin `dossiers ≥ 1`, intervenant, accueil) : champs obligatoires `numero` (`D-AAMMJJ-XXXX`), `statut` ∈ {`actif`,`en_attente`},
`canal` ∈ {`accueil`,`intervenant`}, `identite` {`nom`,`prenom`…}, `coordonnees`, `recherche` (≤ 100), `cleDoublon`, `referentId`,
`equipeIds` (**≤ 3** = `MAX_EQUIPE_INITIALE`, budget d'expressions des règles ; les membres suivants s'ajoutent ensuite un par écriture),
`beneficiaireUid: null`, `domaines` (≤ 5) + audit. Facultatifs : `situationMatrimoniale`, `urgenceGlobale`, `urgences`, `consentement`, `ouvertLe` (= `serverTimestamp()`),
`dernierContactLe`, `conservationJusquau`. Si `referentId` est défini, il doit être dans `equipeIds`. Tout membre (référent compris) doit être
un compte `equipe` **actif** de rôle `intervenant`, `admin` ou `superadmin` (S-02). `consentement`, s'il est fourni à la création, vaut exactement
`{ statut: 'absent', partageEquipe: false, partagePartenaires: false }` (un consentement « valide » se recueille ensuite dans `consentements`).
Structures validées (S-16) : `identite` (9 clés connues, `nom`/`prenom` 1–200, `langues` ≤ 20 × 60), `coordonnees` (6 clés, `telephones` ≤ 10,
`courriel` ≤ 254, `adresseDomiciliation` ≤ 2 000), `urgences` (domaines connus → niveaux connus). Équipe initiale :
- intervenant : `equipeIds` ⊆ `[uid]`, `referentId` ∈ {`null`, `uid`} ;
- accueil : `equipeIds` ⊆ `[referentId]` ;
- admin `dossiers == 1` sans `assignations ≥ 2` : `equipeIds: []`, `referentId: null` ;
- superadmin, admin `dossiers ≥ 2` ou `assignations ≥ 2` : libre.

**Mise à jour** — par groupe de champs (toujours avec `modifieLe`/`modifiePar`) :

| Champs | Autorisés |
| :-- | :-- |
| `identite`, `coordonnees`, `situationMatrimoniale`, `recherche`, `cleDoublon`, `consentement` (résumé) | superadmin, admin `dossiers≥1`, accueil, intervenant de l'équipe |
| `domaines`, `dernierContactLe` | superadmin, admin `dossiers≥1`, intervenant de l'équipe (**pas l'accueil**) |
| `urgenceGlobale`, `urgences` | superadmin, admin `dossiers≥2`, intervenant de l'équipe |
| `statut`, `cloture`, `archiveLe`, `referentId`, `equipeIds`, `ouvertLe`, `conservationJusquau` | superadmin, admin `dossiers≥2` ou `assignations≥2`, intervenant de l'équipe |
| accueil (pilotage limité) | `statut` uniquement `pre_dossier → actif|refuse` (`actif` : sans compte lié, R-01) ; `ouvertLe = serverTimestamp()` sur un pré-dossier ; `referentId` + `equipeIds` où l'équipe ne **gagne** que le nouveau référent et ne **perd** que l'ancien (sur tout dossier ouvert : la matrice `dossier.piloter`, contexte `referent`, ne le limite pas aux pré-dossiers) |

**Équipe et référent (Q-08, S-02)** : jamais de tableau `equipeIds` complet (il écraserait une modification concurrente ou hors ligne) ;
`arrayUnion` / `arrayRemove` uniquement, **au plus un ajout et au plus un retrait par écriture**, l'ajout étant un membre habilité. Ajout et
retrait dans la même écriture : seulement le remplacement du référent (gagne le nouveau, perd l'ancien) — deux `update` du même document
dans un lot (`arrayUnion` puis `arrayRemove`) sont évalués sur l'état final. Le web découpe un changement en étapes (`etapesEquipe`,
fiche/logique.ts) : **une étape par membre retiré** (`arrayRemove(a, b)` dans une même écriture est refusé).

**Validation d'un pré-dossier lié à un compte (R-01, R-02)** : `pre_dossier → actif|en_attente` est **refusé** tant que `beneficiaireUid`
est renseigné, quel que soit le rôle et même si les courriels concordent (le compte a été créé par qui a rempli la pré-demande). Ordre
des appels du web :
1. `POST /api/portail/acces/retrait` (API) : supprime le compte et remet `beneficiaireUid: null` sur le dossier ;
2. validation par le client (`statut: 'actif'|'en_attente'`, référent, `ouvertLe`), écriture ci-dessous ;
3. « Accès au portail » (API) pour rouvrir le portail : compte **neuf** à l'adresse de la fiche.

Valider sans l'étape 1 : `permission-denied`. `pre_dossier → refuse` reste permis avec un compte lié. Le client ne pose jamais
`beneficiaireUid` lui-même (immuable). **Sorties d'un pré-dossier (R-08)** : uniquement `actif`, `en_attente` (sans compte lié) ou
`refuse` ; `clos` n'est posable que depuis `actif` ou `en_attente`.

**Dossier fermé (Q-20)** : `clos`, `archive`, `refuse` sont en lecture seule ; seules écritures permises : réouverture (`statut: 'actif'`,
`cloture: deleteField()`, pilotes), archivage d'un dossier clos (`archiveLe`), `conservationJusquau` (pilotes). Notes et messages refusés.

**Réouverture (Q-04)** : la clôture effacée est copiée, dans le **même lot**, dans `dossiers/{id}/clotures/{auto}` =
`{ date, motif, bilan, par }` identiques à `cloture` + `rouvertLe: serverTimestamp()`, `rouvertPar: uid`. Lecture : personnel « sensible ».
L'identifiant doit être l'identifiant automatique du SDK (`doc(collection(…))`, 20 caractères alphanumériques, N-16). Les règles
n'imposent pas encore la présence de cette copie dans le lot de réouverture (il faudrait un identifiant déterministe, voir README).

Résumé `consentement` = exactement `{ statut: 'absent'|'valide'|'retire'|'expire', partageEquipe: bool, partagePartenaires: bool, expireLe?: 'AAAA-MM-JJ', pieceId?: string }`
(forme vérifiée à la création et à chaque mise à jour qui l'écrit). `pieceId` (≤ 128, sans `/`) = identifiant de la pièce
`dossiers/{id}/consentements/{pieceId}` qui fonde le résumé (le « consentement courant »).

**Résumé « valide » (N-09)** : toute écriture client qui **modifie** `consentement` avec `statut: 'valide'` doit porter `pieceId`, et la pièce
doit, **après le lot** : exister, ne pas porter `revocation`, avoir les mêmes `partageEquipe` / `partagePartenaires` que le résumé, et
`valideJusquau` == `expireLe` (tous deux absents, ou égaux), et ne pas être échue : `valideJusquau` absent, ou encore valable à l'heure
du serveur (date incluse ; tolérance de fuseau : refus 36 h après minuit UTC de cette date, soit 7 à 8 h après la fin du jour à Toronto ;
date impossible : refus). Un résumé `expire` ne repasse donc pas à `valide` sur la même pièce échue : recueillir une nouvelle pièce.
La pièce peut être créée dans le même lot que le résumé. Un résumé non modifié
(données antérieures sans `pieceId`) n'est pas revalidé ; `absent`, `retire`, `expire` restent posables sans pièce. Révoquer la pièce citée
par un résumé `valide` exige de réécrire le résumé dans le même lot (sur une autre pièce valide, ou `retire`), sinon la révocation est refusée.

```ts
// Recueil (DialogueConsentement → enregistrerConsentement) : pièce et résumé dans le même lot.
const k = doc(collection(db, 'dossiers', id, 'consentements'));
lot.set(k, { /* pièce */ });
lot.update(doc(db, 'dossiers', id), {
  consentement: { statut: 'valide', partageEquipe, partagePartenaires, ...(valideJusquau ? { expireLe: valideJusquau } : {}), pieceId: k.id },
  modifieLe: serverTimestamp(), modifiePar: uid,
});
```
`cloture` = `{ motif, bilan, par: uid, date: serverTimestamp() }` ; `archiveLe = serverTimestamp()` ; `statut` ne repasse jamais à `pre_dossier`.

```ts
// Validation d'un pré-dossier par l'accueil
updateDoc(doc(db, 'dossiers', id), {
  statut: 'actif', referentId: r, equipeIds: arrayUnion(r), ouvertLe: serverTimestamp(),
  modifieLe: serverTimestamp(), modifiePar: uid,
});
```

## 2. Sous-collections de `dossiers/{id}`

Aucune requête `collectionGroup`. Toujours sous un dossier précis.

| Sous-collection | Lecture (liste) | Écriture |
| :-- | :-- | :-- |
| `contacts`, `foyer` | personnel « base » et bénéficiaire titulaire : `getDocs(collection(db, 'dossiers', id, 'contacts'))` | rédacteurs de la fiche (superadmin, admin `dossiers≥1`, accueil, intervenant équipe) ; suppression permise |
| `consentements` | idem | création par les rédacteurs (`recueilliPar: uid`, `creePar: uid`, `creeLe: serverTimestamp()`, signature PNG ≤ 150 Ko) ; mise à jour = **uniquement** l'ajout unique de `revocation: { par: uid, date: serverTimestamp(), motif? }` |
| `evaluations`, `historique` | superadmin, admin `dossiers≥2`, intervenant équipe | idem ; `valide: { par: uid, le: serverTimestamp() }` posé par superadmin, admin `plans≥3` + `dossiers≥2`, intervenant équipe ; évaluation validée = figée |
| `orientations` | superadmin, admin `assignations≥2` ou `dossiers≥2`, intervenant équipe | idem |
| `interne` | rédacteurs de la fiche (lecture unitaire : `getDoc(doc(db,'dossiers',id,'interne','controle'))`) | aucune |

### `notes` — DEUX requêtes

```ts
const notes = collection(db, 'dossiers', id, 'notes');
// 1) notes d'équipe (intervenant équipe, admin notes≥1, superadmin)
query(notes, where('confidentialite', '==', 'equipe'), orderBy('date', 'desc'));
// 2) notes confidentielles dont je suis membre du cercle (intervenant, admin notes≥1)
query(notes, where('confidentialite', '==', 'confidentielle'), where('cercle', 'array-contains', uid), orderBy('date', 'desc'));
// superadmin et admin notes == 3 : requête libre possible
query(notes, orderBy('date', 'desc'));
```

Refusé : requête sans filtre (sauf superadmin / notes == 3), filtre `cercle` sur un autre uid, accueil, bénévole, bénéficiaire, admin `notes == 0`.
Cercle (S-08) : un intervenant du cercle ne lit la note que s'il est dans l'équipe **actuelle** du dossier — l'auteur retiré de l'équipe
perd aussi l'accès à ses propres notes confidentielles ; admin du cercle : `notes ≥ 1` ; hors cercle : superadmin, admin `notes == 3`.
La requête 2) reste évaluable (la condition ne dépend que du dossier) : permise à l'intervenant de l'équipe, refusée en bloc
(`permission-denied`) à l'intervenant hors équipe. Ne la lancer que si `peut('note.lire')` l'autorise **sans** exception d'auteur.
Création : intervenant équipe, admin `notes≥2`, superadmin ; `auteurId: uid`, `auteurNom` = « prénom nom » du profil (S-17) ; note
confidentielle ⇒ `cercle` contient `uid` ; dossier ouvert uniquement (Q-20).
Modification : l'auteur, toujours habilité, **dans les 24 h** suivant `creeLe` (horloge serveur) ; `auteurId`, `auteurNom`, `creeLe` immuables. Jamais de suppression.

### `documents`

```ts
const docs = collection(db, 'dossiers', id, 'documents');
// superadmin, admin dossiers≥2, intervenant équipe : libre
query(docs, orderBy('creeLe', 'desc'));
// accueil, admin dossiers==1, intervenant hors équipe : filtre OBLIGATOIRE
query(docs, where('sensibilite', '==', 'administratif'), orderBy('creeLe', 'desc'));
// bénéficiaire titulaire : filtre OBLIGATOIRE
query(docs, where('visiblePortail', '==', true), orderBy('creeLe', 'desc'));
```

`sensibilite` doit être dérivée de `categorie` (`identite`, `domicile`, `consentement` → `administratif` ; le reste → `sensible`).
Personnel : création avec `origine: 'equipe'`, sans `fichier`. Bénéficiaire (module `depotPieces` actif) **titulaire d'un dossier `actif`
ou `en_attente`** : création avec `origine: 'portail'`, `visiblePortail: true`, `statut` ∈ {`depose`,`demande`}, `deposePar` absent ou =
`uid`, sans `demandePar` ni `fichier`, puis téléversement via `PUT /api/fichiers/:dossierId/:documentId`. **Pré-dossier (R-06)** : aucune
création de fiche par le titulaire (`permission-denied`) ; la fiche d'une nouvelle pièce est créée par l'API (nombre plafonné), puis le
fichier suit par la même route `PUT`. Fournir une pièce déjà demandée (fiche existante) passe par `PUT /api/fichiers/…` seul, sur tout
dossier ouvert, pré-dossier compris. Aucune mise à jour bénéficiaire. Aucune suppression client (API).
`motifRefus` (texte ≤ 500) : posé par le personnel qui peut écrire la pièce, **uniquement** avec `statut: 'refuse'` ; à effacer
(`deleteField()`) dans la même écriture quand la pièce repasse à `valide`/`depose` (sinon refus des règles). Jamais posé par le bénéficiaire.
Un nouveau fichier sur une pièce `refuse` (équipe ou bénéficiaire, via l'API) la repasse à `depose` et efface `motifRefus`.
Demande d'une pièce visible au portail (`statut: 'demande'`, `visiblePortail: true`) : notification `echeance_document` au
`beneficiaireUid` du dossier dans le **même lot** (texte générique, lien `/portail/documents/`).

### `objectifs`, `etapes`, `planRevisions`

```ts
// Personnel (superadmin, admin plans≥1, intervenant équipe)
query(collection(db, 'dossiers', id, 'etapes'), where('objectifId', '==', oid), orderBy('ordre'));
// Bénéficiaire (module planPartage actif) : filtre OBLIGATOIRE
query(collection(db, 'dossiers', id, 'objectifs'), where('partageBeneficiaire', '==', true), orderBy('ordre'));
query(collection(db, 'dossiers', id, 'etapes'), where('partageBeneficiaire', '==', true), orderBy('ordre'));
```

`planRevisions` : jamais lisible par le bénéficiaire ; création seule (`date: serverTimestamp()`, `par: uid`, `parNom` = « prénom nom » du
profil `utilisateurs/{uid}`, tronqué à 200, **sans** `trim()` — même contrainte que `notes.auteurNom` et `messages.auteurNom`, S-17).
Écriture du plan : superadmin, admin `plans≥2`, intervenant équipe.

### `messages`

```ts
query(collection(db, 'dossiers', id, 'messages'), orderBy('creeLe', 'asc'));
addDoc(collection(db, 'dossiers', id, 'messages'), {
  auteurId: uid, auteurRole: estBeneficiaire ? 'beneficiaire' : 'personnel', auteurNom, contenu,
  creeLe: serverTimestamp(), luPar: [uid],
});
updateDoc(ref, { luPar: arrayUnion(uid) }); // seule modification permise
```

Accès : intervenant équipe, admin `dossiers≥2`, superadmin, bénéficiaire titulaire si module `messagerie` actif (`config/portail` absent ⇒
module inactif). `auteurNom` = « prénom nom » du profil de l'auteur (S-17) ; aucun nouveau message sur un dossier fermé (Q-20).

## 3. Collections racine

### `rendezVous`

Lecture (S-07) : superadmin, accueil, admin `dossiers ≥ 1` : tout ; intervenant : tout si `partageEquipeBase`, sinon ceux où il
intervient ou ceux d'un dossier de son équipe ; admin `dossiers == 0` : ceux où il intervient ; bénéficiaire : voir ci-dessous.
`lectureAgendaComplete(acteur, config)` (packages/shared) dit si la requête libre est permise ; sinon le filtre `intervenantIds` est obligatoire
(le web l'impose dans `useRendezVousPeriode`, `useOccupations`, `chargerOccupations` et n'interroge pas `participantsDossierIds`).

```ts
// Lecture complète (lectureAgendaComplete) : libre ; sinon filtre OBLIGATOIRE :
query(collection(db, 'rendezVous'), where('intervenantIds', 'array-contains', uid), orderBy('debut'));
// Intervenant de l'équipe du dossier :
query(collection(db, 'rendezVous'), where('dossierId', '==', id), orderBy('debut'));
// Bénéficiaire : DEUX filtres obligatoires
query(collection(db, 'rendezVous'), where('beneficiaireUid', '==', uid), where('visiblePortail', '==', true), orderBy('debut'));
```

`lieu` (rendez-vous et créneaux, S-16) = `{ type: 'salle'|'domicile'|'exterieur'|'telephone'|'visio', salleId? (1–200, sans `/`),
salleNom? (≤ 200), adresse? (≤ 2 000), details? (≤ 2 000) }`, aucune autre clé (lieuRendezVousSchema), vérifié à chaque écriture.

Écriture : superadmin, admin (`dossiers≥1` ou `assignations≥1`), intervenant, accueil. `rappels: { envoyes: [] }` à la création, puis jamais modifié ;
`creneauId` interdit (API). Si `beneficiaireUid` ≠ `null`, `dossierId` doit désigner le dossier dont il est titulaire. Le dossier lié doit être
lisible par l'auteur et ouvert (S-25, Q-20) : refus uniforme sinon, sans révéler son existence. Bénéficiaire : via l'API.

### `creneaux`

```ts
// Bénéficiaire (module priseRdv actif, dossier lié ACTIF ou PRE_DOSSIER) : filtre OBLIGATOIRE
query(collection(db, 'creneaux'), where('statut', '==', 'libre'), where('debut', '>=', depuis), orderBy('debut'));
```

Bénéficiaire (N-12) : lecture seulement si son profil porte `dossierId`, que ce dossier est `actif` ou `pre_dossier` (premier rendez-vous
dès la pré-demande) et qu'il en est le titulaire (`beneficiaireUid == uid`). La condition ne dépend pas du document : la requête reste
évaluable, mais elle est refusée **en bloc** pour un compte sans dossier, un dossier `en_attente`, clos, archivé ou refusé. La réservation
elle-même (API) exige en plus un courriel vérifié depuis un pré-dossier. Ne pas lancer la requête dans ces cas
(statut lu sur `dossiers/{utilisateur.dossierId}`) ; tolérer `permission-denied` si le statut change pendant l'abonnement.

Personnel sauf bénévole : lecture libre ; écriture avec `statut` ∈ {`libre`,`annule`} ; un créneau `reserve` n'est modifiable/supprimable que par l'API,
**sauf** sa libération (Q-21) par un rédacteur de l'agenda : `{ statut: 'libre', rendezVousId: deleteField(), modifieLe, modifiePar }`, permise
uniquement si le rendez-vous lié est `annule` après le lot — écrite dans le **même lot** que l'annulation (le web relit d'abord le créneau et
ne l'inclut que s'il est encore réservé pour ce rendez-vous).

### `salles`, `partenaires`

Lecture : personnel sauf bénévole, sans filtre. Écriture : `salles` superadmin/admin/accueil ; `partenaires` superadmin, admin `assignations≥2`, intervenant.

### `taches`

```ts
// Tout membre du personnel (bénévole compris) : mes tâches
query(collection(db, 'taches'), where('assigneIds', 'array-contains', uid), where('statut', '==', 'a_faire'));
// Tâches que j'ai créées
query(collection(db, 'taches'), where('creePar', '==', uid), where('statut', '==', 'a_faire'));
// Admin assignations == 1 : par pôle (un de SES pôles), une requête par pôle ou `in` sur ses pôles
query(collection(db, 'taches'), where('pole', 'in', utilisateur.poles));
// Superadmin, admin assignations ≥ 2 : libre
```

L'assigné ne modifie que `statut`, `commentaireAssigne`, `termineLe` (= `serverTimestamp()` ou `null`) + audit.
Admin `assignations == 1` : crée/modifie seulement avec `pole` ∈ ses pôles et sans `dossierId`. Pas de suppression (`statut: 'annulee'`).

### `notifications`

```ts
query(collection(db, 'notifications'), where('destinataireId', '==', uid), where('lu', '==', false), orderBy('creeLe', 'desc'));
updateDoc(ref, { lu: true });   deleteDoc(ref);
```

Champs autorisés : `destinataireId`, `emetteurId`, `type`, `titre`, `corps?`, `lien?` (chemin interne commençant par un seul `/`), `dossierId?`, `lu: false`,
`creeLe: serverTimestamp()`. **`emetteurId: uid` est obligatoire** pour toute création client.

- Lien : chemin interne commençant par un seul `/` (jamais `//` ni `/\`), sans barre oblique inverse, espace ni caractère de contrôle (S-06).
- Personnel hors bénévole : `type` ∈ types client (pas `systeme` ni types émis par l'API), `titre` ≤ 200, `corps` ≤ 2 000. Destinataire (S-06) :
  `tache` → membre `equipe` actif, sans `dossierId` ; `message`, `rdv_manque`, `pre_dossier`, `echeance_document` → `dossierId` obligatoire,
  dossier accessible à l'émetteur, destinataire membre de son équipe (ou titulaire pour `message` / `echeance_document`).
  L'interface affiche l'émetteur (`emetteurId` → nom du membre ; absent → « Système »).
- Bénéficiaire : **uniquement** `type: 'message'`, `dossierId` = son dossier (`beneficiaireUid == uid`), `destinataireId` ∈ `equipeIds` de ce dossier,
  module `messagerie` actif, `titre` et `corps` ≤ 120 (ne jamais y recopier le message).

```ts
addDoc(collection(db, 'notifications'), {
  destinataireId: dossier.referentId, emetteurId: uid, type: 'message', titre: 'Nouveau message',
  lien: `/dossiers/fiche/?id=${dossierId}&onglet=messages`, dossierId, lu: false, creeLe: serverTimestamp(),
});
```

### `audit`

```ts
addDoc(collection(db, 'audit'), {
  date: serverTimestamp(), acteurId: uid, acteurRole: role /* = claim */, acteurNom? /* = profil */,
  action /* ACTIONS_AUDIT */, cible: { type, id?, dossierId? }, details? /* ≤ 2000 */, source: 'client',
});
// Lecture : superadmin
query(collection(db, 'audit'), where('cible.dossierId', '==', id), orderBy('date', 'desc'));
```

Actions permises (S-05) : personnel — actions métier ; jamais `connexion`, `permission`, `configuration`, `ari`, `effacement` (API) ; le bénévole
ne journalise ni consultation ni export. Bénéficiaire — `creation` (document, message de son dossier), `modification` (son utilisateur, consentement),
`export` avec `cible: { type: 'droits', dossierId: son dossier }` (S-29, « Télécharger mes données »). **Bénéficiaire sans dossier lié**
(`utilisateurs/{uid}.dossierId` absent, compte auto-inscrit) : aucune entrée, pas même sur la cible `utilisateur` (N-07) — ne pas
tenter l'écriture (ou ignorer `permission-denied`). Restent possibles dans ce périmètre :
omettre une entrée, ou en créer une fausse ; les actions sensibles doivent être journalisées par l'API.

### `utilisateurs`, `equipe`, `config`, `statistiques`

- `utilisateurs` : `getDoc(doc(db, 'utilisateurs', uid))` (soi-même, même avant 2FA) ; liste : superadmin. Si `jetonsValidesApres` est posé
  (révocation par l'API, S-10), tout jeton dont `auth_time` est antérieur est refusé partout : le client doit se reconnecter.
- `equipe` : personnel (liste libre) ; bénéficiaire : `getDoc(doc(db, 'equipe', dossier.referentId))` uniquement.
- `config/portail`, `config/organisme`, `config/securite`, `config/ari` : tout compte **connecté** (`getDoc`). Pas de liste. Aucune lecture
  anonyme (N-07) : une page non connectée lit `GET /api/public/config` (API, mise en cache). Le bénéficiaire garde `securite` et `ari`
  (N-16, réserve maintenue) : le portail lit `securite.verrouillageInactiviteMin` (verrouillage de session) et `ari.actif`,
  `ari.audiences` (bulle Ari).
- `statistiques` : `getDoc` de `global` (superadmin, admin ≥ 2), `pole_{domaine}` (admin ≥ 1 du pôle, ≥ 2), `intervenant_{uid}` (soi, superadmin, admin ≥ 2) ; liste : superadmin, admin ≥ 2.
