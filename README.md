# Diane

Application libre de **gestion de dossiers sociaux** pour organismes communautaires : accueil, évaluation,
accompagnement, orientation et pilotage, avec un portail pour les personnes accompagnées et une assistante IA
(« Ari ») encadrée. Conçue pour fonctionner **à 0 $** d'infrastructure et pour un cadre légal nord-américain,
Canada d'abord : base de données hébergée à Montréal, mais authentification, exécution et fichiers traités
hors du Canada (détail dans [`docs/VIE-PRIVEE.md`](docs/VIE-PRIVEE.md)).

## Documentation

| Document | Contenu |
| :-- | :-- |
| [Cahier des charges](docs/Cahier%20des%20charges%20%E2%80%94%20Application%20de%20gestion%20de%20dossiers%20sociaux.md) | Exigences fonctionnelles |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | Architecture et contrat technique (rôles, matrice d'accès, modèle de données, API) |
| [`docs/PLAN.md`](docs/PLAN.md) | Plan de développement et état des vagues |
| [`docs/DEPLOIEMENT.md`](docs/DEPLOIEMENT.md) | Déploiement, sauvegarde et reprise, supervision, liste de contrôle de mise en production |
| [`docs/SECURITE.md`](docs/SECURITE.md) | Modèle de menaces, mesures, **limites connues**, consignes d'exploitation, incidents |
| [`docs/VIE-PRIVEE.md`](docs/VIE-PRIVEE.md) | Sous-traitants et lieux de traitement, registre, conservation, droits, gabarit d'EFVP (Loi 25 / LPRPDE) |
| [`docs/audits/AUDIT-QUALITE.md`](docs/audits/AUDIT-QUALITE.md), [`docs/audits/AUDIT-SECURITE.md`](docs/audits/AUDIT-SECURITE.md) | Audits indépendants (décembre 2026) |
| [`firebase/README.md`](firebase/README.md) | Règles de sécurité Firestore et leurs tests |
| [`SECURITY.md`](SECURITY.md) | Signaler une vulnérabilité (en privé) |

## Fonctionnalités

- **Profils** : super administrateur, administrateur à permissions granulaires (par pôle), intervenant, accueil,
  bénévole, bénéficiaire ; double authentification TOTP obligatoire pour le personnel.
- **Dossiers** : création rapide ou complète, auto-inscription et pré-demande par le portail, détection de
  doublons et fusion, consentement signé, grille d'évaluation et niveau d'urgence, foyer, historique, clôture,
  archivage et bilan.
- **Suivi** : notes (dont confidentielles) avec dictée, plan d'accompagnement (objectifs, étapes, révisions),
  documents avec numérisation et échéances.
- **Agenda et réseau** : rendez-vous, créneaux réservables, rappels, tâches et missions bénévoles, annuaire de
  partenaires, orientations et fiches de liaison, notifications.
- **Portail bénéficiaire** : modules activables à la carte (rendez-vous, plan partagé, pièces, messagerie).
- **Pilotage et conformité** : statistiques et exports anonymisés, journal d'audit non modifiable, droits d'accès
  et d'effacement, durées de conservation signalées.
- **PWA** : installable, utilisable hors ligne sur le terrain, synchronisation au retour du réseau.
- **Ari** : assistante IA à fournisseur interchangeable (Workers AI, Gemini ou Claude), contexte pseudonymisé,
  humain dans la boucle, aucune action automatique ; désactivée par défaut.

## État du projet

- **Vérifié** : lint, types et formatage sans erreur ; plus de 800 tests unitaires (partagé, API, web) et plus de
  180 tests des règles Firestore sur émulateur, en CI ; application déployée et parcours principaux essayés ;
  deux audits indépendants (qualité, sécurité) ; aller-retour sauvegarde → restauration vérifié sur émulateur.
- **Pas encore prêt pour des données réelles** sans travail préalable : les audits concluent « prêt pour une
  démonstration, pas encore pour l'exploitation ». Les correctifs de la vague 6 sont appliqués par lots ; vérifier
  dans l'historique du dépôt quels constats sont corrigés dans la version que vous déployez, et considérer les
  autres comme ouverts.
- **Non vérifié** : paramètres de console Firebase et Cloudflare (S-33), tenue de la tâche quotidienne dans la
  limite de CPU du palier gratuit (Q-12), consommation réelle des quotas avec un volume de production (Q-01),
  accessibilité au lecteur d'écran en conditions réelles, parcours de bout en bout automatisés (absents).
- **À la charge de l'organisme** : EFVP et ententes avec les fournisseurs, politique de conservation,
  sauvegardes hebdomadaires hors ligne, appareils chiffrés, liste de contrôle de mise en production
  ([`docs/DEPLOIEMENT.md` § 10](docs/DEPLOIEMENT.md#10-liste-de-contrôle-de-mise-en-production)).

## Pile technique

| Couche | Choix |
| :-- | :-- |
| Web | Next.js (export statique), React, Tailwind, shadcn/ui, service worker Workbox — `apps/web` |
| API | Worker Cloudflare (Hono) : comptes, portail, fichiers R2, statistiques, tâches planifiées, Ari — `apps/api` |
| Données | Firestore (règles de sécurité testées sur émulateur) — `firebase/` |
| Partagé | Types, schémas zod, moteur de permissions — `packages/shared` |

## Démarrer

```
npm ci
npm run typecheck && npm run lint && npm test
npm run test:regles      # règles Firestore sur émulateur (Java requis)
npm run build
```

Voir [`docs/DEPLOIEMENT.md`](docs/DEPLOIEMENT.md) pour les émulateurs locaux, les secrets, la mise en ligne et
la sauvegarde (`npm run sauvegarde`, `npm run restaurer`).

## Licence

[AGPL-3.0-or-later](LICENSE). Toute instance modifiée offerte en service doit publier ses sources.
