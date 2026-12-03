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
| `utilisateurs`, `equipe`, `config/*`, `statistiques/*`, `courriels`, `limites`, `…/interne/*` | tout (aucune écriture client) |
| `dossiers` | `numero`, `canal`, `creeLe`, `creePar` après création ; `beneficiaireUid` (toujours `null` à la création, puis immuable) ; `statut: 'pre_dossier'` |
| `…/documents` | `fichier` (et donc `fichier.sha256`), `sha256`, `alertesEnvoyees`, `origine` après création |
| `…/notes` | `auteurId`, `auteurNom`, `creeLe` après création |
| `…/consentements` | tout sauf l'ajout unique de `revocation` |
| `…/messages` | tout sauf `luPar` (ajout de soi-même) |
| `…/evaluations` | tout, une fois `valide` posé |
| `rendezVous` | `rappels` (≠ `{ envoyes: [] }` à la création), `creneauId` |
| `creneaux` | `statut: 'reserve'`, `rendezVousId` (réservation = API) |
| `taches` | `commentaireAssigne`, `termineLe` à la création |
| `notifications` | `lu: true` à la création, type `systeme`, `emetteurId` ≠ uid |
| `audit` | `source: 'serveur'` ; tout après création |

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
`canal` ∈ {`accueil`,`intervenant`}, `identite` {`nom`,`prenom`…}, `coordonnees`, `recherche` (≤ 100), `cleDoublon`, `referentId`, `equipeIds` (≤ 50),
`beneficiaireUid: null`, `domaines` (≤ 5) + audit. Facultatifs : `situationMatrimoniale`, `urgenceGlobale`, `urgences`, `consentement`, `ouvertLe` (= `serverTimestamp()`),
`dernierContactLe`, `conservationJusquau`. Si `referentId` est défini, il doit être dans `equipeIds`. Équipe initiale :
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
| accueil (pilotage limité) | `statut` uniquement `pre_dossier → actif|refuse` ; `ouvertLe = serverTimestamp()` sur un pré-dossier ; `referentId` + `equipeIds` où l'équipe ne **gagne** que le nouveau référent et ne **perd** que l'ancien |

Résumé `consentement` = exactement `{ statut: 'absent'|'valide'|'retire'|'expire', partageEquipe: bool, partagePartenaires: bool, expireLe?: 'AAAA-MM-JJ' }`
(vérifié à la création et à chaque mise à jour).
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
Création : intervenant équipe, admin `notes≥2`, superadmin ; `auteurId: uid` ; note confidentielle ⇒ `cercle` contient `uid`.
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
Personnel : création avec `origine: 'equipe'`, sans `fichier`. Bénéficiaire (module `depotPieces` actif) : création avec `origine: 'portail'`,
`visiblePortail: true`, `statut` ∈ {`depose`,`demande`}, `deposePar` absent ou = `uid`, sans `demandePar` ni `fichier`, puis téléversement via
`PUT /api/fichiers/:dossierId/:documentId`. Aucune mise à jour bénéficiaire. Aucune suppression client (API).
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

`planRevisions` : jamais lisible par le bénéficiaire ; création seule (`date: serverTimestamp()`, `par: uid`).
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

Accès : intervenant équipe, admin `dossiers≥2`, superadmin, bénéficiaire titulaire si module `messagerie` actif.

## 3. Collections racine

### `rendezVous`

```ts
// Personnel (superadmin, admin, intervenant, accueil) : libre
query(collection(db, 'rendezVous'), where('intervenantIds', 'array-contains', uid), orderBy('debut'));
query(collection(db, 'rendezVous'), where('dossierId', '==', id), orderBy('debut'));
// Bénéficiaire : DEUX filtres obligatoires
query(collection(db, 'rendezVous'), where('beneficiaireUid', '==', uid), where('visiblePortail', '==', true), orderBy('debut'));
```

Écriture : superadmin, admin (`dossiers≥1` ou `assignations≥1`), intervenant, accueil. `rappels: { envoyes: [] }` à la création, puis jamais modifié ;
`creneauId` interdit (API). Si `beneficiaireUid` ≠ `null`, `dossierId` doit désigner le dossier dont il est titulaire. Bénéficiaire : via l'API.

### `creneaux`

```ts
// Bénéficiaire (module priseRdv actif) : filtre OBLIGATOIRE
query(collection(db, 'creneaux'), where('statut', '==', 'libre'), orderBy('debut'));
```

Personnel sauf bénévole : lecture libre ; écriture avec `statut` ∈ {`libre`,`annule`} ; un créneau `reserve` n'est modifiable/supprimable que par l'API.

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

- Personnel : `type` ≠ `systeme`, `titre` ≤ 200, `corps` ≤ 2 000, destinataire libre (p. ex. le bénéficiaire titulaire pour un `message`).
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
  date: serverTimestamp(), acteurId: uid, acteurRole: role /* = claim */, acteurNom?,
  action /* ACTIONS_AUDIT */, cible: { type, id?, dossierId? }, details? /* ≤ 2000 */, source: 'client',
});
// Lecture : superadmin
query(collection(db, 'audit'), where('cible.dossierId', '==', id), orderBy('date', 'desc'));
```

### `utilisateurs`, `equipe`, `config`, `statistiques`

- `utilisateurs` : `getDoc(doc(db, 'utilisateurs', uid))` (soi-même, même avant 2FA) ; liste : superadmin.
- `equipe` : personnel (liste libre) ; bénéficiaire : `getDoc(doc(db, 'equipe', dossier.referentId))` uniquement.
- `config/portail`, `config/organisme` : publics (`getDoc`) ; `config/securite`, `config/ari` : connecté. Pas de liste.
- `statistiques` : `getDoc` de `global` (superadmin, admin ≥ 2), `pole_{domaine}` (admin ≥ 1 du pôle, ≥ 2), `intervenant_{uid}` (soi, superadmin, admin ≥ 2) ; liste : superadmin, admin ≥ 2.
