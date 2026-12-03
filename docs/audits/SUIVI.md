# Diane — Suivi des constats d'audit

> État au 3 décembre 2026, après la vague de correctifs et après les correctifs du contre-audit de sécurité.
> Sources : [`AUDIT-SECURITE.md`](AUDIT-SECURITE.md) (S-01 à S-36), [`AUDIT-QUALITE.md`](AUDIT-QUALITE.md) (Q-01 à Q-43, F-01 à F-23),
> [`CONTRE-AUDIT-SECURITE.md`](CONTRE-AUDIT-SECURITE.md) (relecture des correctifs, N-01 à N-16), [`RECETTE.md`](RECETTE.md) (essais dans le
> navigateur).

## Comment lire ce tableau

- **Corrigé** : le correctif est dans le code et couvert par des tests automatisés (unitaires ou règles Firestore sur émulateur).
  Le contre-audit de sécurité a relu la première vague de correctifs ; les correctifs qu'il a lui-même entraînés
  (marqués « 2ᵉ passe ») n'ont pas été relus par un tiers à leur tour. L'audit de qualité n'a pas été rejoué.
- **Partiel** : le risque est réduit, une partie reste ouverte (précisée).
- **Ouvert** : rien n'a changé dans le code.
- **Organisme** : relève d'une décision ou d'une action du propriétaire de l'instance (console, contrat, politique).

Décompte : sécurité 36 constats — 20 corrigés, 14 partiels, 2 à la charge de l'organisme ; contre-audit 16 constats —
11 corrigés, 5 partiels ;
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
navigateur sur émulateurs. Ils n'ont pas été relus par un tiers.

| N° | Constat | État | Précision |
| :-- | :-- | :-- | :-- |
| N-01 | Rattachement sans révocation ni réinitialisation | Corrigé | Reprise en main du compte à chaque liaison (« Accès au portail » et fusion) ; si une étape échoue, rien n'est lié. |
| N-02 | « Identité vérifiée en personne » atteste la personne, pas le compte | Partiel | Fusion : rattachement seulement si le courriel vérifié du compte est celui de la fiche cible, sinon compte détaché. Validation d'un pré-dossier : les règles exigent que le courriel de la fiche soit celui du compte lié, et l'intervenant confirme l'adresse avec la personne ; il n'y a pas de preuve de contrôle du compte (code à usage unique). |
| N-03 | Réservation en ligne sur un pré-dossier ; le rendez-vous suit la fusion | Corrigé autrement | Le cahier des charges prévoit un premier créneau dès la pré-demande : la réservation reste permise sur un pré-dossier, avec courriel vérifié, et sur un dossier actif seulement. À la fusion sans rattachement et au refus, les rendez-vous sont annulés et les créneaux libérés. |
| N-04 | Messages et pièces d'un tiers injectés par la fusion | Corrigé | Sans rattachement : messages non déplacés, pièces masquées au portail ; messages écrits sans écrasement. |
| N-05 | Consentement d'un tiers repris par la fusion | Corrigé | Repris seulement si le compte est rattaché. |
| N-06 | `clotures` ni effacée ni exportée | Corrigé | Un test compare la liste de l'API aux blocs des règles. |
| N-07 | Épuisement des quotas Firestore | Partiel | Voir S-04. Un compte auto-inscrit qui a un pré-dossier peut encore écrire des entrées d'audit sans plafond. |
| N-08 | Rappels pour des rendez-vous masqués | Corrigé | |
| N-09 | Consentement « valide » sans pièce | Corrigé | Les règles exigent une pièce existante, non retirée, aux mêmes partages et à la même échéance ; une pièce citée ne peut être révoquée sans réécrire le résumé. Un résumé déjà stocké sans pièce n'est pas revalidé tant qu'il n'est pas réécrit. |
| N-10 | Révocation ignorée si le champ est mal typé | Corrigé | |
| N-11 | Téléversements sans plafond | Corrigé | Refus sur dossier clos, refusé ou archivé ; plafonds par dossier et par jour, plus stricts sur un pré-dossier. Le plafond n'est pas transactionnel (dépassement possible d'un fichier). |
| N-12 | Créneaux libres lisibles par tout compte auto-inscrit | Partiel | Lecture réservée au titulaire d'un dossier actif ou d'un pré-dossier (conséquence du choix fait pour N-03). |
| N-13 | `autoInscription` activable par un administrateur délégué | Corrigé | Réservé au super administrateur (API et interface). |
| N-14 | Acceptation du fournisseur externe d'Ari | Corrigé | Enregistrée avec le fournisseur, la date et l'auteur ; caduque si le fournisseur change ; journal détaillé. |
| N-15 | Adresse du compte du portail choisie librement | Corrigé | L'adresse est celle de la fiche ; dossiers non ouverts refusés ; référent notifié. |
| N-16 | Points divers | Partiel | Faits : `modifiePar` n'est plus public, identifiant des clôtures imposé, `dossierId` du journal d'Ari vérifié, purge des comptes auto-inscrits sans dossier. Restent : fusion non atomique, archivage de la clôture non imposé à la réouverture. |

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

1. Faire relire par un tiers les correctifs du contre-audit, en particulier le rattachement de compte et la fusion.
   Tant que ce n'est pas fait, garder le module `autoInscription` désactivé : les scénarios les plus graves en dépendent.
2. Journalisation d'audit côté serveur pour les actions sensibles (S-05).
3. Décisions de l'organisme : S-30, S-32, purge de l'ancien commit par le support de GitHub (S-31), durées de conservation (S-13), choix du fournisseur d'Ari (S-11), Q-30.
4. Mesures en production : CPU des tâches planifiées (Q-12), quotas Firestore (Q-01), envoi réel des courriels.
5. Essais au lecteur d'écran et tests de bout en bout automatisés (Q-43).
