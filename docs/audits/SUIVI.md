# Diane — Suivi des constats d'audit

> État au 3 décembre 2026, après la vague de correctifs, les correctifs du contre-audit de sécurité et ceux de la
> relecture indépendante de ce contre-audit.
> Sources : [`AUDIT-SECURITE.md`](AUDIT-SECURITE.md) (S-01 à S-36), [`AUDIT-QUALITE.md`](AUDIT-QUALITE.md) (Q-01 à Q-43, F-01 à F-23),
> [`CONTRE-AUDIT-SECURITE.md`](CONTRE-AUDIT-SECURITE.md) (relecture des correctifs, N-01 à N-16),
> [`RELECTURE-CONTRE-AUDIT.md`](RELECTURE-CONTRE-AUDIT.md) (relecture des correctifs du contre-audit, R-01 à R-08),
> [`RECETTE.md`](RECETTE.md) (essais dans le navigateur).

## Comment lire ce tableau

- **Corrigé** : le correctif est dans le code et couvert par des tests automatisés (unitaires ou règles Firestore sur émulateur).
  Le contre-audit de sécurité a relu la première vague de correctifs ; une relecture indépendante a relu ceux du
  contre-audit. Les correctifs entraînés par cette relecture (marqués « 3ᵉ passe ») n'ont pas été relus par un tiers
  à leur tour. L'audit de qualité n'a pas été rejoué.
- **Partiel** : le risque est réduit, une partie reste ouverte (précisée).
- **Ouvert** : rien n'a changé dans le code.
- **Organisme** : relève d'une décision ou d'une action du propriétaire de l'instance (console, contrat, politique).

Décompte : sécurité 36 constats — 20 corrigés, 14 partiels, 2 à la charge de l'organisme ; contre-audit 16 constats —
12 corrigés, 4 partiels ; relecture 8 scénarios — 5 corrigés, 3 partiels ;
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
| N-02 | « Identité vérifiée en personne » atteste la personne, pas le compte | Corrigé (3ᵉ passe) | Plus aucun compte créé en ligne n'est lié à un dossier validé ou fusionné. Le seul chemin est « Créer l'accès au portail » : compte neuf, lien de définition du mot de passe envoyé à l'adresse de la fiche. La preuve reste le contrôle de cette boîte de courriel, pas un code remis en personne. |
| N-03 | Réservation en ligne sur un pré-dossier ; le rendez-vous suit la fusion | Corrigé autrement (3ᵉ passe) | Le cahier des charges prévoit un premier créneau dès la pré-demande : la réservation reste permise sur un pré-dossier, avec courriel vérifié, et sur un dossier actif seulement. À la fusion, au refus et au retrait de l'accès d'un pré-dossier, les réservations en ligne sont toujours annulées et les créneaux libérés. |
| N-04 | Messages et pièces d'un tiers injectés par la fusion | Corrigé (3ᵉ passe) | La fusion ne reprend jamais les messages ; les pièces reprises sont toujours masquées au portail et portent la mention « provenance non vérifiée ». Réserve : voir R-04 pour la validation directe d'un pré-dossier. |
| N-05 | Consentement d'un tiers repris par la fusion | Corrigé (3ᵉ passe) | La fusion ne reprend jamais le consentement. Réserve : voir R-04 pour la validation directe d'un pré-dossier. |
| N-06 | `clotures` ni effacée ni exportée | Corrigé | Un test compare la liste de l'API aux blocs des règles. |
| N-07 | Épuisement des quotas Firestore | Partiel | Voir S-04. Les fiches de pièces d'un pré-dossier sont plafonnées (R-06). Un compte auto-inscrit qui a un pré-dossier peut encore écrire des messages et des entrées d'audit sans plafond ; les lectures ne sont pas plafonnées. |
| N-08 | Rappels pour des rendez-vous masqués | Corrigé | |
| N-09 | Consentement « valide » sans pièce | Corrigé | Les règles exigent une pièce existante, non retirée, aux mêmes partages et à la même échéance ; une pièce citée ne peut être révoquée sans réécrire le résumé. Un résumé déjà stocké sans pièce n'est pas revalidé tant qu'il n'est pas réécrit. |
| N-10 | Révocation ignorée si le champ est mal typé | Corrigé | |
| N-11 | Téléversements sans plafond | Corrigé | Refus sur dossier clos, refusé ou archivé ; plafonds par dossier et par jour, plus stricts sur un pré-dossier. Le plafond n'est pas transactionnel (dépassement possible d'un fichier). |
| N-12 | Créneaux libres lisibles par tout compte auto-inscrit | Partiel | Lecture réservée au titulaire d'un dossier actif ou d'un pré-dossier (conséquence du choix fait pour N-03). |
| N-13 | `autoInscription` activable par un administrateur délégué | Corrigé | Réservé au super administrateur (API et interface). |
| N-14 | Acceptation du fournisseur externe d'Ari | Corrigé | Enregistrée avec le fournisseur, la date et l'auteur ; caduque si le fournisseur change ; journal détaillé. |
| N-15 | Adresse du compte du portail choisie librement | Corrigé | L'adresse est celle de la fiche ; dossiers non ouverts refusés ; référent notifié. |
| N-16 | Points divers | Partiel | Faits : `modifiePar` n'est plus public, identifiant des clôtures imposé, `dossierId` du journal d'Ari vérifié, purge des comptes auto-inscrits sans dossier. Restent : fusion non atomique, archivage de la clôture non imposé à la réouverture. |

### Relecture du contre-audit (R-01 à R-08)

