# Diane — Suivi des constats d'audit

> État au 4 décembre 2026, après la vague de correctifs, les correctifs du contre-audit de sécurité, ceux de la
> relecture indépendante de ce contre-audit, ceux de la troisième relecture et la passe auto-inscription.
> Sources : [`AUDIT-SECURITE.md`](AUDIT-SECURITE.md) (S-01 à S-36), [`AUDIT-QUALITE.md`](AUDIT-QUALITE.md) (Q-01 à Q-43, F-01 à F-23),
> [`CONTRE-AUDIT-SECURITE.md`](CONTRE-AUDIT-SECURITE.md) (relecture des correctifs, N-01 à N-16),
> [`RELECTURE-CONTRE-AUDIT.md`](RELECTURE-CONTRE-AUDIT.md) (relecture des correctifs du contre-audit, R-01 à R-08),
> [`RELECTURE-3E-PASSE.md`](RELECTURE-3E-PASSE.md) (relecture des correctifs R-01 à R-08, scénarios T-01 à T-08),
> [`RECETTE.md`](RECETTE.md) (essais dans le navigateur).

## Clôture des audits (4 décembre 2026)

Décision du propriétaire de l'instance : **les audits et relectures sont clos**. Trois relectures successives ont
soulevé 16, 8 puis 8 scénarios sans converger : chaque vague de correctifs ajoutait du code que la relecture suivante
attaquait, sans seuil de gravité ni critère d'arrêt. Aucune nouvelle relecture ouverte n'est commandée.

Règle pour la suite :

- un défaut n'est corrigé que s'il touche une fonction activée **et** qu'un tiers peut l'exploiter sans erreur ni
  complicité d'un membre du personnel ;
- tout le reste est une **limite connue** : elle reste consignée dans ce document (états « Partiel » et « Ouvert »,
  section « Limites connues »), avec la condition qui la rouvre ;
- une limite n'est rouverte que par un fait nouveau : incident, changement de périmètre (lancement public, nouveau
  module), ou décision du propriétaire.

Auto-inscription : par décision du propriétaire, le module `autoInscription` est **activé pour la phase d'essai par
l'organisme récipiendaire** (en production depuis le 4 décembre 2026, après le déploiement de la passe). Sa mise en veilleuse sera décidée au lancement public. Une dernière passe de correctifs,
bornée et sans relecture ouverte à la suite, traite les défauts de ce parcours qu'un tiers peut exploiter seul (voir
« Passe auto-inscription »). Les réserves des relectures sur ce module restent consignées ci-dessous ; elles valent
surtout pour des données réelles de personnes à risque.

## Comment lire ce tableau

- **Corrigé** : le correctif est dans le code et couvert par des tests automatisés (unitaires ou règles Firestore sur émulateur).
  Le contre-audit de sécurité a relu la première vague de correctifs ; une relecture indépendante a relu ceux du
  contre-audit ; une troisième relecture a relu les correctifs de la précédente (marqués « 3ᵉ passe »). Les
  correctifs entraînés par cette troisième relecture (marqués « 4ᵉ passe ») n'ont pas été relus par un tiers à leur
  tour, pas plus que ceux de la passe auto-inscription (marqués « 5ᵉ passe ») : les audits sont clos. L'audit de
  qualité n'a pas été rejoué.
- **Partiel** : le risque est réduit, une partie reste ouverte (précisée).
- **Ouvert** : rien n'a changé dans le code.
- **Organisme** : relève d'une décision ou d'une action du propriétaire de l'instance (console, contrat, politique).

Décompte : sécurité 36 constats — 20 corrigés, 14 partiels, 2 à la charge de l'organisme ; contre-audit 16 constats —
11 corrigés, 5 partiels ; relecture 8 scénarios — 4 corrigés, 4 partiels ; troisième relecture 8 scénarios —
2 corrigés, 5 partiels, 1 ouvert ;
qualité (Q) 43 constats — 36 corrigés, 7 partiels. Les 23 constats mineurs F n'ont pas été traités un par un.

## Sécurité

