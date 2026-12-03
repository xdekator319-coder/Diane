# Diane

Application libre de **gestion de dossiers sociaux** pour organismes communautaires : accueil, évaluation,
accompagnement, orientation et pilotage, avec un portail pour les personnes accompagnées et une assistante IA
(« Ari ») encadrée. Conçue pour fonctionner **à 0 $** d'infrastructure et pour un cadre légal nord-américain,
Canada d'abord (données hébergées à Montréal).

- Cahier des charges : [`docs/Cahier des charges — Application de gestion de dossiers sociaux.md`](docs/Cahier%20des%20charges%20%E2%80%94%20Application%20de%20gestion%20de%20dossiers%20sociaux.md)
- Architecture et contrat technique : [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)
- Plan de développement : [`docs/PLAN.md`](docs/PLAN.md)
- Déploiement et exploitation : [`docs/DEPLOIEMENT.md`](docs/DEPLOIEMENT.md)
- Sécurité et vie privée : [`docs/SECURITE.md`](docs/SECURITE.md) — audits dans [`docs/audits/`](docs/audits/)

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
- **Pilotage et conformité** : statistiques et exports anonymisés, journal d'audit immuable, droits d'accès et
  d'effacement, durées de conservation.
- **PWA** : installable, utilisable hors ligne sur le terrain, synchronisation au retour du réseau.
- **Ari** : assistante IA à fournisseur interchangeable (Workers AI, Gemini ou Claude), contexte pseudonymisé,
  humain dans la boucle, aucune action automatique.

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

Voir [`docs/DEPLOIEMENT.md`](docs/DEPLOIEMENT.md) pour les émulateurs locaux, les secrets et la mise en ligne.

## Licence

[AGPL-3.0-or-later](LICENSE). Toute instance modifiée offerte en service doit publier ses sources.