Correctifs appliqués le 3 décembre 2026 (3ᵉ passe). Principe : un compte du portail créé en ligne n'est jamais
réutilisé ni lié par une fusion ou une validation ; l'accès s'ouvre toujours par un compte neuf créé à l'adresse de
la fiche. Ces correctifs sont couverts par des tests ; ils n'ont pas été relus par un tiers.

| N° | Scénario | État | Précision |
| :-- | :-- | :-- | :-- |
| R-01 | Validation directe d'un pré-dossier : compte lié sans reprise en main | Corrigé | Les règles refusent `pre_dossier` → `actif` ou `en_attente` tant qu'un compte est lié. L'écran de validation retire d'abord l'accès (compte supprimé, réservations en ligne annulées), valide, puis propose un compte neuf à l'adresse de la fiche. |
| R-02 | La règle comparait un champ figé du profil, pas l'adresse du compte | Corrigé | Un jeton de bénéficiaire dont l'adresse diffère de celle du profil est refusé par les règles et par l'API ; l'application déconnecte la session et affiche un message. Limite : un jeton émis avant le changement d'adresse reste accepté jusqu'à son expiration (une heure au plus). |
| R-03 | La reprise en main ne neutralisait pas les liens d'action, le second facteur ni les autres fournisseurs | Corrigé autrement | Le compte n'est plus repris : il est supprimé avec son profil, puis recréé (nouvel identifiant). Si la suppression échoue, rien n'est lié (réponse 503). Un compte d'authentification orphelin, sans profil, peut subsister après un échec partiel : il ne donne accès à rien. Réserve à lever : sur l'émulateur, un lien « mot de passe oublié » émis pour l'ancien compte reste utilisable sur le compte neuf créé à la même adresse (voir sous le tableau). |
| R-04 | Compte rattaché : les contenus de l'auteur de la pré-demande entrent comme ceux de la personne | Partiel | Fusion : consentement et messages jamais repris, pièces masquées avec mention de provenance, réservations annulées. Validation directe d'un pré-dossier : les pièces déposées avec l'ancien compte sont masquées au portail au retrait de l'accès ; les messages et le consentement saisis en ligne restent dans le dossier, et l'écran demande à l'intervenant de les relire et de confirmer le consentement avec la personne. |
| R-05 | Fusion : fichier d'une pièce de la cible écrasé avant le contrôle d'existence | Corrigé | Contrôle d'existence avant la copie ; fusion refusée au-delà de 40 pièces. |
| R-06 | Fiches de pièces sans plafond sur un pré-dossier | Corrigé | Le titulaire d'un pré-dossier ne crée plus de fiche dans Firestore : l'API la crée au dépôt du fichier, plafond de 10 pièces. Le plafond n'est pas transactionnel. |
| R-07 | « Accès au portail » bloqué par un compte non vérifié créé par un tiers | Partiel | Un compte créé en ligne à l'adresse de la fiche, vérifié ou non, est supprimé et remplacé. Reste un refus tant que ce compte porte un pré-dossier en attente : il faut d'abord refuser ou fusionner ce pré-dossier. |
| R-08 | Points divers | Partiel | Faits : un pré-dossier ne peut plus être clos (seulement validé ou refusé), la route de retrait de l'accès existe, la purge des comptes auto-inscrits supprime le profil avant le compte, la fusion ne lie plus de compte (plus de courriel envoyé avant un échec). Restent : fusion non atomique, messages laissés par un compte retiré conservés dans le fil. |

Constats de la recette sur émulateurs (voir [`RECETTE.md`](RECETTE.md)) :

- **Lien « mot de passe oublié » antérieur au remplacement (R-03).** Sur l'émulateur d'authentification, un code de
  réinitialisation émis pour l'ancien compte fixe le mot de passe du compte neuf créé à la même adresse : l'émulateur
  rattache le code à l'adresse, pas à l'identifiant du compte. Le comportement du service réel n'a pas été vérifié.
  Portée : ce code n'est envoyé qu'à l'adresse du compte, il faut donc avoir lu cette boîte de courriel (dans l'heure
  qui précède, durée de vie du lien) ; quiconque lit cette boîte reçoit aussi le lien du compte neuf. À rejouer sur
  un projet Firebase d'essai avant d'activer `autoInscription`.
- **Budget des règles.** Deux écritures interdites (mise à jour d'un pré-dossier par son titulaire ; validation d'un
  pré-dossier lié à un compte) sont refusées parce que l'évaluation atteint le plafond de 1 000 expressions, pas par
  une condition explicite. Le refus tient, et les écritures légitimes rejouées passent (374 tests et recette), mais les
  règles du dossier sont proches de leur budget : toute nouvelle condition doit être mesurée.

La consigne de la relecture reste valable : garder `autoInscription` désactivé tant que ces correctifs n'ont pas été
relus par un tiers et que R-02 et R-03 n'ont pas été rejoués contre le service d'authentification réel.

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

1. Faire relire par un tiers les correctifs de la relecture (3ᵉ passe) : suppression et recréation du compte du
   portail, retrait de l'accès, fusion, concordance de l'adresse du jeton. Tant que ce n'est pas fait, garder le module
   `autoInscription` désactivé : les scénarios les plus graves en dépendent.
2. Journalisation d'audit côté serveur pour les actions sensibles (S-05).
3. Décisions de l'organisme : S-30, S-32, purge de l'ancien commit par le support de GitHub (S-31), durées de conservation (S-13), choix du fournisseur d'Ari (S-11), Q-30.
4. Mesures en production : CPU des tâches planifiées (Q-12), quotas Firestore (Q-01), envoi réel des courriels.
5. Essais au lecteur d'écran et tests de bout en bout automatisés (Q-43).