| N° | Constat | État | Précision |
| :-- | :-- | :-- | :-- |
| S-01 | Rattachement d'un compte non vérifié à un dossier réel | Corrigé (2ᵉ passe) | Le contre-audit a montré que la première correction était contournable (N-01, N-02). Désormais : tout compte existant lié à un dossier est repris en main (mot de passe remplacé, sessions révoquées, lien envoyé à l'adresse) ; la fusion ne rattache un compte que si son courriel vérifié est celui de la fiche cible ; l'attestation « identité vérifiée en personne » est supprimée. |
| S-02 | Référent désigné librement | Corrigé | Membres habilités et actifs seulement ; équipe initiale de 3 au plus, les suivants s'ajoutent depuis la fiche. |
| S-03 | Export de dossier trop large | Corrigé | Super administrateur, ou équipe avec lecture et pilotage ; rendez-vous filtrés. |
| S-04 | Déni de service sur le quota Firestore | Partiel | Filtre en mémoire et plafonds par adresse (IPv6 par /64) et globaux ; configuration publique servie par l'API avec cache, lecture anonyme fermée dans Firestore ; connexions plafonnées par compte. Restent : pas d'App Check, liaison de limitation de débit de Cloudflare désactivée, filtre en mémoire propre à chaque isolat (voir N-07). |
| S-05 | Journal d'audit falsifiable et non exhaustif | Partiel | Chaque client est limité à son nom et aux actions de son rôle, mais peut encore omettre une entrée ou en créer une fausse dans ce périmètre. Une journalisation entièrement côté serveur reste à faire. |
| S-06 | Notifications arbitraires, expéditeur invisible | Corrigé | Destinataire lié à l'émetteur selon le type, liens internes stricts, émetteur affiché. |
| S-07 | Rendez-vous lisibles hors périmètre | Corrigé | Limite : un lecteur restreint ne voit plus les ateliers collectifs d'un dossier. |
| S-08 | Notes confidentielles et « cercle » | Corrigé | |
| S-09 | Prise de contrôle par le lien de réinitialisation | Corrigé | En production, le lien n'est jamais renvoyé au personnel : Firebase l'envoie à l'adresse du compte. |
| S-10 | Second facteur « au premier usage », fenêtre de jeton | Partiel | Sessions révoquées à la désactivation, à la réinitialisation du second facteur et à toute liaison d'un compte à un dossier (`jetonsValidesApres`, contrôlé par l'API et les règles ; un champ mal typé vaut refus). L'enrôlement au premier usage reste le modèle retenu. |
| S-11 | Ari : données vers des fournisseurs hors Canada | Partiel | Un fournisseur externe exige une acceptation explicite enregistrée ; sinon Workers AI. Tout fournisseur traite hors Canada : voir `VIE-PRIVEE.md`. Ari reste désactivée par défaut. |
| S-12 | Résidence des données surévaluée | Corrigé | Documentation rectifiée. |
| S-13 | Effacement incomplet, durées non définies | Partiel | Effacement étendu (comptes, fichiers, créneaux, rendez-vous de groupe, tâches, notifications, bilans de clôture) avec indicateur d'achèvement ; purge quotidienne des comptes auto-inscrits sans dossier après 30 jours. Les durées de conservation restent à fixer par l'organisme. |
| S-14 | Appareil perdu : cache en clair | Partiel | Verrouillage aussi hors ligne, purge du cache s'il n'y a pas d'écriture en attente. Sinon le cache reste sur le disque, non chiffré. Pas de mode « appareil partagé ». |
| S-15 | Rappels par courriel sans consentement | Partiel | Préférence de contact et consentement valide exigés ; ni lieu ni motif dans le courriel ; aucun rappel pour un rendez-vous masqué au portail (N-08) ; le consentement « valide » doit citer une pièce existante (N-09) et n'est plus importé d'un tiers par la fusion (N-05). Restent : pas de consentement propre aux rappels ni d'indicateur de « contact sécuritaire ». |
| S-16 | Schéma des dossiers trop permissif | Partiel | `lieu` borné sur les rendez-vous et les créneaux, consentement lié à sa pièce. Le contenu de chaque téléphone n'est pas validé par les règles (seulement leur nombre) : mesuré, cela dépasse le budget de 1000 expressions par requête. |
| S-17 | Nom d'auteur libre | Corrigé (2ᵉ passe) | Le nom doit être celui du profil, y compris pour les révisions du plan (oubli relevé par le contre-audit). |
| S-18 | Identifiants non encodés (REST, R2) | Corrigé | |
| S-19 | Objet R2 écrit avant la validation | Corrigé | |
| S-20 | Ressources statiques sans en-têtes | Corrigé | Fichier `_headers` ; à confirmer sur la production après déploiement. |
| S-21 | CSP : joker et `unsafe-inline` | Partiel | Hôtes Firebase exacts. `style-src 'unsafe-inline'` conservé (composants d'interface), justifié dans le code. |
| S-22 | Actions GitHub épinglées par étiquette | Corrigé | |
| S-23 | Avis `@grpc/grpc-js` | Partiel | Avis accepté et suivi en CI ; à retirer dès qu'une mise à jour de `firebase` le corrige. |
| S-24 | Statistiques : petits effectifs | Partiel | Délais par urgence masqués sous le seuil ; les compteurs stockés restent en clair pour le personnel autorisé. |
| S-25 | Oracle d'existence | Corrigé | |
| S-26 | Énumération à la connexion | Corrigé | Message d'échec identique. |
| S-27 | Quota de pré-demandes épuisable | Partiel | Courriel vérifié exigé pour toute pré-demande ; notifications plafonnées à 10 par pré-demande. Une adresse jetable vérifiée consomme toujours le quota. |
| S-28 | `docs/SECURITE.md` absent | Corrigé | |
| S-29 | Accès du bénéficiaire à ses données | Corrigé | « Télécharger mes données » dans le profil du portail, journalisé. |
| S-30 | Clé API Firebase non restreinte | Organisme | À restreindre dans la console Google Cloud (référents HTTP, API autorisées). |
| S-31 | Adresse personnelle dans le premier commit | Partiel | Historique réécrit le 3 décembre 2026 à la demande du propriétaire : `main` et les branches Dependabot ne portent plus que l'adresse `noreply` (les identifiants de commit ont changé, le contenu non). L'ancien commit reste consultable par son identifiant chez GitHub tant que le support n'a pas purgé les objets orphelins ; les copies déjà clonées ne sont pas concernées. |
| S-32 | Production sur `workers.dev` | Organisme | Domaine personnalisé à acquérir. |
| S-33 | Paramètres de console à confirmer | Partiel | Vérifié par l'API d'administration le 3 décembre 2026 : inscription côté client désactivée, TOTP activé, politique de mot de passe appliquée, protection contre l'énumération, 4 domaines autorisés, courriels en français. Reste S-30. |
| S-34 | Liens dans les réponses d'Ari | Corrigé | |
| S-35 | Historique « assistant » contrôlé par le client | Corrigé | |
| S-36 | `ENVIRONMENT=dev` en production | Corrigé | Réponse 503 hors hôte local. |

### Contre-audit de sécurité (N-01 à N-16)

Correctifs appliqués le 3 décembre 2026, couverts par des tests (API, règles sur émulateur, web) et rejoués dans le
navigateur sur émulateurs. Une relecture indépendante ([`RELECTURE-CONTRE-AUDIT.md`](RELECTURE-CONTRE-AUDIT.md)) a
jugé insuffisants ou contournables les correctifs de N-01 à N-05 : les lignes marquées « 3ᵉ passe » décrivent l'état
après les correctifs de cette relecture (voir la section suivante).

| N° | Constat | État | Précision |
| :-- | :-- | :-- | :-- |
| N-01 | Rattachement sans révocation ni réinitialisation | Corrigé (3ᵉ passe) | Un compte du portail existant n'est plus jamais réutilisé : il est supprimé et un compte neuf est créé à l'adresse de la fiche. La fusion ne lie plus de compte ; les règles refusent de valider un pré-dossier tant qu'un compte y est lié. |
| N-02 | « Identité vérifiée en personne » atteste la personne, pas le compte | Partiel (4ᵉ passe) | Plus aucun compte créé en ligne n'est lié à un dossier validé ou fusionné. Le seul chemin est « Créer l'accès au portail » : compte neuf, lien de définition du mot de passe envoyé à l'adresse de la fiche. La troisième relecture a montré que, pour un dossier venu du portail, cette adresse est celle que l'auteur de la pré-demande a saisie (T-01) : l'accès n'y est désormais ouvert qu'après une confirmation de l'adresse avec la personne, enregistrée et journalisée par un membre du personnel. La garantie repose sur cette déclaration ; aucun code n'est remis en personne. |
| N-03 | Réservation en ligne sur un pré-dossier ; le rendez-vous suit la fusion | Corrigé autrement (4ᵉ passe) | Le cahier des charges prévoit un premier créneau dès la pré-demande : la réservation reste permise sur un pré-dossier, avec courriel vérifié et dans la limite de 5 réservations par compte, et sur un dossier actif. À la fusion et au retrait de l'accès d'un pré-dossier, l'API annule les réservations en ligne et libère les créneaux. Au refus, l'annulation est faite par l'application ; si elle manque, une tâche quotidienne la rattrape (T-06). |
| N-04 | Messages et pièces d'un tiers injectés par la fusion | Corrigé (3ᵉ passe) | La fusion ne reprend jamais les messages ; les pièces reprises sont toujours masquées au portail et portent la mention « provenance non vérifiée ». Réserve : voir R-04 pour la validation directe d'un pré-dossier. |
| N-05 | Consentement d'un tiers repris par la fusion | Corrigé (3ᵉ passe) | La fusion ne reprend jamais le consentement. Réserve : voir R-04 pour la validation directe d'un pré-dossier. |
| N-06 | `clotures` ni effacée ni exportée | Corrigé | Un test compare la liste de l'API aux blocs des règles. |
| N-07 | Épuisement des quotas Firestore | Partiel (5ᵉ passe) | Voir S-04. Un compte auto-inscrit n'écrit plus rien directement sans borne : ni message, ni entrée de journal, ni notification (règles) ; son journal passe par l'API, plafonné à 20 entrées par jour ; il ne marque « lu » qu'une fois chaque notification reçue. Ses autres écritures passent par des routes plafonnées (pré-demande, 5 réservations, 10 pièces). Restent : les lectures ne sont pas plafonnées, pour aucun compte ; pas d'App Check. |
| N-08 | Rappels pour des rendez-vous masqués | Corrigé | |
| N-09 | Consentement « valide » sans pièce | Corrigé | Les règles exigent une pièce existante, non retirée, aux mêmes partages et à la même échéance ; une pièce citée ne peut être révoquée sans réécrire le résumé. Un résumé déjà stocké sans pièce n'est pas revalidé tant qu'il n'est pas réécrit. |
| N-10 | Révocation ignorée si le champ est mal typé | Corrigé | |
| N-11 | Téléversements sans plafond | Corrigé (4ᵉ passe) | Refus sur dossier clos, refusé ou archivé ; plafonds par dossier et par jour, plus stricts sur un pré-dossier. Sur un pré-dossier, le plafond de 10 pièces est tenu par un compteur écrit avec précondition : des envois simultanés ne le dépassent plus (T-04). Le plafond quotidien des autres dossiers reste non transactionnel. |
| N-12 | Créneaux libres lisibles par tout compte auto-inscrit | Partiel | Lecture réservée au titulaire d'un dossier actif ou d'un pré-dossier (conséquence du choix fait pour N-03). |
| N-13 | `autoInscription` activable par un administrateur délégué | Corrigé | Réservé au super administrateur (API et interface). |
| N-14 | Acceptation du fournisseur externe d'Ari | Corrigé | Enregistrée avec le fournisseur, la date et l'auteur ; caduque si le fournisseur change ; journal détaillé. |
| N-15 | Adresse du compte du portail choisie librement | Corrigé | L'adresse est celle de la fiche ; dossiers non ouverts refusés ; référent notifié. |
| N-16 | Points divers | Partiel | Faits : `modifiePar` n'est plus public, identifiant des clôtures imposé, `dossierId` du journal d'Ari vérifié, purge des comptes auto-inscrits sans dossier. Restent : fusion non atomique, archivage de la clôture non imposé à la réouverture. |

### Relecture du contre-audit (R-01 à R-08)

Correctifs appliqués le 3 décembre 2026 (3ᵉ passe). Principe : un compte du portail créé en ligne n'est jamais
réutilisé ni lié par une fusion ou une validation ; l'accès s'ouvre toujours par un compte neuf créé à l'adresse de
la fiche. Ces correctifs ont été relus par un tiers ([`RELECTURE-3E-PASSE.md`](RELECTURE-3E-PASSE.md)) : exacts à
la lettre, insuffisants sur plusieurs points, repris dans la section suivante. Les états ci-dessous tiennent compte
de cette relecture et de ses correctifs (4ᵉ passe).

| N° | Scénario | État | Précision |
| :-- | :-- | :-- | :-- |
| R-01 | Validation directe d'un pré-dossier : compte lié sans reprise en main | Corrigé (4ᵉ passe) | Les règles refusent `pre_dossier` → `actif` ou `en_attente` tant qu'un compte est lié. L'écran de validation retire d'abord l'accès (compte supprimé, réservations en ligne annulées, contenus saisis en ligne neutralisés), puis valide. La validation n'ouvre plus le portail : l'adresse de la fiche a été saisie par l'auteur de la pré-demande, elle doit d'abord être confirmée avec la personne (T-01). |
| R-02 | La règle comparait un champ figé du profil, pas l'adresse du compte | Corrigé (4ᵉ passe) | Un jeton de bénéficiaire dont l'adresse diffère de celle du profil est refusé par les règles et par l'API ; un bénéficiaire lié à un dossier doit en plus présenter une adresse vérifiée ; son profil n'est plus lisible avec une adresse discordante. À la première requête refusée, l'API désactive le compte, journalise et prévient le référent ; une tâche quotidienne fait le même contrôle. L'application déconnecte la session et affiche un message. Limite : un jeton émis avant le changement d'adresse reste accepté jusqu'à son expiration (une heure au plus). |
| R-03 | La reprise en main ne neutralisait pas les liens d'action, le second facteur ni les autres fournisseurs | Partiel | Le compte n'est plus repris : il est supprimé avec son profil, puis recréé (nouvel identifiant). Si la suppression échoue, rien n'est lié (réponse 503). Un compte d'authentification orphelin, sans profil, peut subsister après un échec partiel : il ne donne accès à rien. Réserve : sur l'émulateur, les codes d'action émis pour l'ancien compte (mot de passe oublié, vérification, changement d'adresse) s'appliquent au compte neuf créé à la même adresse. Le comportement du service réel n'est pas établi (T-02). |
| R-04 | Compte rattaché : les contenus de l'auteur de la pré-demande entrent comme ceux de la personne | Partiel (4ᵉ passe) | Fusion : consentement et messages jamais repris, pièces masquées avec mention de provenance, réservations annulées. Validation directe d'un pré-dossier : au retrait de l'accès, le consentement saisi en ligne repasse à « absent » sans partage (la pièce signée reste comme trace), les pièces déposées avec l'ancien compte sont masquées au portail et marquées « provenance non vérifiée », les réservations en ligne sont annulées. Un compte auto-inscrit n'écrit plus de message (5ᵉ passe). Restent dans le dossier validé, sous l'apparence de la personne : identité, coordonnées, foyer et auto-évaluation saisis en ligne, à relire avec elle (T-03). |
| R-05 | Fusion : fichier d'une pièce de la cible écrasé avant le contrôle d'existence | Corrigé | Contrôle d'existence avant la copie ; fusion refusée au-delà de 40 pièces. |
| R-06 | Fiches de pièces sans plafond sur un pré-dossier | Corrigé (4ᵉ passe) | Le titulaire d'un pré-dossier ne crée plus de fiche dans Firestore : l'API la crée au dépôt du fichier, plafond de 10 pièces tenu par un compteur écrit avec précondition (T-04). Le titulaire d'un dossier actif ou en attente crée toujours des fiches sans plafond (T-08). |
| R-07 | « Accès au portail » bloqué par un compte non vérifié créé par un tiers | Partiel | Un compte créé en ligne à l'adresse de la fiche, vérifié ou non, est supprimé et remplacé. Reste un refus tant que ce compte porte un pré-dossier en attente : il faut d'abord refuser ou fusionner ce pré-dossier, que le message de refus nomme par son numéro (5ᵉ passe). Déposer une pré-demande exige une adresse confirmée : ce blocage suppose donc que son auteur lit la boîte de la fiche. |
| R-08 | Points divers | Partiel | Faits : un pré-dossier ne peut plus être clos (seulement validé ou refusé), la route de retrait de l'accès existe, la purge des comptes auto-inscrits supprime le profil avant le compte, la fusion ne lie plus de compte (plus de courriel envoyé avant un échec), les requêtes du retrait et de la fusion sont lues jusqu'au bout (T-05). Un compte auto-inscrit n'écrit plus de message (5ᵉ passe). Reste : fusion non atomique. |

