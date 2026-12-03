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
Le 2FA est simulé en passant `firebase: { sign_in_provider: 'password', sign_in_second_factor: 'totp' }` dans le jeton de test
(rules-unit-testing 6.x fusionne ces options dans le JWT simulé).

## Déploiement

```sh
npx firebase deploy --only firestore --project diane-dossiers-sociaux   # règles + index
```

Avant tout déploiement : `npm run test:regles` au vert. Les index en trop sur le projet ne sont pas supprimés automatiquement.

## Ce que les règles garantissent

- Refus par défaut ; aucune requête `collectionGroup` client ; `courriels`, `limites`, `mfaAide`, `interne/*` (écriture), `utilisateurs`, `equipe`, `config`, `statistiques` : aucune écriture client.
- Tout accès du personnel exige : connecté, `utilisateurs/{uid}.actif == true`, claim `role` == rôle du document, 2FA TOTP (sauf `mfaObligatoire == false` ; config absente ⇒ 2FA exigé). Le bénéficiaire : connecté, actif, claim concordant.
- Désactivation d'un compte, changement de permissions, de `partageEquipeBase` ou d'un module du portail : effet **immédiat** (lus à chaque requête).
- Matrice §3.2 en lecture et en écriture, avec validation des champs (liste fermée, types, tailles), champs d'audit horodatés par le serveur et attribués à l'appelant, champs immuables.
- Journal d'audit : création seule, `acteurId`/`acteurRole`/`date`/`source` non falsifiables, jamais modifié ni supprimé.

### Interprétations plus strictes que `peut()` (packages/shared)

1. **Notes confidentielles** : un membre du cercle ne lit que s'il est intervenant ou admin `notes ≥ 1` (jamais accueil, bénévole, admin `notes == 0`).
2. **Tâches** : un admin `assignations == 1` ne voit que les tâches de ses pôles ou qu'il a créées (`peut()` : toutes) ; il crée avec un `pole` obligatoire et sans `dossierId`.
3. **Notes** : l'auteur ne modifie sa note dans les 24 h que s'il est **toujours** habilité à écrire (p. ex. toujours dans l'équipe).
4. **Rendez-vous** : le bénéficiaire ne lit que ceux où `visiblePortail == true` (en plus de `beneficiaireUid == uid`) ; `beneficiaireUid` doit être le titulaire du `dossierId` lié.
5. **Dossier, création** : équipe initiale bornée selon le créateur (intervenant : lui seul ; accueil : le référent ; admin `dossiers == 1` : personne).
6. **Accueil** : ne modifie pas `domaines` (le résumé `consentement` lui est ouvert, forme validée) ; ses changements d'équipe se limitent au remplacement du référent.
7. **Évaluations** : une évaluation validée (`valide`) est figée ; `planRevisions` jamais lisibles par le bénéficiaire.
8. **Documents** : `sensibilite` doit être dérivée de `categorie` ; aucune suppression client (API).
9. **Créneaux** : statut `reserve` et `rendezVousId` réservés à l'API.
10. **Notifications** : `emetteurId == uid` obligatoire ; type `systeme` réservé à l'API ; liens internes uniquement ; le bénéficiaire ne crée que des notifications `message` courtes vers l'équipe de son dossier (module `messagerie`).
11. **Modules du portail** : `config/portail` absent ⇒ modules considérés **inactifs** (le contrat prévoit `true` par défaut ; l'API doit amorcer le document).

## Ce qui relève de l'API (compte de service, hors règles)

Comptes, claims et `utilisateurs`/`equipe` ; configuration ; pré-dossiers (`pre_dossier`, canal `portail`, doublons, quotas, module `autoInscription`) ;
lien bénéficiaire ↔ dossier (`beneficiaireUid`, `utilisateurs.dossierId`) ; fichiers (`fichier`, `sha256`, suppression des documents, R2) ;
réservations (`creneaux`, `rendezVous` du bénéficiaire) ; rappels ; statistiques ; Ari (module `ari`) ; effacement définitif ; `courriels`.

## Limites connues (non vérifiables par les règles)

- Le cache hors-ligne côté client n'est pas chiffré par le SDK (voir `docs/ARCHITECTURE.md` §7).
- La journalisation des **consultations** côté client est « au mieux » : les règles ne peuvent pas forcer l'écriture d'une entrée d'audit.
- Le contenu textuel (notes, consignes de tâches, titres de notifications) n'est pas analysé : un membre du personnel peut y écrire une donnée sensible.
- Les uid placés dans `equipeIds`, `cercle`, `assigneIds`, `destinataireId` ne sont pas vérifiés (rôle, existence) faute de budget `get()`.
- Un `serverTimestamp()` écrit hors ligne prend l'heure de synchronisation : la fenêtre de 24 h des notes court jusqu'à la synchronisation.
