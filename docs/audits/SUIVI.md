# Diane — Suivi des constats d'audit

> État au 3 décembre 2026, après la vague de correctifs (commit « Correctifs des audits : règles Firestore, API, web »).
> Sources : [`AUDIT-SECURITE.md`](AUDIT-SECURITE.md) (S-01 à S-36), [`AUDIT-QUALITE.md`](AUDIT-QUALITE.md) (Q-01 à Q-43, F-01 à F-23),
> [`RECETTE.md`](RECETTE.md) (essais dans le navigateur).

## Comment lire ce tableau

- **Corrigé** : le correctif est dans le code et couvert par des tests automatisés (unitaires ou règles Firestore sur émulateur).
  Cela ne vaut pas contre-audit : aucun des deux audits n'a été rejoué après les correctifs.
- **Partiel** : le risque est réduit, une partie reste ouverte (précisée).
- **Ouvert** : rien n'a changé dans le code.
- **Organisme** : relève d'une décision ou d'une action du propriétaire de l'instance (console, contrat, politique).

Décompte : sécurité 36 constats — 21 corrigés, 13 partiels, 2 à la charge de l'organisme ;
qualité (Q) 43 constats — 36 corrigés, 7 partiels. Les 23 constats mineurs F n'ont pas été traités un par un.

## Sécurité