### Troisième relecture (T-01 à T-08)

Correctifs appliqués le 4 décembre 2026 (4ᵉ passe), couverts par des tests (API, web, règles sur émulateur) et
rejoués sur émulateurs. Ils n'ont pas été relus par un tiers et ne le seront pas (voir « Clôture des audits »). La
troisième relecture recommandait de ne pas activer `autoInscription` ; le propriétaire a décidé de l'activer pour la
phase d'essai.

| N° | Scénario | État | Précision |
| :-- | :-- | :-- | :-- |
| T-01 | L'auteur de la pré-demande retrouve un compte par l'adresse qu'il a saisie | Partiel | Pour un dossier venu du portail (`canal: 'portail'`, champ que seule l'API écrit), « Créer l'accès au portail » répond 409 tant qu'un membre du personnel n'a pas confirmé l'adresse actuelle de la fiche avec la personne (`POST /api/portail/acces/adresse` : moyen de confirmation, entrée au journal, référent prévenu). La confirmation vaut pour une adresse : si le courriel de la fiche change, il est de nouveau à confirmer. L'écran sépare la confirmation et la création en deux gestes, case non cochée par défaut ; la validation d'un pré-dossier n'ouvre plus jamais le portail. La garantie repose sur la déclaration du membre du personnel : aucun code ni lien n'est remis en personne. |
| T-02 | Un code de changement d'adresse émis pour l'ancien compte s'applique au compte neuf | Partiel | Parades appliquées : adresse vérifiée exigée pour un bénéficiaire lié à un dossier (règles et API), ce qui ferme la dernière étape du scénario quel que soit le réglage du projet ; profil illisible avec une adresse discordante ; compte désactivé, journal et notification au référent à la première requête refusée ; contrôle quotidien des comptes bénéficiaires. Vérifié en lecture seule en production : création de comptes par les clients désactivée, protection contre l'énumération d'adresses activée. Non fait : les étapes du scénario n'ont pas été rejouées sur le service réel ; si les codes y survivent à la suppression et à la recréation du compte, un tiers peut encore priver la personne de son compte (il est alors désactivé, l'équipe est prévenue). La mise en quarantaine du compte neuf n'est pas en place. 5ᵉ passe : quand l'application constate l'anomalie, elle appelle l'API juste avant de fermer la session ; le compte est désactivé et le référent prévenu aussitôt, sans attendre le contrôle quotidien. Vérifié sur émulateurs à la reconnexion ; si la personne recharge l'application avec la session ouverte, le service d'authentification a déjà révoqué la session et la détection attend la reconnexion ou le contrôle quotidien. |
| T-03 | Validation directe : le consentement du tiers reste valide et oriente les rappels | Partiel | Au retrait de l'accès d'un pré-dossier (passage obligé avant la validation d'un pré-dossier lié à un compte) et à la purge du compte d'un pré-dossier refusé : consentement remis à « absent » sans partage, pièces masquées et marquées « provenance non vérifiée ». Aucun rappel par courriel ne part vers un dossier du portail dont l'adresse n'est pas confirmée. Un compte auto-inscrit n'écrit plus de message (5ᵉ passe). Restent sous l'apparence de la personne : identité, coordonnées, foyer, auto-évaluation. |
| T-04 | Le plafond des pièces d'un pré-dossier cède à des envois simultanés | Corrigé | Compteur par pré-dossier (`interne/piecesPortail`, écrit par l'API seulement), lu puis écrit avec précondition dans le même commit que la fiche, avant l'écriture du fichier : un envoi concurrent échoue en 409 sans rien écrire. Le retrait lit toutes les pièces du compte, par pages. |
| T-05 | Requêtes bornées sans tri : une réservation en ligne peut rester active | Corrigé | Retrait, « Accès au portail » et fusion lisent les rendez-vous jusqu'au bout, par pages ; au-delà de 3 000 documents l'opération échoue au lieu de tronquer. Le contrôle « un rendez-vous futur par catégorie » ne lit que les rendez-vous à venir et refuse si la page est pleine. Au plus 5 réservations, annulées comprises, pour le compte d'un pré-dossier. |
| T-06 | Refus d'un pré-dossier : l'annulation des réservations repose sur le client | Partiel | Le refus reste une écriture de l'application (il fonctionne hors ligne). Une tâche quotidienne annule les rendez-vous actifs et à venir des dossiers refusés depuis moins de 3 jours et libère les créneaux : un créneau peut donc rester bloqué jusqu'à 24 heures si l'application n'a pas fait l'annulation. Le compte d'un pré-dossier refusé depuis plus de 30 jours est purgé. |
| T-07 | Blocages par des comptes auto-inscrits | Partiel (5ᵉ passe) | Corrigé : un compte créé en ligne à l'adresse d'un futur membre du personnel est supprimé et remplacé à la création de son compte (sauf s'il porte un dossier ouvert ou un pré-dossier en attente : le refus nomme alors le numéro à traiter). Reste, par conception : un compte porteur d'un pré-dossier en attente bloque « Accès au portail » à la même adresse jusqu'au traitement de ce pré-dossier, nommé dans le message (voir R-07). |
| T-08 | Messages et fiches sans plafond pour un compte lié | Ouvert | Aucun plafond sur les messages ni sur les fiches de pièces créées par le titulaire d'un dossier actif ou en attente. |
| Budget | Création d'un dossier complet refusée par dépassement sans second facteur ; 0,6 % de marge avec | Corrigé | Règles de la création allégées sans rien assouplir (formes équivalentes, chaque refus vérifié par un test). Marge mesurée sur émulateur, création la plus coûteuse (administrateur `dossiers: 1` + `assignations: 2`, équipe de 3, fiche complète) : 30 unités sur 164 avec second facteur, 26 sans. Un test de budget (`firebase/tests/budget.test.ts`) crée cette fiche pour cinq profils dans les deux configurations. Non mesuré en production. |

Constats de recette et réserves (voir [`RECETTE.md`](RECETTE.md)) :

- **Codes d'action antérieurs au remplacement d'un compte (R-03, T-02).** Sur l'émulateur d'authentification, un
  code émis pour l'ancien compte (mot de passe oublié, vérification, changement d'adresse) s'applique au compte neuf
  créé à la même adresse : l'émulateur rattache le code à l'adresse, pas à l'identifiant du compte. Le code de
  changement d'adresse arrive dans la boîte de celui qui l'a demandé, pas dans celle de la personne. Le comportement
  du service réel n'a pas été vérifié : à rejouer sur un projet Firebase d'essai avant d'activer `autoInscription`.
- **Budget des règles.** Deux écritures interdites (mise à jour d'un pré-dossier par son titulaire ; validation d'un
  pré-dossier lié à un compte) sont refusées à la fois par une condition explicite et par le dépassement du plafond
  de 1 000 expressions. Les écritures légitimes mesurées gardent au moins 15 % de marge ; toute nouvelle condition
  dans les règles du dossier doit être mesurée avec le test de budget.
- **Index.** L'émulateur n'impose pas les index composites. Les formes de requête ajoutées par la 4ᵉ passe ont été
  essayées en lecture seule sur la base de production : l'une d'elles (dossiers refusés récents) exigeait un index
  absent et a été réécrite pour utiliser l'index existant.

Le scénario T-02 n'a pas été rejoué contre le service d'authentification réel et ne le sera pas avant le lancement
public : ses parades bornent la conséquence à la désactivation du compte, avec alerte à l'équipe.

### Passe auto-inscription (5ᵉ passe, 4 décembre 2026)

Dernière passe, bornée, décidée avec la clôture des audits : le module `autoInscription` est activé pour la phase
d'essai. Périmètre fixé avant d'écrire le code ; aucune relecture ouverte ne suit.

| Point | Constat d'origine | Ce qui change |
| :-- | :-- | :-- |
| Adresse occupée par un compte créé en ligne | T-07, R-07 | Création d'un compte du personnel : le compte bénéficiaire sans dossier ouvert qui occupe l'adresse est supprimé (profil, compte, entrée d'audit) puis remplacé. Les refus restants (compte du personnel, dossier ouvert, pré-dossier en attente) nomment le numéro à traiter, y compris pour « Accès au portail ». |
| Écritures directes d'un compte auto-inscrit | N-07, T-03, R-04, R-08 | Les règles refusent à un profil `origine: 'auto_inscription'` la création d'un message, d'une entrée de journal et d'une notification, et bornent `lu` à une écriture par notification reçue. `POST /api/portail/journal` écrit le journal à sa place (20 entrées par jour et par compte). Le portail n'offre plus la saisie d'un message à ce compte : il affiche les coordonnées de l'organisme. |
| Demandes d'accès, de rectification, de retrait | Conséquence du point précédent | Ces demandes partaient par un message : pour un compte auto-inscrit, le profil renvoie aux coordonnées de l'organisme. Elles redeviennent des boutons avec le compte ouvert par le personnel après la validation. |
| Détection d'une adresse changée | T-02 | L'application appelle `GET /api/moi` juste avant de fermer la session : désactivation et alerte immédiates à la reconnexion (voir T-02 pour le rechargement). |
| « Accès refusé » sur « Ma demande » | Recette de la 4ᵉ passe | La garde de route refusait la page dès que le profil portait un dossier. La page reste accessible et renvoie à l'accueil du portail, qui affiche l'état de la demande. |

La protection des écritures repose sur le champ `origine`, que l'API pose à l'inscription et qu'aucun client ne peut
écrire, modifier ni retirer (testé). Un compte ouvert par le personnel ne le porte pas et garde ses droits.

### Limites connues

Consignées une fois ; aucune n'est reprise sans le fait nouveau indiqué.

| Limite | Portée | Ce qui la rouvre |
| :-- | :-- | :-- |
| T-01, N-02 : l'adresse d'un dossier venu du portail est confirmée par une déclaration du personnel, sans code remis en personne | Exige une confirmation faite à tort par un membre du personnel | Lancement public avec auto-inscription ; incident |
| T-02, R-03 : scénario non rejoué sur le service d'authentification réel | Au pire, une personne est privée de son compte ; l'équipe est prévenue | Lancement public avec auto-inscription |
| T-03, R-04 : identité, coordonnées, foyer et auto-évaluation saisis en ligne restent dans le dossier validé | À relire avec la personne ; l'écran de validation le rappelle | Incident |
| T-06 : créneau bloqué jusqu'à 24 heures après un refus fait hors ligne | Exige un échec de l'annulation par l'application | Plainte de l'organisme |
| T-07, R-07 : pré-dossier en attente qui bloque « Accès au portail » à la même adresse | L'auteur lit la boîte de la fiche ; le personnel traite le pré-dossier nommé | — |
| T-08 : messages et fiches sans plafond pour le titulaire d'un dossier ouvert | Compte ouvert par le personnel pour une personne connue | Abus constaté |
| N-07, S-04 : lectures sans plafond, pas d'App Check, quotas du palier gratuit | Disponibilité seulement : l'application peut être indisponible jusqu'au lendemain | Lancement public ; passage à un palier payant |
| S-27 : une adresse jetable confirmée consomme le quota de pré-demandes | Plafonds quotidiens par compte, par adresse IP et globaux | Abus constaté |
| N-16, R-08 : fusion non atomique ; archivage de la clôture non imposé à la réouverture | Reprise manuelle après un échec en cours de fusion | Incident |
| S-05 : journal écrit par le client pour le personnel et les comptes ouverts par lui | Un membre du personnel peut omettre une entrée dans son périmètre | Exigence de l'organisme |

Réserves du contre-audit laissées en l'état : S-02 (l'accueil change le référent de tout dossier ouvert : conforme à
la matrice des rôles), S-06 (notification de type « tâche » sans lien vérifiable avec une tâche), S-26 (temps de
réponse de l'inscription différent selon que l'adresse a déjà un compte), S-14 (session persistée après fermeture de
l'onglet).

## Qualité

| N° | Constat | État | Précision |
| :-- | :-- | :-- | :-- |
| Q-01 | Recalcul des statistiques et quota | Corrigé | Un recalcul manuel par heure, agrégations, lectures bornées à 13 mois. Consommation réelle non mesurée avec un volume de production. |
| Q-02 | Rappels réservés aux comptes du portail | Corrigé | |
| Q-03 | Rappels jamais réarmés | Corrigé | |
| Q-04 | Réouverture : bilan détruit | Corrigé | Sous-collection `clotures`. |
| Q-05 à Q-07 | Fusion : pièces, consentement, foyer, messages | Corrigé | |
| Q-08 | Équipe réécrite en entier | Corrigé | Ajouts et retraits élémentaires. |
| Q-09 | Aucune sauvegarde | Corrigé | `npm run sauvegarde` / `restaurer` (archive chiffrée). L'exécution régulière revient à l'organisme. |
| Q-10, Q-11 | Bordures des champs, groupes sans nom | Corrigé | |
| Q-12 | Limite CPU du Worker gratuit | Partiel | Tâches découpées en quatre déclencheurs à curseurs. Non mesuré en production. |
| Q-13, Q-14 | Requêtes planifiées plafonnées | Corrigé | |
| Q-15, Q-16 | Rappels : reprise, rendez-vous collectifs | Corrigé | |
| Q-17 à Q-19 | Délai moyen, petits effectifs, libellé des exports | Corrigé | |
| Q-20 | Dossier clos modifiable | Corrigé | |
| Q-21 | Créneau bloqué après annulation | Corrigé | Le créneau est libéré dans le même lot s'il est encore réservé pour ce rendez-vous. |
| Q-22 | Erreurs des tâches planifiées invisibles | Corrigé | Suivi et alerte aux super administrateurs. |
| Q-23 | Déploiement non reproductible | Partiel | Procédure documentée ; pas de déploiement automatisé. |
| Q-24 | Croissance sans purge | Partiel | Purge des limites, des notifications lues et des courriels. Le journal d'audit n'est pas purgé (voulu) ; son volume reste à surveiller. |
| Q-25 | Valeurs par défaut divergentes | Corrigé | |
| Q-26 | Fenêtre de 24 h des notes | Corrigé | Limite : hors ligne, la fenêtre court jusqu'à la synchronisation. |
| Q-27 | Pièces partagées invisibles | Corrigé | |
| Q-28 | Doublons : faux négatifs | Partiel | Date de naissance absente prise en compte. Le jeton de date de naissance côté API reste à faire. |
| Q-29 | Fusion : refus et cibles | Corrigé | |
| Q-30 | Niveaux d'urgence visibles | Partiel | Masquage d'interface seulement ; à arbitrer par l'organisme. |
| Q-31 | Test intermittent | Corrigé | |
| Q-32 à Q-34 | Erreurs de lecture, lien d'appel, audit de consultation | Corrigé | |
| Q-35 | Cache hors ligne non chiffré, documentation | Corrigé | Documentation alignée ; voir S-14 pour la limite. |
| Q-36 | Effacement plafonné | Corrigé | |
| Q-37 à Q-40 | Focus, contrastes, titres, tableaux | Corrigé | Non vérifié au lecteur d'écran. |
| Q-41 | Cibles tactiles, contenu masqué | Partiel | Agenda corrigé ; les autres écrans n'ont pas été revus un par un. |
| Q-42 | Préavis de verrouillage | Corrigé | |
| Q-43 | CI : dépendances, couverture, bout en bout | Partiel | Audit de dépendances ajouté, `--passWithNoTests` retiré. Ni couverture ni tests de bout en bout automatisés. |

## Constats mineurs (F-01 à F-23)

Non traités un par un. Ceux qui recoupent un constat Q ou S corrigé le sont de fait (par exemple F-02 avec S-04,
F-10 avec S-13). Sont notamment ouverts : F-04 (échéances d'étapes sans alerte), F-06 (plan en lecture seule),
F-09 (formats .doc et .xls), F-11 (abonnement d'agenda), F-14 à F-17 (pagination, duplication, règle d'import, code mort),
F-20 et F-21.

## Ce qui reste avant des données réelles

1. Décider, au lancement public, du sort du module `autoInscription` (maintien ou mise en veilleuse) au vu des
   limites connues de ce parcours : garantie de T-01 fondée sur une déclaration du personnel, T-02 non rejoué sur le
   service réel, contenus saisis en ligne à relire avec la personne (T-03), quotas du palier gratuit (N-07).
2. Journalisation d'audit côté serveur pour les actions sensibles (S-05).
3. Décisions de l'organisme : S-30, S-32, purge de l'ancien commit par le support de GitHub (S-31), durées de conservation (S-13), choix du fournisseur d'Ari (S-11), Q-30.
4. Mesures en production : CPU des tâches planifiées (Q-12), quotas Firestore (Q-01), envoi réel des courriels.
5. Essais au lecteur d'écran et tests de bout en bout automatisés (Q-43).
