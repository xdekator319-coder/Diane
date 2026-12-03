# Diane — Contre-audit de sécurité

> Date : 3 décembre 2026. Révision auditée : `main` à `ed575d5`.
> Contre-audit **indépendant et en lecture seule** des correctifs annoncés dans [`SUIVI.md`](SUIVI.md) pour les
> constats S-01 à S-36 de [`AUDIT-SECURITE.md`](AUDIT-SECURITE.md).

## 1. Périmètre et méthode

- **Périmètre** : `firebase/firestore.rules` et `firebase/REQUETES.md` ; `apps/api/src` (`routes/`, `lib/`, `ari/`,
  `planifie/`) ; `apps/web/src/lib/auth` ; `packages/shared/src/permissions.ts`. Quelques fichiers voisins ont été lus
  quand un constat y renvoyait (écran de fusion, rendu des réponses d'Ari, en-têtes statiques, flux de travail GitHub,
  `docs/SECURITE.md`, `docs/VIE-PRIVEE.md`).
- **Méthode** : pour chaque constat, relecture du code actuel sans partir du tableau de suivi, puis recherche de
  régressions dans ce que les correctifs ont ajouté (équipe en ajouts et retraits élémentaires, sous-collection
  `clotures`, champ `jetonsValidesApres`, fusion, export, effacement, quotas du portail, acceptation du fournisseur
  externe d'Ari).
- **Ce qui n'a pas été fait** : aucune exécution (ni émulateur, ni serveur, ni tests, ni `npm audit`), aucune requête
  vers l'instance en ligne, aucune modification de code. Tout ce qui suit est établi par lecture ; les scénarios n'ont
  pas été rejoués. La section 5 liste ce que la lecture seule ne permet pas de trancher.
- Les références sont au format `fichier:ligne`, chemins relatifs à la racine du dépôt, à la révision indiquée.

Vocabulaire des verdicts : **Confirmé** (le correctif tient), **Confirmé avec réserve** (il tient, un point voisin
reste ouvert), **Partiel conforme** (le résidu est bien celui que décrit le suivi), **Insuffisant** (le risque visé
subsiste en partie au-delà de ce que dit le suivi), **Contournable** (un scénario concret passe malgré le correctif),
**Non vérifiable** (hors de portée d'une lecture du dépôt).

## 2. Synthèse et verdict

**Verdict : l'application n'est pas prête à recevoir des données réelles.**

La majorité des correctifs tient : sur les 21 constats annoncés « Corrigé », 18 sont confirmés à la lecture (dont
plusieurs avec une réserve mineure). Trois ne tiennent pas comme annoncé :

- **S-01 (Élevé) reste contournable.** Le contrôle « courriel vérifié » prouve que quelqu'un a cliqué un lien reçu à
  cette adresse ; il ne prouve pas que le titulaire de l'adresse connaît le mot de passe du compte. Un attaquant qui
  s'inscrit avec l'adresse de la victime garde son mot de passe après la vérification, et le rattachement (par
  `/api/portail/acces` ou par la fusion) ne révoque ni ne réinitialise rien (N-01). La case « identité vérifiée en
  personne » atteste la personne présente au comptoir, pas le compte du portail, et court-circuite même le contrôle du
  courriel (N-02).
- **S-15 (Moyen) est insuffisant.** Les rappels partent aussi pour des rendez-vous masqués au portail (N-08), et le
  consentement « valide » dont ils dépendent peut être posé sans pièce par tout rédacteur de la fiche (N-09) ou
  importé d'un pré-dossier par la fusion (N-05).
- **S-17 (Faible)** : un champ de nom d'auteur libre a été oublié (`planRevisions.parNom`).

Parmi les constats annoncés « Partiel », cinq ont un résidu plus large que celui décrit : S-04 (quota), S-10
(révocation), S-13 (effacement), S-16 (schéma), S-27 (pré-demandes).

Les correctifs ont par ailleurs introduit ou laissé apparaître seize points nouveaux (section 4) : 2 élevés, 7 moyens,
6 faibles, 1 informatif groupé. Les plus sérieux touchent la **fusion** et la **réservation en ligne** : un tiers non
vérifié peut faire entrer dans un dossier réel ses messages, ses pièces, son consentement et un rendez-vous dont il
connaît la date et le lieu. Pour un organisme qui accompagne des personnes exposées à la violence, ce dernier point
est un risque pour la sécurité physique, pas seulement pour la confidentialité.

**Avant des données réelles**, il faut au minimum : corriger N-01 et N-02 (rattachement de compte), N-03 à N-05
(fusion et réservation), N-06 (sous-collection `clotures` oubliée par l'effacement et l'export), N-07 (épuisement des
quotas par un anonyme ou un compte auto-inscrit) et N-08 (rappels). Tant que ce n'est pas fait, le module
`autoInscription` doit rester désactivé : la plupart des scénarios élevés et moyens en dépendent. Portail fermé à
l'auto-inscription, le risque résiduel retombe sur N-06, N-09, N-15 et sur les constats partiels déjà connus.

## 3. Constat par constat

| N° | Gravité initiale | État annoncé | Verdict | Preuve et scénario |
| :-- | :-- | :-- | :-- | :-- |
| S-01 | Élevé | Corrigé | **Contournable** | Tiennent : courriel vérifié exigé à la liaison (`apps/api/src/routes/portail.ts:522`), fusion réservée au pilotage complet de la cible (`apps/api/src/routes/fusion.ts:117-127`), cibles non ouvertes exclues (`fusion.ts:134`), `beneficiaireUid` non modifiable par un client (`firebase/firestore.rules:710`). Ne tiennent pas : rattachement d'un compte existant sans révocation ni réinitialisation (`portail.ts:535-548`, `fusion.ts:207-217`) → N-01 ; attestation en personne sans contrôle du compte (`fusion.ts:206`) → N-02 ; `autoInscription` encore activable par un admin délégué → N-13 ; le champ `origine: 'auto_inscription'` (`portail.ts:152`) n'est relu nulle part. |
| S-02 | Moyen | Corrigé | Confirmé avec réserve | Référent et équipe limités aux membres habilités et actifs (`firestore.rules:132-135`, `558-593`). Réserves : l'accueil peut changer le référent de tout dossier ouvert, pas seulement d'un pré-dossier (`firestore.rules:642-652`) ; une écriture peut retirer plusieurs membres d'un coup. À confirmer comme voulu. |
| S-03 | Moyen | Corrigé | Confirmé avec réserve | Garde d'équipe correcte (`apps/api/src/routes/admin-dossiers.ts:280-291`). Le « filtre des rendez-vous » (`admin-dossiers.ts:326-334`) ne filtre rien pour le personnel : `agenda.lire` vaut toujours vrai (`packages/shared/src/permissions.ts:403-404`) ; sans effet ici grâce à la garde, mais le moteur partagé n'est pas aligné sur les règles de S-07. L'export omet `clotures` → N-06. |
| S-04 | Moyen | Partiel | **Insuffisant** | Le suivi ne mentionne que la liaison Cloudflare désactivée (`apps/api/wrangler.jsonc:47`). Restent aussi : deux lectures Firestore par requête anonyme avant toute limite persistante (`portail.ts:104-107`), un filtre en mémoire propre à chaque isolat et par adresse IP entière (`apps/api/src/lib/limites.ts:56`, `85`), des documents de configuration lisibles sans authentification directement dans Firestore (`firestore.rules:293-297`), et des écritures sans plafond pour tout compte auto-inscrit → N-07. |
| S-05 | Moyen | Partiel | Partiel conforme | Nom et actions liés au rôle (`firestore.rules:322-369`). Comme annoncé, une entrée peut être omise ou inventée dans ce périmètre. S'y ajoute l'absence de plafond de débit (voir N-07). |
| S-06 | Moyen | Corrigé | Confirmé avec réserve | Destinataire lié au type, lien interne strict, bénévole exclu (`firestore.rules:374-449`). Réserve : pour le type « tâche », tout intervenant peut notifier tout membre actif avec un titre et un corps libres. |
| S-07 | Moyen | Corrigé | Confirmé | Lecture restreinte aux participants ou à l'équipe du dossier (`firestore.rules:1162-1169`). L'accueil lit tout l'agenda, ce qui est conforme à la matrice des rôles. |
| S-08 | Moyen | Corrigé | Confirmé avec réserve | Cercle limité à l'équipe actuelle (`firestore.rules:958-1009`). Réserve : l'auteur garde l'accès à ses propres notes confidentielles après son retrait de l'équipe (`firestore.rules:969-971`). |
| S-09 | Moyen | Corrigé | Confirmé avec réserve | Le lien n'est renvoyé qu'en développement sur émulateur (`apps/api/src/routes/admin-utilisateurs.ts:54-56`). Réserve : c'est toujours le personnel qui choisit l'adresse du compte du portail → N-15. |
| S-10 | Moyen | Partiel | **Insuffisant** | Révocation posée à la désactivation et à la réinitialisation du second facteur, contrôlée par les règles (`firestore.rules:58-76`) et par l'API (`apps/api/src/lib/auth.ts:63-66`). Au-delà du résidu annoncé : aucune révocation quand un compte du portail est lié à un dossier ou détaché (N-01) ; le contrôle de l'API est ignoré si le champ n'est pas un horodatage, alors que les règles refusent (N-10). |
| S-11 | Moyen | Partiel | Partiel conforme, avec réserve | L'acceptation est bien exigée (`apps/api/src/ari/fournisseurs/index.ts:64`). Réserve : booléen unique, non lié au fournisseur, et non tracé au journal → N-14. |
| S-12 | Moyen | Corrigé | Confirmé | `docs/VIE-PRIVEE.md:29-41` et `docs/SECURITE.md:112-113` décrivent les traitements hors Québec sans les minimiser. |
| S-13 | Moyen | Partiel | **Insuffisant** | L'effacement parcourt `SOUS_COLLECTIONS_DOSSIER` (`admin-dossiers.ts:125`), liste qui ne contient pas `clotures` (`apps/api/src/lib/dossiers.ts:9-23`) → N-06. Les comptes auto-inscrits détachés par une fusion et les comptes jamais vérifiés ne sont purgés par aucune tâche (`apps/api/src/planifie/quotidien.ts`). |
| S-14 | Moyen | Partiel | Partiel conforme | Verrouillage en ligne et hors ligne, purge sauf écritures en attente (`apps/web/src/lib/auth/session.ts:305-334`). Le cache conservé reste en clair, comme annoncé. La session Firebase est persistée localement (`apps/web/src/lib/firebase.ts:80`) : après fermeture de l'onglet, rien ne verrouille avant la prochaine ouverture de l'application. |
| S-15 | Moyen | Corrigé | **Insuffisant** | Préférence et consentement exigés (`apps/api/src/planifie/horaire.ts:55-70`), ni lieu ni motif dans le courriel. Mais le courriel part aussi pour un rendez-vous `visiblePortail: false` (`horaire.ts:163-165` ; la condition de `horaire.ts:199` ne garde que la notification du portail) → N-08. Le consentement « valide » peut être posé sans pièce (N-09) ou importé par fusion (N-05). Pas de consentement propre aux rappels ni d'indicateur de « contact sécuritaire ». |
| S-16 | Faible | Partiel | **Insuffisant** | Le résidu dépasse les téléphones (`firestore.rules:501`) : résumé de consentement modifiable sans pièce (`firestore.rules:518-525`, `621-623`), `lieu` non borné sur les rendez-vous et les créneaux (`firestore.rules:1202`, `1236`). |
| S-17 | Faible | Corrigé | **Insuffisant** | Corrigé pour les messages, les notes, l'audit. Oubli : `planRevisions.parNom` reste un texte libre de 200 caractères (`firestore.rules:1062-1070`). |
| S-18 | Faible | Corrigé | Confirmé | Chaque segment encodé (`apps/api/src/lib/firestore.ts:409-412`), identifiants bornés par `ID_SUR` (`packages/shared/src/schemas.ts:97-99`). |
| S-19 | Faible | Corrigé | Confirmé | Validation Firestore avant l'écriture R2, avec compensation (`apps/api/src/routes/fichiers.ts:174-230`). |
| S-20 | Faible | Corrigé | Confirmé à la lecture | `apps/web/public/_headers` pose les en-têtes. Effet en production non vérifiable (section 5). |
| S-21 | Faible | Partiel | Partiel conforme | Hôtes exacts, `style-src 'unsafe-inline'` conservé (`apps/api/src/lib/securite.ts:47-64`). |
| S-22 | Faible | Corrigé | Confirmé | Actions épinglées par empreinte dans `.github/workflows/`. |
| S-23 | Faible | Partiel | Partiel conforme | Non rejoué (`npm audit` non lancé). |
| S-24 | Faible | Partiel | Partiel conforme | Seuil appliqué aux délais et aux exports (`packages/shared/src/statistiques.ts:327-331`, `362-366`) ; aucun seuil dans `apps/api/src/statistiques/recalcul.ts` : les compteurs stockés restent en clair, comme annoncé. |
| S-25 | Faible | Corrigé | Confirmé | Lecture du dossier lié évaluée après le droit de base (`firestore.rules:1182-1186`). |
| S-26 | Faible | Corrigé | Confirmé avec réserve | Message unique à l'écran (`apps/web/src/lib/auth/erreurs.ts`). Réserve : `/api/portail/inscription` répond en un temps différent selon que l'adresse a déjà un compte (`portail.ts:123`). Protection côté console non vérifiable. |
| S-27 | Faible | Partiel | **Insuffisant** | La moitié réservée aux courriels vérifiés (`portail.ts:272-281`) ne protège presque rien : une adresse jetable se vérifie en un clic, puis consomme le quota entier (100 par jour, `limites.ts:158`). Chaque pré-demande déclenche en outre jusqu'à 50 notifications et une requête sur `utilisateurs` (`portail.ts:421-444`). |
| S-28 | Informatif | Corrigé | Confirmé | `docs/SECURITE.md` existe et couvre le signalement. |
| S-29 | Informatif | Corrigé | Confirmé avec réserve | Export côté client, donc borné par les règles. La journalisation est faite par le client (`apps/web/src/features/portail/composants/TelechargementDonnees.tsx:103`) et peut donc être omise (voir S-05). |
| S-30 | Informatif | Organisme | Non vérifiable | Console Google Cloud. |
| S-31 | Informatif | Partiel | Confirmé localement | Les commits des références locales ne portent que des adresses `noreply`. La purge des objets orphelins chez l'hébergeur n'est pas vérifiable. |
| S-32 | Informatif | Organisme | Non vérifiable | Décision de l'organisme. |
| S-33 | Informatif | Partiel | Non vérifiable | Paramètres de console. |
| S-34 | Informatif | Corrigé | Confirmé | Liens rendus non cliquables, adresse affichée en clair (`apps/web/src/features/ari/composants.tsx:20-55`). |
| S-35 | Informatif | Corrigé | Confirmé comme atténuation | Historique borné et marqué (`apps/api/src/ari/garde-fous.ts`), mais toujours fourni par le client et non signé : le risque est réduit, pas supprimé. |
| S-36 | Informatif | Corrigé | Confirmé | Refus hors hôte local (`apps/api/src/lib/securite.ts:111-119`, appelé en tête de `apps/api/src/index.ts:18`) ; mode émulateur seulement en `dev` (`apps/api/src/lib/jetons.ts:103`). |

## 4. Failles nouvelles et régressions

### Gravité élevée

#### N-01 — Pré-détournement de compte : rattachement sans révocation ni réinitialisation

- **Où** : `apps/api/src/routes/portail.ts:520-548` et `559-564` (liaison d'un compte existant) ;
  `apps/api/src/routes/fusion.ts:207-217` (rattachement automatique à la fusion).
- **Scénario** (auto-inscription active) :
  1. L'attaquant connaît l'adresse courriel d'une personne suivie. Il s'inscrit au portail avec cette adresse et un
     mot de passe qu'il choisit, se connecte, et déclenche le courriel de vérification.
  2. La victime reçoit un courriel légitime de l'organisme qui l'accompagne et clique. Le compte devient « vérifié » ;
     le mot de passe reste celui de l'attaquant.
  3. Soit l'attaquant dépose une pré-demande au nom de la victime, et la fusion rattache automatiquement le compte
     parce que l'adresse vérifiée est celle du dossier (`fusion.ts:212-216`) ; soit le personnel donne plus tard
     l'accès au portail à cette adresse, et `/acces` lie le compte existant (`portail.ts:535`, `562`).
  4. L'attaquant a désormais accès au portail du dossier réel : messages, pièces partagées, rendez-vous, plan.
- L'invitation envoyée ensuite est un lien de réinitialisation. Si la victime s'en sert, l'attaquant perd l'accès,
  mais seulement à ce moment-là, et son jeton en cours reste accepté puisque `jetonsValidesApres` n'est pas posé.
  Si elle ne s'en sert pas, l'accès dure.
- **Correctif proposé** : au moment de lier un compte *existant* à un dossier (les deux routes), dans la même
  opération : remplacer le mot de passe par une valeur aléatoire, révoquer les sessions (`validSince` et
  `jetonsValidesApres`), puis envoyer le lien de définition du mot de passe à l'adresse. Seule la personne qui lit la
  boîte entre alors dans le compte. En complément, refuser de lier un compte `origine: 'auto_inscription'` sans cette
  remise à zéro, et tester le scénario sur émulateur.

#### N-02 — « Identité vérifiée en personne » atteste la personne, pas le compte

- **Où** : `apps/api/src/routes/fusion.ts:206` ; libellé dans
  `apps/web/src/features/dossiers/pre-dossiers/DetailPreDossier.tsx:72-79`.
- **Scénario** : l'attaquant dépose une pré-demande au nom de la victime, avec *sa propre* adresse (vérifiée ou non :
  cette branche ne regarde pas `courrielVerifie`). La détection de doublon rapproche le pré-dossier du dossier réel.
  La victime se présente à un rendez-vous, l'intervenant contrôle sa pièce d'identité, répond « Oui, vérifiée en
  personne » et fusionne. Le compte de l'attaquant est rattaché au dossier réel. L'intervenant a répondu honnêtement
  à la question posée ; la question ne porte pas sur le bon objet.
- Variante sans fusion : la validation directe d'un pré-dossier (`firestore.rules:647`, `658-661`) conserve le
  `beneficiaireUid` du compte auto-inscrit sans aucun contrôle que ce compte appartient à la personne rencontrée.
- **Correctif proposé** : remplacer le booléen par une preuve de contrôle du compte par la personne présente, par
  exemple un code à usage unique affiché dans le portail du compte et saisi par l'intervenant. À défaut, toujours
  détacher le compte à la fusion et réinviter par `/acces` à l'adresse du dossier, avec le correctif de N-01.
  Appliquer la même exigence à la validation d'un pré-dossier.

### Gravité moyenne

#### N-03 — Réservation en ligne sur un pré-dossier non validé ; le rendez-vous suit la fusion

- **Où** : `apps/api/src/routes/portail.ts:643` (seul `beneficiaireUid` est contrôlé, pas le statut du dossier) ;
  `apps/api/src/routes/fusion.ts:245-258`.
- **Scénario** : un compte auto-inscrit, même non vérifié, réserve un créneau depuis son pré-dossier ; la même route
  accepte un dossier clos ou refusé. À la fusion, le rendez-vous est rattaché au dossier réel. Si le compte est
  détaché, le rendez-vous est seulement masqué au portail (`fusion.ts:253`) : il reste actif dans l'agenda du dossier
  de la victime, le créneau reste pris, et l'auteur de la pré-demande en connaît la date, l'heure et le lieu. Si le
  dossier réel a choisi le courriel, la victime reçoit même le rappel (voir N-08).
- **Correctif proposé** : n'autoriser la réservation que sur un dossier `actif` ; à la fusion, annuler et libérer les
  rendez-vous réservés en ligne depuis le pré-dossier quand le compte n'est pas rattaché, et signaler à
  l'intervenant ceux qui sont repris.

#### N-04 — Fusion : messages et pièces d'un tiers non vérifié injectés dans le dossier réel

- **Où** : `apps/api/src/routes/fusion.ts:140-180` (pièces) et `183-200` (messages), exécutés avant la décision de
  rattachement (`fusion.ts:203`) et quelle qu'en soit l'issue.
- **Scénario** : les messages écrits depuis le pré-dossier (possibles puisque `ouvert()` inclut `pre_dossier`,
  `firestore.rules:214`, `1108-1140`) et les pièces déposées sont déplacés dans le dossier cible même si l'identité
  n'est pas établie. Le nom d'auteur est celui choisi à l'inscription. Si la personne réelle a un compte du portail,
  elle voit ces messages et les pièces `visiblePortail`. C'est un canal de contact non sollicité, voire de
  harcèlement, vers une personne suivie. Les messages sont écrits en `remplacer` (`fusion.ts:192`) : un identifiant
  déjà présent dans la cible serait écrasé.
- **Correctif proposé** : quand le compte n'est pas rattaché, ne pas déplacer les messages (les laisser dans le
  pré-dossier refusé) et déplacer les pièces en `visiblePortail: false` avec une mention d'origine ; écrire les
  messages en `creer`.

#### N-05 — Fusion : le consentement d'un tiers rend « valide » celui du dossier réel

- **Où** : `apps/api/src/routes/fusion.ts:71-88` et `259-268` ; la pré-demande pose `statut: 'valide'` d'office
  (`apps/api/src/routes/portail.ts:325-329`).
- **Scénario** : la cible n'a pas de consentement ou un consentement expiré ; le pré-dossier, rempli par une personne
  non vérifiée, en a un « valide » avec les partages qu'elle a cochés. Après fusion, le dossier réel est « valide »
  avec ces partages, y compris quand le compte est détaché pour identité non établie. Ce statut ouvre les rappels par
  courriel et les partages avec l'équipe ou les partenaires.
- **Correctif proposé** : ne reprendre le consentement du pré-dossier que si le compte est rattaché ; sinon conserver
  la pièce pour mémoire, sans toucher au résumé de la cible.

#### N-06 — Sous-collection `clotures` ni effacée ni exportée

- **Où** : `apps/api/src/lib/dossiers.ts:9-23` (liste sans `clotures`) ; utilisée par l'effacement
  (`apps/api/src/routes/admin-dossiers.ts:125`) et l'export (`admin-dossiers.ts:295-304`). Aucune occurrence de
  `clotures` dans `apps/api/src`.
- **Conséquence** : après un « effacement définitif », les bilans de clôture archivés à chaque réouverture
  (`firestore.rules:849-865`, jusqu'à 20 000 caractères) subsistent sous un dossier supprimé. L'export remis au
  titre du droit d'accès est incomplet. L'indicateur d'achèvement de l'effacement est donc faux pour tout dossier
  rouvert au moins une fois.
- **Correctif proposé** : ajouter `clotures` à `SOUS_COLLECTIONS_DOSSIER`, avec un test qui compare cette liste aux
  blocs `match` des règles pour qu'un prochain ajout ne soit pas oublié ; repasser l'effacement sur les dossiers déjà
  traités si l'instance en contient.

#### N-07 — Épuisement des quotas Firestore par un anonyme ou un compte auto-inscrit

- **Lectures** (50 000 par jour sur le palier gratuit) :
  - `config/portail` et `config/organisme` sont lisibles sans authentification, directement par le SDK
    (`firebase/firestore.rules:293-297`). Aucune limite applicative ne s'applique à ces lectures.
  - `/api/portail/inscription` lit la configuration avant la limite persistante (`portail.ts:104-107`). Le filtre en
    mémoire qui précède est propre à chaque isolat et indexé sur l'adresse IP entière (`limites.ts:56`, `85`) : une
    rotation dans un préfixe IPv6 le contourne.
  - Chaque requête authentifiée coûte deux lectures (`apps/api/src/lib/auth.ts:55`).
- **Écritures** (20 000 par jour) : un compte auto-inscrit, même non vérifié et sans dossier, peut créer des entrées
  d'audit sans plafond (`firestore.rules:339-349`, branche « utilisateur ») et appeler `/api/session/connexion`, deux
  écritures par appel, sans limite (`apps/api/src/routes/session.ts:51-64`).
- **Conséquence** : quota épuisé, l'application refuse lectures ou écritures à tout le personnel jusqu'au lendemain.
- **Correctif proposé** : servir la configuration publique par le Worker avec un cache et fermer la lecture anonyme
  dans les règles ; lire la configuration d'inscription depuis un cache en mémoire de courte durée ; plafonner
  `/session/connexion` par compte ; retirer au bénéficiaire sans dossier la création d'entrées d'audit côté client
  (ou la passer par l'API) ; activer App Check ; regrouper les adresses IPv6 par préfixe /64. La limitation de débit
  de Cloudflare ou un palier payant avec alerte de budget restent la seule protection complète.

#### N-08 — Rappels par courriel pour des rendez-vous masqués au portail

- **Où** : `apps/api/src/planifie/horaire.ts:163-165` ; `visiblePortail` n'est testé qu'en `horaire.ts:199`.
- **Régression** : l'audit initial relevait que les rendez-vous `visiblePortail: false` étaient exclus des rappels.
  Depuis l'extension des rappels aux dossiers sans compte du portail, le courriel part pour tout rendez-vous du
  dossier. Un rendez-vous que l'équipe a volontairement masqué à la personne lui est annoncé par courriel.
- **Correctif proposé** : n'envoyer le courriel que si `visiblePortail !== false`, ou introduire un champ explicite
  « rappel à la personne » distinct de la visibilité.

#### N-09 — Consentement « valide » posable sans pièce par tout rédacteur de la fiche

- **Où** : `firebase/firestore.rules:518-525` et `621-623`.
- **Scénario** : la création force le statut à « absent », mais une mise à jour de la fiche par tout rôle qui peut en
  modifier l'identité, accueil compris, peut écrire `statut: 'valide'` sans qu'un document existe dans
  `consentements`. Les rappels et les partages reposent sur ce seul résumé.
- **Correctif proposé** : dans les règles, n'accepter le passage à « valide » que si un document de consentement
  existe (`exists`/`getAfter` sur un identifiant référencé par le résumé), ou réserver ce champ à l'API.

### Gravité faible

#### N-10 — Révocation de session ignorée par l'API si le champ est mal typé

- **Où** : `apps/api/src/lib/auth.ts:63-64` : le contrôle ne s'applique que si `jetonsValidesApres` est un
  horodatage. Les règles, elles, refusent quand le champ existe sans être un horodatage (`firestore.rules:61-65`).
- Seul le compte de service écrit ce champ aujourd'hui, d'où la gravité faible ; mais une restauration ou un import
  qui le sérialiserait autrement désactiverait la révocation côté API sans bruit.
- **Correctif proposé** : refuser le jeton dès que le champ est présent et n'est pas un horodatage.

#### N-11 — Téléversements sans plafond, statut du dossier ignoré

- **Où** : `apps/api/src/routes/fichiers.ts` (aucun contrôle du statut ni du nombre de pièces) ; dépôt par le
  bénéficiaire permis sur un pré-dossier (`firestore.rules:887-955`).
- Un compte auto-inscrit peut déposer des pièces de 15 Mo sans limite de nombre sur son pré-dossier et saturer le
  stockage gratuit.
- **Correctif proposé** : plafond de pièces et de volume par dossier et par jour, plus strict sur un pré-dossier ;
  refuser le dépôt sur un dossier clos, refusé ou archivé.

#### N-12 — Créneaux libres lisibles par tout compte auto-inscrit

- **Où** : `firebase/firestore.rules:1239-1242`.
- Un compte non vérifié et sans dossier validé lit tous les créneaux libres, avec les noms des intervenants et les
  lieux. **Correctif proposé** : exiger un dossier `actif` lié au compte, ou servir les créneaux par l'API sans les
  noms.

#### N-13 — `autoInscription` activable par un administrateur délégué

- **Où** : `apps/api/src/routes/admin-config.ts:56-71` ; `autoInscription` figure dans `MODULES_PORTAIL`
  (`packages/shared/src/constantes.ts:673-680`).
- L'audit initial recommandait de réserver cette bascule au super administrateur ; ce n'est pas fait. Tant que N-01
  à N-05 sont ouverts, cette bascule ouvre toute la surface d'attaque.
- **Correctif proposé** : exclure `autoInscription` de la bascule déléguée.

#### N-14 — Acceptation du fournisseur externe d'Ari : ni liée au fournisseur ni tracée

- **Où** : `apps/api/src/ari/fournisseurs/index.ts:64` (booléen unique) ; `apps/api/src/routes/admin-config.ts:78`
  et `89` (journal réduit à `config/ari`, document remplacé en entier).
- Une acceptation donnée pour un fournisseur vaut pour un autre si l'on change de choix ensuite. Le journal ne dit ni
  qui a accepté quoi, ni quand la valeur a changé.
- **Correctif proposé** : enregistrer l'acceptation avec le fournisseur, la date et l'auteur, la rendre caduque quand
  le fournisseur change, et détailler l'entrée d'audit.

#### N-15 — `/acces` : adresse du compte choisie librement par le personnel

- **Où** : `apps/api/src/routes/portail.ts:476-488` (tout rôle du personnel qui peut modifier la fiche) et `550-553`
  (compte créé `courrielVerifie: true`).
- Un membre du personnel trompé par téléphone (« j'ai changé d'adresse »), ou malveillant, ouvre le portail du
  dossier à une adresse tierce. Aucune comparaison avec l'adresse de la fiche, aucun contrôle du statut du dossier.
- **Correctif proposé** : exiger que l'adresse soit celle de `coordonnees.courriel` du dossier (la changer reste un
  acte distinct et journalisé), refuser les dossiers non ouverts, et notifier le référent.

### Informatif

#### N-16 — Points divers

- `config/portail` et `config/organisme`, lisibles par tous, contiennent `modifiePar`, l'identifiant d'un compte
  d'administration (`admin-config.ts:86`).
- La fusion n'est pas atomique : pièces et messages sont validés avant le lot final (`fusion.ts:170`, `189`). Un
  échec ensuite laisse la cible modifiée et le pré-dossier encore ouvert ; la reprise est prévue, mais N-04 s'en
  trouve aggravé.
- L'archivage d'une clôture n'est pas imposé par les règles à la réouverture, et l'identifiant du document est libre
  (`firestore.rules:849-865`).
- `dossierId` de l'entrée d'audit d'Ari n'est pas vérifié contre un dossier lisible par l'appelant.
- Les comptes auto-inscrits jamais vérifiés ne sont purgés par aucune tâche planifiée.

## 5. Ce que la lecture seule ne permet pas de vérifier

- **Console Firebase et Google Cloud** : restriction de la clé (S-30), inscription côté client désactivée, protection
  contre l'énumération, politique de mot de passe, domaines autorisés (S-26, S-33).
- **Comportement réel d'Identity Platform** : état `emailVerified` après une réinitialisation de mot de passe, délai
  effectif de révocation des jetons, effet d'un changement de mot de passe sur les sessions en cours. Les scénarios
  N-01 et N-02 sont établis par le code ; leur déroulé exact doit être rejoué sur émulateur.
- **Règles Firestore** : relues, pas exécutées. Le budget d'expressions, l'évaluation de `get`/`getAfter` et les cas
  limites des listes d'équipe demandent les tests sur émulateur.
- **Production** : en-têtes réellement servis (S-20), valeur de l'environnement (S-36), consommation des quotas,
  disponibilité de la limitation de débit de Cloudflare (S-04), envoi réel des courriels.
- **Tiers** : conditions contractuelles et lieux de traitement des fournisseurs d'IA et de courriel (S-11, S-12),
  purge de l'ancien commit chez l'hébergeur du dépôt (S-31).
- **Dépendances** : `npm audit` non lancé (S-23) ; tests unitaires et `typecheck` non lancés.
- **Hors périmètre** : le reste de `apps/web` (écrans, cache hors ligne au-delà de `lib/auth`), les scripts de
  sauvegarde et de restauration.

## 6. Ordre de traitement suggéré

1. Garder `autoInscription` désactivé et le retirer de la bascule déléguée (N-13).
2. Rattachement de compte : N-01, N-02, puis N-15.
3. Fusion et réservation : N-03, N-04, N-05.
4. Effacement et export : N-06.
5. Rappels et consentement : N-08, N-09.
6. Quotas : N-07, N-11, S-27.
7. Résidus faibles : N-10, N-12, N-14, S-17 (`planRevisions.parNom`), N-16.
8. Rejouer sur émulateur les scénarios N-01 à N-05 après correction, puis mettre à jour `SUIVI.md` : S-01, S-15 et
   S-17 ne devraient plus y figurer comme « Corrigé ».