| N° | Constat | État | Précision |
| :-- | :-- | :-- | :-- |
| S-01 | Rattachement d'un compte non vérifié à un dossier réel | Corrigé | Courriel vérifié exigé, fusion réservée au pilotage du dossier cible, cibles closes ou refusées exclues, confirmation « identité vérifiée en personne ». Le portail envoie le courriel de vérification après l'inscription. |
| S-02 | Référent désigné librement | Corrigé | Membres habilités et actifs seulement ; équipe initiale de 3 au plus, les suivants s'ajoutent depuis la fiche. |
| S-03 | Export de dossier trop large | Corrigé | Super administrateur, ou équipe avec lecture et pilotage ; rendez-vous filtrés. |
| S-04 | Déni de service sur le quota Firestore | Partiel | Filtre en mémoire et plafonds par adresse et globaux. La liaison de limitation de débit de Cloudflare reste désactivée (disponibilité non confirmée sur le palier gratuit). |
| S-05 | Journal d'audit falsifiable et non exhaustif | Partiel | Chaque client est limité à son nom et aux actions de son rôle, mais peut encore omettre une entrée ou en créer une fausse dans ce périmètre. Une journalisation entièrement côté serveur reste à faire. |
| S-06 | Notifications arbitraires, expéditeur invisible | Corrigé | Destinataire lié à l'émetteur selon le type, liens internes stricts, émetteur affiché. |
| S-07 | Rendez-vous lisibles hors périmètre | Corrigé | Limite : un lecteur restreint ne voit plus les ateliers collectifs d'un dossier. |
| S-08 | Notes confidentielles et « cercle » | Corrigé | |
| S-09 | Prise de contrôle par le lien de réinitialisation | Corrigé | En production, le lien n'est jamais renvoyé au personnel : Firebase l'envoie à l'adresse du compte. |
| S-10 | Second facteur « au premier usage », fenêtre de jeton | Partiel | Sessions révoquées à la désactivation et à la réinitialisation du second facteur (`jetonsValidesApres`, contrôlé par l'API et les règles). L'enrôlement au premier usage reste le modèle retenu. |
| S-11 | Ari : données vers des fournisseurs hors Canada | Partiel | Un fournisseur externe exige une acceptation explicite enregistrée ; sinon Workers AI. Tout fournisseur traite hors Canada : voir `VIE-PRIVEE.md`. Ari reste désactivée par défaut. |
| S-12 | Résidence des données surévaluée | Corrigé | Documentation rectifiée. |
| S-13 | Effacement incomplet, durées non définies | Partiel | Effacement étendu (comptes, fichiers, créneaux, rendez-vous de groupe, tâches, notifications) avec indicateur d'achèvement. Les durées de conservation restent à fixer par l'organisme. |
| S-14 | Appareil perdu : cache en clair | Partiel | Verrouillage aussi hors ligne, purge du cache s'il n'y a pas d'écriture en attente. Sinon le cache reste sur le disque, non chiffré. Pas de mode « appareil partagé ». |
| S-15 | Rappels par courriel sans consentement | Corrigé | Préférence de contact et consentement valide exigés ; ni lieu ni motif dans le courriel. |
| S-16 | Schéma des dossiers trop permissif | Partiel | Le contenu de chaque téléphone n'est pas validé par les règles (seulement leur nombre). |
| S-17 | Nom d'auteur libre | Corrigé | Le nom doit être celui du profil. |
| S-18 | Identifiants non encodés (REST, R2) | Corrigé | |
| S-19 | Objet R2 écrit avant la validation | Corrigé | |
| S-20 | Ressources statiques sans en-têtes | Corrigé | Fichier `_headers` ; à confirmer sur la production après déploiement. |
| S-21 | CSP : joker et `unsafe-inline` | Partiel | Hôtes Firebase exacts. `style-src 'unsafe-inline'` conservé (composants d'interface), justifié dans le code. |
| S-22 | Actions GitHub épinglées par étiquette | Corrigé | |
| S-23 | Avis `@grpc/grpc-js` | Partiel | Avis accepté et suivi en CI ; à retirer dès qu'une mise à jour de `firebase` le corrige. |
| S-24 | Statistiques : petits effectifs | Partiel | Délais par urgence masqués sous le seuil ; les compteurs stockés restent en clair pour le personnel autorisé. |
| S-25 | Oracle d'existence | Corrigé | |
| S-26 | Énumération à la connexion | Corrigé | Message d'échec identique. |
| S-27 | Quota de pré-demandes épuisable | Partiel | La moitié du quota est réservée aux courriels vérifiés. |
| S-28 | `docs/SECURITE.md` absent | Corrigé | |
| S-29 | Accès du bénéficiaire à ses données | Corrigé | « Télécharger mes données » dans le profil du portail, journalisé. |
| S-30 | Clé API Firebase non restreinte | Organisme | À restreindre dans la console Google Cloud (référents HTTP, API autorisées). |
| S-31 | Adresse personnelle dans le premier commit | Partiel | Historique réécrit le 3 décembre 2026 à la demande du propriétaire : `main` et les branches Dependabot ne portent plus que l'adresse `noreply` (les identifiants de commit ont changé, le contenu non). L'ancien commit reste consultable par son identifiant chez GitHub tant que le support n'a pas purgé les objets orphelins ; les copies déjà clonées ne sont pas concernées. |
| S-32 | Production sur `workers.dev` | Organisme | Domaine personnalisé à acquérir. |
| S-33 | Paramètres de console à confirmer | Partiel | Vérifié par l'API d'administration le 3 décembre 2026 : inscription côté client désactivée, TOTP activé, politique de mot de passe appliquée, protection contre l'énumération, 4 domaines autorisés, courriels en français. Reste S-30. |
| S-34 | Liens dans les réponses d'Ari | Corrigé | |
| S-35 | Historique « assistant » contrôlé par le client | Corrigé | |
| S-36 | `ENVIRONMENT=dev` en production | Corrigé | Réponse 503 hors hôte local. |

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

1. Rejouer un audit de sécurité sur la version corrigée (les correctifs n'ont été vérifiés que par leurs propres tests).
2. Journalisation d'audit côté serveur pour les actions sensibles (S-05).
3. Décisions de l'organisme : S-30, S-32, purge de l'ancien commit par le support de GitHub (S-31), durées de conservation (S-13), choix du fournisseur d'Ari (S-11), Q-30.
4. Mesures en production : CPU des tâches planifiées (Q-12), quotas Firestore (Q-01), envoi réel des courriels.
5. Essais au lecteur d'écran et tests de bout en bout automatisés (Q-43).
