# Diane — Plan de développement de A à Z

Le périmètre couvre les **trois phases** de la feuille de route du cahier des charges, plus l'assistante IA **Ari**.
Le développement est réalisé par vagues d'agents coordonnés ; chaque vague s'appuie sur un contrat écrit (`docs/ARCHITECTURE.md`)
et sur des répertoires disjoints pour éviter les conflits.

## Décisions de cadrage

| Question | Décision |
| :-- | :-- |
| Hébergement | Cloudflare Workers (PWA statique + API), au lieu de Vercel — voir ARCHITECTURE §1 |
| Cadre légal | Amérique du Nord, Canada d'abord : Firestore à Montréal, R2 en Amérique du Nord, mentions inspirées de la Loi 25 / LPRPDE |
| 2FA | TOTP natif (Firebase Authentication avec Identity Platform, palier gratuit) obligatoire pour le personnel |
| Ari | Fournisseur interchangeable (Workers AI par défaut ; Gemini ou Claude plus tard), pseudonymisation, humain dans la boucle |
| SMS | Non inclus (payant) ; courriel via Resend dès qu'une clé est fournie ; notifications internes toujours actives |

## Vagues

| Vague | Contenu | Livrables vérifiables |
| :-- | :-- | :-- |
| **0 — Cadrage et infrastructure** | Lecture du cahier des charges, questions fondatrices, contrat d'architecture ; projet Firebase (Auth + TOTP, Firestore Montréal), bucket R2, compte de service à privilèges minimaux | Infrastructure créée, `docs/ARCHITECTURE.md` |
| **1 — Socle** | Monorepo, `@diane/shared` (types, schémas, moteur de permissions, doublons, urgence, statistiques), socle Next.js/shadcn/PWA, squelette du Worker, CI | `typecheck`, `lint`, `test`, `build` verts |
| **2 — Fondations** (3 agents en parallèle) | **Coquille web** : authentification, 2FA, gardes, navigation, couche de données, hors-ligne. **API** : comptes et permissions, configuration, portail, fichiers R2, statistiques, tâches planifiées, courriel. **Règles Firestore** + index + tests sur émulateur | Connexion de bout en bout, tests des règles verts |
| **3 — Modules métier** (6 agents en parallèle) | **Dossiers** (création rapide/complète, identité, foyer, consentement signé, évaluation, historique, doublons, pré-dossiers, clôture/archivage, bilans). **Suivi** (notes, plan d'accompagnement, GED avec numérisation et échéances). **Agenda & réseau** (rendez-vous, créneaux, tâches et missions bénévoles, annuaire partenaires, orientations et fiches de liaison, notifications). **Administration & pilotage** (utilisateurs, matrice de permissions, modules du portail, sécurité, audit, statistiques et exports, conformité). **Portail bénéficiaire** (inscription, pré-demande, rendez-vous, plan partagé, pièces, messagerie). **Ari** (API + interface) | Chaque module compilé et relié à la coquille |
| **4 — Intégration et mise en ligne** | Build complet, correction des raccords, déploiement des règles/index et du Worker, secrets, amorçage du Super Administrateur, essais dans le navigateur (bureau + mobile) | Application en ligne, parcours clés vérifiés |
| **5 — Audits** (2 agents indépendants) | **Audit qualité** (exactitude fonctionnelle vs cahier des charges, robustesse, accessibilité, performance, dette). **Audit sécurité** (règles, API, authentification, fichiers, XSS/CSP, secrets, vie privée, Ari) | Deux rapports classés par gravité (`docs/audits/`) |
| **6 — Correctifs** | Correction des constats critiques/élevés/moyens, tests de non-régression, redéploiement, mise à jour de la documentation | Constats traités ou explicitement reportés avec justification |

## État des vagues 5 et 6

- **Vague 5 — réalisée** (décembre 2026). Rapports : [`audits/AUDIT-QUALITE.md`](audits/AUDIT-QUALITE.md)
  (66 constats : 1 critique, 11 élevés ; verdict « prêt pour une démonstration, pas encore pour l'exploitation »)
  et [`audits/AUDIT-SECURITE.md`](audits/AUDIT-SECURITE.md) (36 constats : 1 élevé, 14 moyens ; risque global
  moyen à élevé). Les rapports restent figés : ils décrivent l'état audité.
- **Vague 6 — réalisée par lots parallèles** (règles Firestore, API, interface, partagé, documentation et
  exploitation). Lot « documentation, exploitation, CI » : sauvegarde et restauration chiffrées
  (`scripts/sauvegarde.mjs`, `scripts/restaurer.mjs` ; Q-09, Q-23), [`SECURITE.md`](SECURITE.md) et
  [`../SECURITY.md`](../SECURITY.md) (S-28, Q-35), [`VIE-PRIVEE.md`](VIE-PRIVEE.md) et correction de la
  résidence des données (S-12, volet documentaire de S-11), liste de contrôle de mise en production (S-30,
  S-32, S-33), supervision (Q-22, Q-24), CI durcie (S-22, Q-43 partiel, S-23 documenté). L'état de chaque
  constat de code se lit dans l'historique du dépôt ; un constat non mentionné dans un commit de correctif doit
  être considéré comme **ouvert**.
- **Reportés ou à la charge de l'organisme** : purge par le support de GitHub de l'ancien premier commit
  (S-31, historique réécrit le 3 décembre 2026) ; paramètres de console, domaine propre, EFVP et ententes (liste de contrôle,
  [`DEPLOIEMENT.md` § 10](DEPLOIEMENT.md#10-liste-de-contrôle-de-mise-en-production)) ; couverture de tests et
  parcours de bout en bout (Q-43).

## Couverture du cahier des charges

| Section | Où |
| :-- | :-- |
| §2 Profils, délégation granulaire, modules du portail à la carte | `@diane/shared/permissions`, règles Firestore, `/admin/utilisateurs`, `/admin/portail` |
| §3 Création de dossier (3 canaux), consentement, évaluation, historique, GED, pré-demande | modules Dossiers, Suivi (documents), Portail |
| §4 Notes, plan, rendez-vous/rappels/alertes, partenaires/orientations, indicateurs/clôture | modules Suivi, Agenda & réseau, Dossiers ; tâches planifiées de l'API |
| §5.1 PWA bureau + terrain, numérisation, dictée, hors-ligne | coquille web, modules Suivi |
| §5.2 Chiffrement, 2FA, audit, conformité, cloisonnement | infrastructure, règles, API, `/admin/audit`, `/admin/conformite` |
| §5.3 Tableaux de bord et exports anonymisés | module Administration & pilotage, `statistiques/*` |
| §6 Stack à 0 $ | Cloudflare Workers + R2, Firebase Spark, Resend (optionnel) |
