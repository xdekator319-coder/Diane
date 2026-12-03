# Diane — Audit de qualité indépendant

> Date : 3 décembre 2026 · Périmètre : `packages/shared`, `apps/api`, `apps/web`, `firebase`, `scripts`, `.github/workflows`, documentation.
> Méthode : lecture du code (lecture seule), confrontation au cahier des charges, à `docs/ARCHITECTURE.md` et à `docs/PLAN.md` ;
> exécution de `lint`, `tsc --noEmit` (4 projets), `prettier --check`, tests unitaires (shared, api, web) répétés 19 fois sous plusieurs fuseaux.
> Hors périmètre : la sécurité, traitée par un audit distinct. Ce qui y touche est signalé en une ligne.
> Les numéros de ligne correspondent à l'état du dépôt pendant l'audit. Un autre agent modifiait l'interface en parallèle, donc certains peuvent avoir bougé de quelques lignes.

## 1. Synthèse et verdict

- **Socle très propre.**
  - Contrôles automatiques : lint, types et formatage sans erreur ; 804 tests unitaires verts (118 shared, 163 api, 523 web).
  - Code : aucun `any`, erreurs traduites en français, interface entièrement francisée.
  - Cohérence : les permissions concordent globalement entre `peut()`, les règles et les requêtes.
- **Couverture fonctionnelle quasi complète.** Le cahier des charges est couvert presque entièrement : environ 85 % des exigences sont complètes et aucune exigence majeure n'est absente. Les écarts sont surtout des **bogues de logique métier** dans les tâches planifiées, la fusion des pré-dossiers et la réouverture.
- **Critique : quota Firestore.** Le recalcul complet des statistiques, quotidien et à la demande, risque d'épuiser seul le quota Spark de 50 000 lectures par jour pour un organisme de taille moyenne. Résultat probable : application inutilisable jusqu'à minuit (heure du Pacifique).
- **Élevé : 11 constats**, parmi lesquels :
  - des rappels de rendez-vous qui ne partent pas pour la plupart des personnes ;
  - des rappels et alertes jamais réarmés après un déplacement ;
  - le bilan de clôture détruit à la réouverture ;
  - une fusion de pré-dossier qui perd ou bloque des données ;
  - l'équipe d'un dossier réécrite sans protection contre les écritures concurrentes ;
  - l'absence de sauvegarde ;
  - deux défauts d'accessibilité structurels.
- **Intermittence des tests web : cause identifiée.** C'est un test mal synchronisé (`file-televersement.test.ts`, 2 échecs sur 19 exécutions), pas un défaut du produit.
- **Verdict : prêt pour une démonstration, pas encore pour l'exploitation.** Il faut d'abord corriger le constat critique et les constats élevés (environ 2 à 3 semaines-personne, surtout des efforts S/M), puis mettre en place une sauvegarde et une supervision minimales.

**Décompte des constats :** 1 critique · 11 élevés · 31 moyens · 23 faibles (66 au total).

## 2. Matrice de traçabilité du cahier des charges

Statuts : **C** complet · **P** partiel · **A** absent · **D** divergent. Les chemins `features/…` sont relatifs à `apps/web/src/`.

| § | Exigence | Implémentation (preuve) | Statut | Remarque / constat |
| :-- | :-- | :-- | :-- | :-- |
| 2 | Contrôle d'accès par rôle, revérifié côté serveur | `packages/shared/src/permissions.ts:227-479` ; `firebase/firestore.rules:51-215` | C | — |
| 2.1 | Exclusivité du super admin (comptes, permissions, audit) | `apps/api/src/routes/admin-utilisateurs.ts:36` ; `permissions.ts:452-456` | C | — |
| 2.1 | Délégation étendue ou restreinte aux admins, préréglages | `permissions.ts:137-150` ; `shared/src/constantes.ts:821-850` ; `features/admin/composants/EditeurPermissions.tsx` | C | — |
| 2.1 | Masquage des notes psychosociales pour l'admin restreint | `permissions.ts:318-331` ; `firestore.rules:703-711` | C | — |
| 2.1 | Masquage des seules évaluations psychosociales | `firestore.rules:207-210` | P | Tout ou rien (`dossiers≥2`) ; pas de masquage du seul domaine santé/psychosocial |
| 2.1 | Intervenant : dossiers suivis en lecture/écriture, base des autres | `permissions.ts:250-251` ; `firestore.rules:186-191` | C | Partage d'équipe = réglage global |
| 2.1 | Accueil : aucune évaluation ni note clinique | `permissions.ts:252-292` ; `firestore.rules:607,624,703` | D | Niveaux d'urgence lisibles sur la fiche (Q-30) |
| 2.1 | Bénévole : aucun dossier | `firestore.rules:186-191,884-886` | C | Tâches uniquement |
| 2.1 | Bénéficiaire : RDV, plan partagé, pièces, messagerie | `permissions.ts:302-383` ; `firestore.rules:665-886` | C | Pièces partagées masquées si le dépôt est fermé (Q-27) |
| 2.2 | Dossiers : 0 / 1 / 2 | `permissions.ts:160-276` ; `firestore.rules:198-215` | P | Le niveau 1 voit les urgences (Q-30) |
| 2.2 | Notes : 4 niveaux | `permissions.ts:173-179,318-346` | C | Fenêtre de 24 h incohérente (Q-26) |
| 2.2 | Plans : 4 niveaux | `permissions.ts:349-364` ; `firestore.rules:747-753` | P | Le niveau 1 voit tout le plan, pas les seules étapes logistiques (F-06) |
| 2.2 | Assignations : 3 niveaux, par pôle | `permissions.ts:399-425` ; `firestore.rules:1049-1054` | C | `peut('tache.creer')` trop large (F-07) |
| 2.2 | Statistiques : 4 niveaux | `permissions.ts:428-449` ; `firestore.rules:254-258` | C | — |
| 2.2 | Administration non délégable ; bascule du portail délégable | `apps/api/src/routes/admin-config.ts:52-79` | C | — |
| 2.3 | Modules du portail activables en temps réel, auto-inscription inactive par défaut | `constantes.ts:856-865` ; `features/admin/pages/PortailConfigPage.tsx` ; `apps/api/src/routes/portail.ts:104-106` | C | Valeurs par défaut divergentes côté web (Q-25) |
| 2.3 | Restriction par domaines et quotas | `portail.ts:108-111,246-253` | C | Quota non atomique (F-02) |
| 3 | Trois canaux de création | `features/dossiers/creation/formulaire.ts:248-250` ; `portail.ts:277` ; `FormulaireNouveauDossier.tsx` | C | Saisie rapide et saisie complète |
| 3.1 | État civil, coordonnées, SDF, domiciliation | `shared/src/schemas.ts:260-279` ; `OngletIdentiteFoyer.tsx` | C | Lien d'appel faux avec un poste (Q-33) |
| 3.1 | Personnes ressources, foyer | `schemas.ts:327-346` ; `firestore.rules:515-546` | C | Foyer perdu à la fusion (Q-07) |
| 3.2 | Finalités, signature sur tablette, papier téléversé | `features/dossiers/fiche/DialogueConsentement.tsx` ; `fiche/donnees.ts:208-269` | C | — |
| 3.2 | Signature dans la pré-demande | `EtapesPreDemande.tsx:603-614` ; `portail.ts:314-317` | P | Facultative mais enregistrée comme « signature électronique » (F-05) |
| 3.2 | Partage granulaire équipe / partenaires | `schemas.ts:364-365` ; `features/orientations/logique.ts:106-127` | P | `partageEquipe` n'a aucun effet sur les droits ; partage partenaires contrôlé par l'interface seule |
| 3.2 | Horodatage, validité, révocation | `fiche/donnees.ts:249-299` ; `firestore.rules:561-577` | P | Le bénéficiaire demande le retrait par message ; expiration plafonnée (Q-13) |
| 3.3 | Grille des 5 domaines, criticité par domaine et globale | `shared/src/urgence.ts:30-39` ; `DialogueEvaluation.tsx` | C | — |
| 3.3 | Synthèse automatique | `urgence.ts:51-95` (`syntheseBesoins`) | C | — |
| 3.4 | Historique et démarches | `schemas.ts:431-441` ; `OngletHistorique.tsx` | C | — |
| 3.5 | Téléversement multicanal + appareil photo | `features/documents/SelecteurFichier.tsx:258-274` ; `shared/src/fichiers.ts:9-20` | P | .doc et .xls refusés (F-09) |
| 3.5 | Catégories et métadonnées | `constantes.ts:308-346` ; `firestore.rules:642-646` | C | — |
| 3.5 | Échéances + alertes automatiques | `apps/api/src/planifie/quotidien.ts:143-194` ; `documents/logique/echeances.ts` | P | Alertes non réarmées (Q-03), marquées sans destinataire (F-01) |
| 3.6 | Pré-demande activable, parcours guidé | `portail.ts:93-433` ; `PreDemandePage.tsx` ; `EtapesPreDemande.tsx` | C | — |
| 3.6 | Doublons avant soumission | `shared/src/doublons.ts` ; `portail.ts:168-234` ; `creation/rechercheDoublons.ts` | P | Faux négatifs (Q-28) ; contrôle à la soumission, résultat caché au bénéficiaire (choix de confidentialité) |
| 3.6 | File « Pré-dossier à valider », validation, référent | `PreDossiersPage.tsx` ; `pre-dossiers/actions.ts:25-64` ; `firestore.rules:459-469` | C | — |
| 3.6 | Fusion avec un dossier existant | `apps/api/src/routes/fusion.ts:44-217` | P | Q-05, Q-06, Q-07, F-03 |
| 3.6 | RDV initial dès la pré-demande | `SuitePreDemande.tsx:133-156` ; `portail.ts:582-697` | C | — |
| 4.1 | Fil d'activité unifié | `features/notes/OngletNotes.tsx` ; `useNotesDossier.ts` | P | Les RDV, orientations et messages restent dans leurs propres onglets |
| 4.1 | Qualification (auteur, date, durée, modalité, thématiques) | `features/notes/donnees.ts:30-61` | C | — |
| 4.1 | Confidentialité équipe / cercle | `notes/donnees.ts:35` ; `SelecteurCercle.tsx` | C | Admin sans droit sélectionnable dans le cercle (F-07) |
| 4.1 | Recherche avancée | `notes/logique.ts:125-149` | P | Limitée au dossier courant, côté client, sans pagination |
| 4.2 | Objectifs court/moyen/long ; étapes (responsable, échéance, ressources) ; 5 statuts | `features/plan/FormulaireObjectif.tsx` ; `FormulaireEtape.tsx` ; `constantes.ts:400,428` | C | — |
| 4.2 | Historique des révisions | `plan/donnees.ts:257-280` ; `HistoriqueRevisions.tsx` | C | Instantanés manuels |
| 4.3 | Agenda individuel / collectif, salles, déplacements | `features/agenda/donnees.ts` ; `GestionSalles.tsx` ; `DialogueRendezVous.tsx` | C | — |
| 4.3 | Synchronisation avec des agendas externes | `agenda/logique/ical.ts:72` | P | Export `.ics` ponctuel, sans abonnement (F-11) |
| 4.3 | Rappels 48 h / 24 h configurables | `admin/pages/SecuritePage.tsx` ; `apps/api/src/planifie/horaire.ts:62-159` | P | Q-02, Q-03, Q-15, Q-16 ; pas de SMS (écart assumé, PLAN) |
| 4.3 | Alertes inactivité, RDV manqué, échéance | `quotidien.ts:99-226` ; `horaire.ts:161-184` | P | Pas d'alerte sur les échéances des étapes et des tâches (F-04) |
| 4.4 | Annuaire partenaires | `features/partenaires/composants/FormulairePartenaire.tsx` | C | — |
| 4.4 | Fiche de liaison pré-remplie, soumise au consentement | `orientations/logique.ts:106-233` ; `EditeurFicheLiaison.tsx` | C | Fausse si la fusion a laissé un consentement périmé (Q-06) |
| 4.4 | Suivi des statuts d'orientation | `orientations/donnees.ts:66-126` | C | Statut « Envoyée » posé d'emblée (F-08) |
| 4.5 | Grille comparative d'évolution | `fiche/GrilleComparative.tsx` ; `evolutions.ts` | C | Erreurs affichées comme un état vide (Q-32) |
| 4.5 | Clôture (bilan, motifs) | `fiche/ProcedureCloture.tsx` ; `fiche/donnees.ts:415-432` | C | Dossier clos encore modifiable (Q-20) |
| 4.5 | Archivage, réouverture, conservation | `fiche/donnees.ts:434-451` ; `quotidien.ts:236-278` | P | La réouverture détruit le bilan (Q-04) ; conservation signalée mais pas appliquée |
| 5.1 | PWA bureau + terrain ; photo et numérisation | `app/layout.tsx` ; `FicheTerrain.tsx` ; `documents/logique/numerisation.ts` | C | Pré-cache de 6,7 Mo (F-21) |
| 5.1 | Dictée vocale | `components/commun/ZoneDictee.tsx` (Web Speech API) | P | Absente sur Firefox et hors ligne ; limites annoncées dans l'interface |
| 5.1 | Hors ligne, chiffrement local, synchronisation | `lib/firebase.ts:100` ; `lib/hors-ligne/chiffrement.ts` ; `lib/auth/session.ts:256-280` | D | Seule la file de téléversement est chiffrée (Q-35) |
| 5.2 | 2FA du personnel | `apps/api/src/lib/auth.ts:63-65` ; `firestore.rules:42` | C | Désactivable par configuration |
| 5.2 | Journal d'audit inaltérable | `firestore.rules:268-289` ; journalisation serveur | P | Consultations journalisées « au mieux » côté client (limite assumée) ; aucune purge (Q-24, Q-34) |
| 5.2 | Conservation, accès, rectification, effacement | `features/conformite/pages/ConformitePage.tsx` ; `apps/api/src/routes/admin-dossiers.ts` | P | Export d'accès incomplet (F-10) ; effacement des comptes plafonné (Q-36) |
| 5.3 | Dossiers actifs, file active, répartition par domaine | `shared/src/statistiques.ts:187-228` ; `StatistiquesPage.tsx` | C | — |
| 5.3 | Délai moyen de prise en charge | `statistiques.ts:196-202` | D | Biaisé vers 0 (Q-17) |
| 5.3 | Taux d'orientations réussies | `statistiques.ts:286-289` | C | — |
| 5.3 | Exports anonymisés PDF + Excel/CSV | `features/statistiques/exports.ts` ; `PanneauExports.tsx` | P | Masquage contournable (Q-18), période fausse (Q-19) |
| 6 | Stack à 0 $ | `apps/api/wrangler.jsonc` ; `ARCHITECTURE.md` §1 | D (assumé) | Cloudflare Workers au lieu de Vercel ; Identity Platform (3 000 utilisateurs actifs par jour) ; Resend facultatif ; quota de lectures à risque (Q-01) |
| 7 | Feuille de route en 3 phases | `docs/PLAN.md` | C | Les trois phases sont livrées ensemble |

## 3. Constats

Gravité : **Critique** = interruption de service ou perte de données probable en exploitation normale · **Élevé** = fonction du cahier des charges défaillante, perte de données ciblée ou non-conformité WCAG bloquante · **Moyen** = défaut réel à impact limité ou contournable · **Faible** = finition, dette, cas rare.

### Critique

#### Q-01 — Le recalcul complet des statistiques peut épuiser à lui seul le quota de lectures Firestore

- **Emplacement** :
  - `apps/api/src/statistiques/recalcul.ts:24` (`LIMITE_LECTURE = 20_000`) et `:36-69` (5 requêtes sans filtre) ;
  - `apps/api/src/planifie/quotidien.ts:229-233` (recalcul quotidien) ;
  - `apps/api/src/routes/statistiques.ts:16-19` (recalcul manuel) ;
  - `apps/api/src/lib/limites.ts:106` (6 recalculs par heure et par personne).
- **Description** : chaque recalcul lit l'intégralité, sans borne de date, de quatre ensembles : `dossiers`, toutes les `orientations` (groupe de collections), tous les `rendezVous` depuis l'origine et toutes les `evaluations`. Il ajoute l'`equipe`. Chaque requête est tronquée à 20 000 documents **sans signalement**.
- **Calcul** : organisme de 15 personnes et 1 500 dossiers, environ 3 000 orientations, 3 000 évaluations et 11 000 rendez-vous par an.
  - Un recalcul coûte environ 18 500 lectures la première année, puis environ 27 500.
  - Total quotidien estimé, sans clic manuel : 42 000 à 61 000 lectures. Il se décompose ainsi :
    - tâche quotidienne : 21 000 à 33 000 ;
    - tâche horaire : environ 6 000 ;
    - usage du personnel : 15 000 à 22 000.
  - Deux clics sur « Recalculer » suffisent à dépasser 50 000 lectures.
- **Scénario** : une coordonnatrice clique deux fois sur « Recalculer » en préparant un bilan. Firestore refuse alors toute lecture jusqu'à minuit (heure du Pacifique) : listes vides, fiches inaccessibles, file hors ligne bloquée.
- **Impact** : interruption complète du service pour tout l'organisme. Au-delà de 20 000 rendez-vous, statistiques silencieusement fausses.
- **Correctif** :
  1. Remplacer les comptages par des agrégations `runAggregationQuery` (`count`). Elles coûtent environ 1 lecture par tranche de 1 000 entrées d'index et s'appliquent aux comptes par statut, par domaine (`array-contains`), par urgence et par statut d'orientation ou de rendez-vous (groupes de collections).
  2. Borner `rendezVous` et `evaluations` aux 13 derniers mois (`filtres: [['debut','>=',…]]`).
  3. Recalculer les indicateurs d'évolution une fois par semaine seulement.
  4. Limiter le recalcul manuel à 1 par jour pour tout l'organisme (clé `limites/stats_AAAAMMJJ`).
  5. Si une requête renvoie exactement `LIMITE_LECTURE` documents, écrire `tronque: true` dans `statistiques/global` et l'afficher.
  6. Ajouter un test API sur ce plafond.
- **Effort** : L.

### Élevé

#### Q-02 — Les rappels de rendez-vous ne sont envoyés qu'aux personnes ayant un compte portail

- **Emplacement** :
  - `apps/api/src/planifie/horaire.ts:94` (`|| d.visiblePortail === false) continue`) ;
  - `apps/web/src/features/agenda/donnees.ts:331` (`visiblePortail: d.beneficiaireUid ? d.visiblePortail : false`) ;
  - `features/agenda/composants/DialogueRendezVous.tsx:195,287`.
- **Description** : l'interface force `visiblePortail = false` dès que le dossier n'a pas de compte bénéficiaire. Or la tâche horaire ignore ces rendez-vous, **y compris pour le courriel**, alors que l'adresse est lue dans `dossiers/{id}.coordonnees.courriel`.
- **Scénario** :
  1. Dossier sans compte portail, avec une adresse courriel renseignée.
  2. Rendez-vous planifié dans 3 jours.
  3. Aucun rappel n'est envoyé à 48 h ni à 24 h, et le journal `courriels` reste vide.
- **Impact** : l'exigence §4.3 (« limiter les oublis ») n'est pas remplie pour la majorité des personnes accompagnées, le portail étant une option. Aucun test ne couvre ce cas.
- **Correctif** :
  - Dans `horaire.ts:94`, ne garder que `!STATUTS_ACTIFS.includes(...)` comme condition d'exclusion.
  - Conditionner la seule notification portail (ligne ~138) à `d.visiblePortail !== false && beneficiaireUid`.
  - Ajouter dans `apps/api/test/planifie*.test.ts` le cas « dossier sans compte, courriel présent → 1 courriel ».
- **Effort** : S.

#### Q-03 — Un rendez-vous déplacé ou une pièce renouvelée ne déclenche plus jamais de rappel ni d'alerte

- **Emplacement** :
  - `apps/web/src/features/agenda/donnees.ts:372-391` (`modifierRendezVous` « jamais `rappels` ») ;
  - `firebase/firestore.rules:928` (`rappels` interdit au client) ;
  - `horaire.ts:96-97` ;
  - `features/documents/donnees.ts:185` ;
  - `firestore.rules:690` (`alertesEnvoyees` interdit au client) ;
  - `quotidien.ts:163-164`.
- **Description** : l'état « déjà envoyé » n'est pas rattaché à l'échéance à laquelle il se rapporte.
- **Scénario** :
  - Rendez-vous du 10 : rappels envoyés, donc `envoyes=[48,24]`. Le personnel le reporte au 20 : aucun rappel.
  - Pièce d'identité alertée à J-30 et J-7, puis renouvelée avec une nouvelle `dateExpiration` dans 5 ans : plus aucune alerte, jamais.
- **Impact** : rappels et alertes silencieusement perdus. Ce sont pourtant les cas où ils sont le plus utiles (report, renouvellement).
- **Correctif** :
  - Écrire `rappels.pourDebut` (horodatage du `debut` rappelé) avec `rappels.envoyes`. Dans `horaire.ts`, traiter `envoyes` comme vide si `pourDebut` diffère de `debut`.
  - Même principe pour les pièces : `alertesPour: dateExpiration`, à ajouter à la liste `cles` de `valide()` (règles, ligne 638) et à la liste des champs API. Dans `quotidien.ts`, ignorer `alertesEnvoyees` si `alertesPour` diffère de `dateExpiration`.
  - Tests API : déplacement → nouveau rappel ; renouvellement → nouvelle alerte.
- **Effort** : S/M.

#### Q-04 — La réouverture d'un dossier détruit le bilan final et le motif de clôture

- **Emplacement** : `apps/web/src/features/dossiers/fiche/donnees.ts:442-451` (`cloture: deleteField()`).
- **Description** : seule la date de la clôture précédente est conservée dans le texte d'audit. Le bilan rédigé et le motif sont effacés. Les statistiques `motifsCloture` et `mensuel.clotures` perdent cette clôture.
- **Scénario** :
  1. Clôture « objectifs atteints » avec un bilan de 2 pages.
  2. La personne revient 6 mois plus tard ; réouverture.
  3. Le bilan est introuvable et le motif disparaît du bilan annuel.
- **Impact** : perte de données d'accompagnement (§4.5) et statistiques annuelles fausses.
- **Correctif** :
  - Dans le même lot, créer `dossiers/{id}/clotures/{auto}` avec `{...dossier.cloture, rouvertLe: serverTimestamp(), rouvertPar: uid}` avant le `deleteField()`.
  - Ajouter le bloc `match /clotures/{id}` aux règles : création par les pilotes, lecture `sensible()`, ni modification ni suppression.
  - Afficher l'historique dans `OngletCloture`.
  - Dans `recalcul.ts`, lire aussi le groupe `clotures` pour les motifs et le mensuel.
- **Effort** : M.

#### Q-05 — Fusion : les pièces et l'auto-évaluation migrées deviennent impossibles à modifier ou à valider

- **Emplacement** :
  - `apps/api/src/routes/fusion.ts:110` et `:148` (ajout de `fusionDepuis`) ;
  - `apps/api/src/routes/portail.ts:356` (`autoEvaluation: true`) ;
  - `firebase/firestore.rules:637-640` (`cles(n, [...])` des documents, sans `fusionDepuis`) ;
  - `firestore.rules:584-585` (évaluations, sans `autoEvaluation` ni `fusionDepuis`) ;
  - boutons affichés dans `OngletEvaluations.tsx:125,135`.
- **Description** : les règles imposent une liste fermée de clés (`hasOnly`). Toute mise à jour client du document fusionné, qui contient la clé supplémentaire, est donc refusée.
- **Scénario** : fusionner un pré-dossier contenant une pièce « déposée », puis cliquer « Valider » sur cette pièce. Résultat : `permission-denied`. Il en va de même pour « Modifier » ou « Valider » sur l'auto-évaluation d'un pré-dossier, fusionné ou simplement validé.
- **Impact** : les pièces fournies par le bénéficiaire restent bloquées à « déposé » ; l'auto-évaluation ne peut être ni corrigée ni validée.
- **Correctif** :
  - Ajouter `'fusionDepuis'` (et `'autoEvaluation'` pour les évaluations) aux listes `cles` concernées, avec une contrainte d'immuabilité : `!modifies(a,n).hasAny(['fusionDepuis','autoEvaluation'])`.
  - Ajouter un test de règles « mise à jour d'une pièce fusionnée » dans `firebase/tests/documents.test.ts`.
- **Effort** : S.

#### Q-06 — Fusion : le résumé de consentement du dossier cible n'est pas recalculé

- **Emplacement** :
  - `apps/api/src/routes/fusion.ts:140-173` ;
  - consommateurs : `features/dossiers/onglets/OngletConsentement.tsx:86,124-134` et `features/orientations/logique.ts:106-126`.
- **Description** : les consentements sont copiés dans `cible/consentements`, mais le champ `cible.consentement` n'est pas mis à jour. C'est pourtant lui qui fait foi pour les fiches de liaison (statut, `partagePartenaires`, `expireLe`).
- **Scénario** :
  1. Dossier cible : « valide, partage partenaires : oui ».
  2. Nouvelle pré-demande où la personne **refuse** le partage avec les partenaires.
  3. Après fusion, la fiche indique toujours « oui » et l'envoi aux partenaires reste possible.
  - Cas inverse : la cible est « non recueilli » alors qu'un consentement signé vient d'être fusionné.
- **Impact** : le choix le plus récent de la personne n'est pas respecté (§3.2) ; des blocages inutiles apparaissent dans le cas inverse.
- **Correctif** :
  - Déplacer la logique `resumeConsentement` dans `@diane/shared`.
  - Dans le lot final de `fusion.ts`, calculer le résumé à partir de l'ensemble des consentements (cible + pré-dossier, non révoqués, le plus récent prioritaire) et écrire `consentement` sur la cible.
  - Ajouter un test API.
- **Effort** : M.

#### Q-07 — Fusion : le foyer et les messages du pré-dossier sont perdus

- **Emplacement** :
  - `apps/api/src/routes/fusion.ts:130-137` (sont migrés : documents, consentements, évaluations, rendez-vous) ;
  - `apps/api/src/routes/portail.ts:301-303` (la pré-demande crée bien `foyer/*`).
- **Description** : `foyer/*` et `messages/*` restent sur le pré-dossier, passé à `refuse` et dissocié du compte. Les coordonnées plus récentes saisies par la personne ne sont pas non plus proposées à la réconciliation.
- **Scénario** : pré-demande déclarant 2 enfants à charge, puis fusion. L'onglet Foyer de la cible ne les contient pas, et le premier message de la personne est invisible pour l'équipe.
- **Impact** : perte de données saisies par le bénéficiaire.
- **Correctif** :
  - Ajouter `foyer` et `messages` aux sous-collections copiées (phase 2 de `fusion.ts`), sans champ `fusionDepuis`, ou avec ce champ autorisé dans les règles comme en Q-05.
  - Ajouter, dans `FusionPreDossier`, une étape de réconciliation identité/coordonnées (choisir, champ par champ, la valeur à garder).
- **Effort** : M.

#### Q-08 — L'équipe d'un dossier est réécrite en entier : une écriture concurrente peut redonner l'accès à une personne retirée

- **Emplacement** :
  - `apps/web/src/features/dossiers/fiche/donnees.ts:163-185` (`equipeIds: o.equipeIds`) ;
  - tableau recalculé depuis l'instantané local dans `fiche/SectionEquipe.tsx:135,207` ;
  - `pre-dossiers/actions.ts:32` utilise `arrayUnion`.
- **Description** : le tableau `equipeIds`, qui gouverne l'accès au dossier, est remplacé en bloc à partir d'un instantané potentiellement périmé (écran ouvert longtemps ou écriture hors ligne).
- **Scénario** :
  1. L'admin A retire X de l'équipe.
  2. B, hors ligne depuis le matin, change le référent ; son tableau, calculé avant le retrait, contient encore X.
  3. À la synchronisation, X est réintégré sans que personne ne s'en aperçoive.
- **Impact** : perte de mise à jour sur un champ de contrôle d'accès. *(Recoupe la sécurité ; signalé à l'audit de sécurité.)*
- **Correctif** :
  - Calculer `ajouts` et `retraits` par rapport à `dossier.equipeIds` au moment de l'ouverture.
  - Écrire `equipeIds: arrayUnion(...ajouts)` puis, dans un second `update` du même lot, `arrayRemove(...retraits)`. Les deux fonctionnent hors ligne, contrairement à une transaction.
  - Ajouter un test de logique.
- **Effort** : S.

#### Q-09 — Aucune sauvegarde ni procédure de reprise, alors que la documentation en annonce une

- **Emplacement** : `docs/DEPLOIEMENT.md:70-72` (« Prévoir un export périodique (Administration → Conformité) »). L'écran ne sert en réalité qu'**un dossier à la fois** (`apps/api/src/routes/admin-dossiers.ts` `GET …/export`). Aucun script de sauvegarde dans `scripts/`. Le dialogue d'effacement affiche « Aucune sauvegarde n'est conservée » (`DialogueEffacement.tsx:134`).
- **Description** : le plan Spark n'offre ni export géré ni restauration à un instant donné (PITR). Aucune copie de R2 n'existe.
- **Scénario** : suppression accidentelle par un script, compte de service compromis ou bogue de règles. Il n'y a aucun moyen de restaurer.
- **Impact** : perte définitive de dossiers sociaux.
- **Correctif** :
  - Écrire `scripts/sauvegarder.mjs` : compte de service, lecture paginée par `runQuery` de chaque collection et sous-collection, puis export NDJSON chiffré (AES-GCM, clé hors dépôt).
  - Copier R2 (`rclone sync` ou API S3 de R2).
  - Planifier hors du dépôt, par exemple avec un workflow GitHub Actions privé, une rétention de 30 jours et un secret.
  - Écrire `scripts/restaurer.mjs` et une procédure de restauration **testée** dans `DEPLOIEMENT.md`.
  - Coût en lectures : une sauvegarde complète coûte autant qu'un recalcul de statistiques (voir Q-01). La planifier une fois par semaine.
- **Effort** : M.

#### Q-10 — Bordures des champs de formulaire quasi invisibles (WCAG 1.4.11)

- **Emplacement** :
  - `apps/web/src/app/globals.css:99-100` (thème clair) et `:153-154` (thème sombre) ;
  - utilisations : `components/ui/input.tsx:10`, `textarea`, `select:35`, `checkbox:13`, `radio-group:22`, `switch:19`.
- **Description** : les champs ont un fond transparent, et leur seule délimitation est `--input`.
  - Contraste de `--input` : 1,47:1 sur le fond et 1,53:1 sur une carte en clair ; 1,71:1 et 1,76:1 en sombre. Le seuil exigé est 3:1.
  - `--border` : 1,29:1.
  - Les cases, les radios et l'interrupteur décoché sont dans le même cas.
- **Scénario** : intervenante en visite à domicile, tablette en plein jour. Elle ne distingue ni les champs à remplir ni l'état des cases.
- **Impact** : non-conformité AA sur tous les formulaires.
- **Correctif** :
  - Thème clair : `--input: oklch(0.62 0.015 85)`, soit environ 3,5:1 sur le fond, 3,6:1 sur une carte et 3,2:1 sur `muted`.
  - Thème sombre : `--input: oklch(1 0 0 / 38%)`, soit environ 3,5:1.
  - `--border` peut rester décoratif pour les cartes.
  - Faire une vérification visuelle.
- **Effort** : S.

#### Q-11 — Groupes de boutons radio et de bascules sans nom accessible (WCAG 1.3.1, 4.1.2)

- **Emplacement** :
  - `apps/web/src/components/ui/form.tsx` (`FormLabel` produit `<label htmlFor>` vers l'`id` posé par `FormControl` sur une `div`) ;
  - occurrences : `DialogueEvaluation.tsx:280`, `DialogueConsentement.tsx:238`, `notes/FormulaireNote.tsx:310,371`, `notes/SaisieRapideNote.tsx:90`, `taches/composants/FormulaireTache.tsx:128`, `plan/FormulaireObjectif.tsx:171`, `agenda/composants/GestionCreneaux.tsx:513`, `admin/pages/AriConfigPage.tsx:237`.
- **Description** : un `<label for>` ne peut pas étiqueter une `div` (`radiogroup` ou `group`). Ces groupes n'ont donc aucun nom.
- **Scénario** : utilisatrice de NVDA dans l'évaluation. Elle entend « 3, bouton radio, 3 sur 5 » pour chacun des 4 indicateurs, sans savoir lequel elle renseigne.
- **Impact** : formulaires d'évaluation, de note et de consentement inutilisables de façon fiable au lecteur d'écran.
- **Correctif** :
  - Dans `ui/form.tsx`, donner à `FormLabel` un `id={`${formItemId}-libelle`}` et ajouter `aria-labelledby={`${formItemId}-libelle`}` dans `FormControl`.
  - Autre solution : utiliser `<fieldset><legend>` pour ces groupes, comme dans `ChampsAttribution.tsx` et `preDemande/champs.tsx`.
- **Effort** : S.

#### Q-12 — Risque de dépassement de la limite CPU de 10 ms du Worker gratuit (à confirmer)

- **Emplacement** : `apps/api/src/planifie/quotidien.ts` (étapes enchaînées dans une seule invocation), `apps/api/src/statistiques/recalcul.ts`, route `POST /api/statistiques/recalculer`.
- **Description** : une seule invocation enchaîne plusieurs traitements lourds :
  - l'analyse du JSON REST d'environ 1 500 dossiers (inactivité) ;
  - jusqu'à 1 000 consentements ;
  - jusqu'à 2 000 dossiers (conservation) ;
  - environ 20 000 documents pour les statistiques ;
  - puis `calculerStatistiques` appelé pour le niveau global, pour chaque domaine et pour chaque intervenant.

  Plusieurs mégaoctets de JSON sont ainsi analysés : il est très probable que cela dépasse 10 ms de CPU. Le nombre de sous-requêtes (environ 20 à 27) respecte en revanche la limite de 50.
- **Scénario** : invocation interrompue (`exceededCpu`). Les étapes suivantes (conservation, purge des `limites`) ne s'exécutent jamais, et `etape()` ne capture pas ce type d'arrêt.
- **Impact** : tâches quotidiennes partiellement ou jamais exécutées, sans alerte.
- **Pour confirmer** :
  1. Charger environ 1 500 dossiers avec `scripts/donnees-demo.mjs`, sur un projet de test.
  2. Lancer `wrangler tail` sur le Worker déployé, ou consulter l'observabilité Workers (`cpuTime`, `outcome`) pendant l'exécution du cron `0 9 * * *`.
- **Correctif** :
  - Répartir les étapes sur des crons distincts (`"0 9 * * *"` alertes, `"30 9 * * *"` statistiques, `"0 10 * * *"` conservation et purge) en aiguillant sur `event.cron` dans `index.ts`.
  - Réduire les projections et appliquer Q-01.
  - Journaliser un bilan par étape.
- **Effort** : M.

### Moyen

#### Q-13 — Consentements expirés : la requête plafonnée à 1 000 cesse de traiter les nouveaux cas

- **Emplacement** : `apps/api/src/planifie/quotidien.ts:199-208`.
- **Description** : `consentement.expireLe < aujourd'hui`, `limit 1000`, tri croissant, sans filtre de statut. Les dossiers déjà `expire` ou `retire` occupent les 1 000 premières places. Le filtre est appliqué ensuite, en mémoire.
- **Scénario** : après 2 à 3 ans, plus de 1 000 dossiers clos ont un consentement échu. Les nouvelles expirations ne sont plus ni marquées ni notifiées, et la requête coûte 1 000 lectures par jour pour rien.
- **Impact** : alerte de consentement silencieusement perdue. L'interface recalcule toutefois le statut effectif à l'affichage, d'où la gravité Moyen.
- **Correctif** : ajouter `['consentement.statut','==','valide']` aux filtres, avec l'index composite `consentement.statut ASC, consentement.expireLe ASC` dans `firebase/firestore.indexes.json`.
- **Effort** : S.

#### Q-14 — Rendez-vous à pointer et fin de conservation : requêtes plafonnées, non filtrées, relues inutilement

- **Emplacement** : `apps/api/src/planifie/horaire.ts:77-85,162-165` ; `quotidien.ts:239-251`.
- **Description** : même défaut que Q-13 sur deux requêtes.
  - Rendez-vous passés : `fin ∈ [-7 j, -2 h]`, plafond 200, sans filtre de statut. Coût : jusqu'à 200 × 24 = 4 800 lectures par jour, et au-delà de 200 rendez-vous par semaine les plus récents ne sont signalés que tardivement.
  - Conservation : `conservationJusquau < aujourd'hui`, plafond 2 000, sans filtre de statut. Au-delà, les nouveaux dossiers échus ne sont plus signalés.
- **Correctif** :
  - Rendez-vous : `['statut','in',['planifie','confirme']]` + plage sur `fin`, tri décroissant, nouvel index `statut, fin`. Filtrer aussi `aVenir` par statut (l'index `statut, debut` existe).
  - Conservation : ajouter `['statut','in',['clos','archive']]` et un booléen `conservationSignalee` remis à zéro tous les 30 jours, ou trier par `alerteConservationLe`.
- **Effort** : S.

#### Q-15 — Rappels : courriels perdus ou renvoyés en boucle selon l'ordre envoi/commit

- **Emplacement** : `apps/api/src/planifie/horaire.ts:108` (`ids.slice(0, 100)`), `:118-132` (envoi), `:153-157` (marquage), commit unique en fin.
- **Description** : trois défauts.
  - Les courriels partent **avant** le commit final. Si le commit échoue (erreur 5xx, ou rendez-vous supprimé entre-temps qui fait échouer tout le lot par précondition), les mêmes courriels repartent à chaque heure.
  - Un résultat `echec` de Resend est tout de même marqué comme envoyé : il n'est jamais retenté.
  - Au-delà de 100 dossiers, les rendez-vous sont marqués comme rappelés sans courriel.
- **Correctif** :
  - Ne pousser `rappels.envoyes` que si `resultat.statut === 'envoye'`, ou si aucun courriel n'était attendu.
  - Commit par petits lots après chaque groupe d'envois.
  - Lire les adresses par tranches de 100 (`lireLot` répété) au lieu de `slice(0,100)`.
  - Ajouter des tests pour l'échec du fournisseur et l'échec du commit.
- **Effort** : M.

#### Q-16 — Aucun rappel pour les participants des rendez-vous collectifs

- **Emplacement** : `horaire.ts:73,106,117` (seul `dossierId` est lu, jamais `participantsDossierIds`).
- **Scénario** : atelier collectif de 8 participants : aucun d'eux n'est rappelé.
- **Correctif** : ajouter `participantsDossierIds` à la projection, réunir les identifiants de dossiers pour la lecture des adresses, envoyer un courriel par participant (dans la limite de `maxCourriels`) et marquer le seuil une fois le groupe traité.
- **Effort** : M.

#### Q-17 — « Délai moyen de prise en charge » biaisé vers 0

- **Emplacement** : `packages/shared/src/statistiques.ts:196-202` ; `apps/web/src/features/dossiers/creation/enregistrement.ts:12,20` (`ouvertLe: serverTimestamp()` dans le même lot que `creeLe`).
- **Description** : pour tout dossier créé par le personnel, `ouvertLe` est égal à `creeLe`, donc le délai vaut 0. Ces zéros entrent dans la moyenne.
- **Impact** : indicateur §5.3 trompeur dans les bilans aux bailleurs de fonds.
- **Correctif** :
  - Ne prendre dans l'échantillon que les dossiers `canal === 'portail'` (pré-demande → validation), ou ceux pour lesquels `ouvert - cree > 60 000 ms`.
  - Ou redéfinir le délai comme « création → premier rendez-vous réalisé ou première note ».
  - Mettre à jour le libellé (`statistiques/logique.ts:378`) et ajouter des tests.
- **Effort** : S (filtre) à M (redéfinition).

#### Q-18 — Le masquage des petits effectifs se contourne

- **Emplacement** : `apps/web/src/features/statistiques/logique.ts:305-311` (masquage cellule par cellule), ligne « Total » (vers la ligne 393), `:369-372` (délai par urgence masqué selon l'effectif global).
- **Description** :
  - Chaque cellule inférieure à 5 est masquée, mais le total reste publié. Une seule cellule masquée se retrouve donc par soustraction.
  - Le délai moyen d'un niveau d'urgence calculé sur un seul dossier est publié dès que l'échantillon global atteint 5.
- **Impact** : risque de réidentification dans des exports « anonymisés » (§5.3).
- **Correctif** :
  - Suppression complémentaire : si une seule cellule d'une ligne ou colonne est masquée, masquer aussi la plus petite cellule restante, ou le total.
  - Stocker `echantillonParUrgence` dans l'agrégat (`statistiques.ts`) et masquer par niveau.
  - Ajouter des tests.
- **Effort** : S.

#### Q-19 — Les exports annoncent « 12 mois glissants » alors que les totaux sont cumulés depuis l'origine

- **Emplacement** : `features/statistiques/composants/PanneauExports.tsx:64` ; `packages/shared/src/statistiques.ts:272-299` (seul `mensuel` couvre 12 mois), `:156` (`cleMois` en UTC).
- **Description** : les totaux suivants sont cumulés depuis la mise en service, et non sur 12 mois :
  - dossiers, orientations, rendez-vous ;
  - motifs de clôture et délais.

  De plus, les ouvertures du dernier soir du mois (heure de Toronto) sont comptées le mois suivant.
- **Impact** : rapports annuels faux ; aucun choix d'exercice possible.
- **Correctif** :
  - Corriger le libellé (« cumul depuis la mise en service, sauf tableau mensuel »), puis ajouter un paramètre d'exercice (`du`, `au`) à `calculerStatistiques` qui filtre les dates d'ouverture, de clôture et de rendez-vous.
  - Calculer `cleMois` dans `config/organisme.fuseauHoraire` (`Intl.DateTimeFormat` avec `timeZone`).
- **Effort** : S (libellé + fuseau) ; M (exercice).

#### Q-20 — Un dossier clos ou archivé reste modifiable

- **Emplacement** :
  - `features/dossiers/fiche/droits.ts:19-20` (`fige`, utilisé par les seuls onglets de `features/dossiers`) ;
  - onglets Notes, Plan, Orientations, Documents et Rendez-vous, qui ne le consultent pas ;
  - `firebase/firestore.rules:471-483` : seul le retour à `pre_dossier` est interdit. Restent possibles : `clos` sans `cloture`, `archive` sans `archiveLe`, `refuse` → `actif`, et toute écriture dans les sous-collections.
- **Scénario** : la boîte de confirmation annonce que « le dossier passera en lecture seule » (`ProcedureCloture.tsx:54`), et pourtant l'ajout d'une note ou d'une étape reste possible.
- **Correctif** :
  - Passer `fige` (ou un contexte `dossier.statut`) aux onglets des autres modules.
  - Ajouter `dossierOuvert(d)` (statut hors `clos`, `archive`, `refuse`) aux fonctions d'écriture des sous-collections dans les règles.
  - Dans `pilotageValide` : `n.statut=='clos' ⇒ 'cloture' in n` ; `n.statut=='archive' ⇒ a.statut=='clos'` ; pas de sortie de `refuse` hors API.
  - Ajouter les tests de règles correspondants.
- **Effort** : M.

#### Q-21 — Un créneau réservé en ligne reste bloqué si le personnel annule ou déplace le rendez-vous

- **Emplacement** : `features/agenda/donnees.ts:581-582,597-598` ; `firestore.rules:957-961` ; `apps/api/src/routes/portail.ts:636-640`.
- **Description** : seuls le bénéficiaire (`DELETE /reservations`) et l'effacement définitif libèrent un créneau. Le client du personnel ne peut ni modifier ni supprimer un créneau `reserve`.
- **Scénario** : le personnel annule un rendez-vous pris en ligne. Le créneau reste « réservé » pour toujours et n'est plus proposé.
- **Correctif** : créer une route `POST /api/creneaux/:id/liberer`, réservée au personnel rédacteur de l'agenda, qui remet le créneau à `libre` dans une transaction. L'appeler depuis `annulerRendezVous` et `modifierRendezVous` quand `creneauId` est présent et que le début change.
- **Effort** : M.

#### Q-22 — Pointage, inactivité, conservation : erreurs de tâches planifiées invisibles

- **Emplacement** : `apps/api/src/index.ts:28` (`ctx.waitUntil(...)`, sans `catch` journalisé), `quotidien.ts:92` (`console.error` seulement), `horaire.ts:65` (un échec de la requête « passés » annule aussi les rappels, car `Promise.all` n'isole pas les étapes).
- **Impact** : une tâche qui échoue chaque jour passe inaperçue.
- **Correctif** :
  - Isoler les deux requêtes horaires (`Promise.allSettled`).
  - Écrire un document `exploitation/derniereExecution_{tache}` contenant `{date, bilan, erreurs}` et l'afficher dans `/admin/securite`.
  - Ajouter une alerte (notification au super administrateur) si la dernière exécution réussie date de plus de 26 h.
- **Effort** : S/M.

#### Q-23 — Déploiement non reproductible et exploitation non outillée

- **Emplacement** : `docs/DEPLOIEMENT.md` §1-6.
- **Description** : la documentation ne couvre pas la création de l'infrastructure :
  - projet Firebase, Identity Platform + TOTP, région Firestore ;
  - bucket R2, compte de service ;
  - ordre d'exécution de `scripts/amorcer-superadmin.mjs` (indispensable : sans `config/portail`, les modules sont inactifs).

  Rien non plus sur :
  - la rotation des secrets Resend, Gemini et Anthropic ;
  - le retour arrière (`wrangler rollback`) ;
  - l'ordre de déploiement règles/Worker lors d'un changement de schéma ;
  - le comportement en cas de dépassement de quota (écritures hors ligne bloquées jusqu'à minuit, heure du Pacifique) ;
  - le quota Workers AI ;
  - une surveillance externe de `/api/sante`.
- **Correctif** : compléter `DEPLOIEMENT.md` avec une procédure pas à pas de création de l'infrastructure, une section « Exploitation » (supervision, quotas, rotation, retour arrière, mise à jour du service worker chez les clients) et une liste de contrôle de mise en production.
- **Effort** : M.

#### Q-24 — Croissance sans purge : audit, notifications, courriels, limites

- **Emplacement** : `apps/api/src/lib/audit.ts:32`, `lib/notifications.ts:21`, `courriel/index.ts:105`. Seul `limites` est purgé, et la purge est plafonnée à 400 par jour alors qu'Ari crée une clé par minute et par personne.
- **Estimation** : chaque ouverture de fiche est journalisée (`FicheDossierPage.tsx:148`). Pour 15 personnes, cela représente environ 750 entrées d'audit par jour, soit environ 270 000 par an et 300 à 400 Mo par an, alors que le palier offre 1 Gio. Les notifications non lues s'accumulent, et la cloche en relit jusqu'à 100 à chaque session.
- **Pour confirmer** : console Firebase → Usage → Storage après un mois d'exploitation.
- **Correctif** :
  - Ajouter une étape quotidienne (cron séparé, voir Q-12) qui supprime par lots de 400 :
    - les notifications lues de plus de 90 jours ;
    - les `courriels` de plus de 12 mois.
  - Mettre en place une boucle de reprise pour `limites`.
  - Pour l'audit : export annuel (voir Q-09), puis purge selon une politique de conservation à inscrire dans `config/securite`.
- **Effort** : M.

#### Q-25 — Valeurs par défaut de configuration divergentes entre le web, les règles et l'API

- **Emplacement** :
  - `apps/web/src/lib/auth/AuthProvider.tsx:218-223` (`configPublique.portail ?? CONFIG_DEFAUT.portail`, soit tous les modules actifs ; l'état « prêt » n'attend pas `config/portail`) ;
  - `packages/shared/src/permissions.ts:240-243` ;
  - `firebase/firestore.rules:105-107` (`portail().modules[m].actif == true` : un document absent vaut un refus) et `:173-175` (`securite()` : un document absent vaut une erreur, donc un refus) ;
  - `apps/api/src/lib/config.ts:116-122` (document absent = modules inactifs).
- **Scénario** :
  - À l'ouverture du portail, avant l'arrivée de `config/portail`, le bénéficiaire voit des requêtes lancées sur des modules fermés, d'où un éclair d'erreurs `permission-denied`.
  - Sur une installation non amorcée, l'intervenant hors équipe voit une liste de dossiers en erreur.
- **Correctif** :
  - Dans `AuthProvider`, ne passer à « prêt » qu'après le premier instantané de `config/portail`. Si le document est absent, utiliser des modules tous `false`, comme l'API.
  - Dans les règles : `function securite() { let s = get(...); return s == null ? {} : s.data; }` puis `securite().get('partageEquipeBase', true)`.
  - Ajouter un test émulateur « `config/securite` absent ».
- **Effort** : S/M.

#### Q-26 — Fenêtre d'édition de 24 h des notes : trois implémentations divergentes, horloge client, cas hors ligne

- **Emplacement** :
  - `firebase/firestore.rules:735` (`request.time < a.creeLe + 24h`, plus `ecrivain()`) ;
  - `packages/shared/src/permissions.ts:336-342` (`<=`, `creeLe == null` vaut vrai, pas de vérification du droit d'écriture actuel) ;
  - `features/notes/logique.ts:192-201` (`Date.now()`).
- **Table de vérité** :

  | Cas | `peut()` | Règles | Interface |
  | :-- | :-- | :-- | :-- |
  | Auteur retiré de l'équipe, note de moins de 24 h | vrai | faux | faux |
  | Exactement 24 h | vrai | faux | faux |
  | Horloge client en retard de 10 min, à 23 h 55 | — | refus | bouton affiché |
  | Note modifiée hors ligne à H+23, synchronisée à H+25 | — | refus | modification perdue (retour arrière du cache) |

- **Correctif** :
  - Dans `peut('note.ecrire', {note})`, exiger aussi le droit de création dans le dossier et utiliser `<`.
  - Remplacer `etatModification` par `peut(…, {maintenant})`.
  - Désactiver la modification lorsqu'il reste moins de 1 h ou que l'appareil est hors ligne.
  - Ajouter des tests aux bornes.
- **Effort** : M.

#### Q-27 — Portail : les pièces partagées deviennent invisibles quand le module « dépôt » est désactivé

- **Emplacement** :
  - `features/portail/pages/DocumentsPortailPage.tsx:46` (`AccesRefuse` si `!depotPieces.actif`) ;
  - `AccueilPortailPage.tsx:150` ;
  - `lib/navigation.ts:249`.

  À l'inverse, `firestore.rules:665` autorise la lecture des pièces `visiblePortail` sans condition de module (le test `plan-messages.test.ts:251` le confirme).
- **Scénario** : l'équipe partage une décision administrative alors que le dépôt est fermé. La personne ne peut pas la consulter.
- **Correctif** : n'exiger que `dossierId` pour la route et l'entrée de menu ; masquer seulement le formulaire de dépôt quand le module est fermé.
- **Effort** : S.

#### Q-28 — Détection de doublons : faux négatifs sur les cas les plus fréquents

- **Emplacement** :
  - `packages/shared/src/doublons.ts:60-62` (nom et prénom identiques, une date de naissance absente : +30 seulement, pour un seuil à 50, `:7`) ;
  - `apps/api/src/routes/portail.ts:174-213` (candidats cherchés sans jeton de date de naissance, contrairement au web `creation/doublons.ts:41`) ;
  - `portail.ts:214-232` (dossiers `refuse` non exclus).
- **Scénario** :
  - L'accueil a créé « Jean Dupont » sans date de naissance (saisie rapide). La pré-demande « Jean Dupont, 1980-01-01 » obtient un score de 30 : aucun signalement.
  - « Jean Dupond, 1980-01-01 », avec un autre téléphone, n'est jamais lu par l'API.
- **Correctif** :
  - Dans `doublons.ts`, si les noms sont identiques et qu'une des deux dates manque, compter +60 ; ne garder +30 que si les deux dates existent et diffèrent.
  - Dans `portail.ts`, ajouter `identite.dateNaissance` aux jetons `array-contains-any`, dans la limite de 10 valeurs, et exclure `statut == 'refuse'`.
  - Ajouter des tests.
- **Effort** : S.

#### Q-29 — Fusion d'un pré-dossier : refus et cibles mal gérés

- **Emplacement** : `apps/api/src/routes/fusion.ts:78` (la cible peut être `clos` ou `archive`) ; `features/dossiers/pre-dossiers/actions.ts:74` (le refus ne délie pas `utilisateurs/{uid}.dossierId`, d'où un conflit renvoyé par `portail.ts:239` à la soumission suivante).
- **Scénario** : pré-demande refusée pour « dossier incomplet ». La personne ne peut plus jamais redéposer.
- **Correctif** :
  - Exclure `clos` et `archive` des cibles, ou exiger une réouverture préalable.
  - Créer une route API `POST /api/portail/pre-dossiers/:id/refuser` qui délie le compte selon le motif (« incomplet » : délier ; « doublon » : conserver).
- **Effort** : S/M.
- *Sécurité (une ligne, transmise à l'audit de sécurité) : l'accueil peut fusionner vers n'importe quel dossier et ainsi lier un compte du portail à un tiers sans vérification d'identité (`permissions.ts:292` + `fusion.ts:66-70`).*

#### Q-30 — Niveaux d'urgence visibles par l'accueil et par l'admin « fiche administrative » (à arbitrer)

- **Emplacement** : `firestore.rules:502` (document dossier lu en entier) ; affichage dans `features/dossiers/liste/ListeDossiers.tsx:107-108,173`, `FicheDossierPage.tsx:237` et `FicheTerrain.tsx:109`.
- **Description** : `urgences.sante_psychosocial` et `urgenceGlobale` sont des champs du document de base. Le cahier interdit pourtant à l'accueil « tout accès aux évaluations » (§2.1) et à l'admin restreint « l'évaluation d'urgence » (§2.2).
- **Correctif** :
  - Décision métier d'abord.
  - Si l'interdiction est maintenue : déplacer `urgences` et `urgenceGlobale` dans `dossiers/{id}/interne/urgence` (lecture `sensible()`), ou ne garder sur la base qu'un booléen `prioritaire`.
  - À défaut, masquer côté interface pour ces profils (sans valeur de sécurité).
- **Effort** : M (modèle) ou S (masquage).

#### Q-31 — Test web intermittent identifié : `file-televersement.test.ts`

- **Emplacement** : `apps/web/src/lib/hors-ligne/file-televersement.test.ts:367-379` (« reprend quand la page redevient visible, plus après l'arrêt ») ; `file-televersement.ts:429-431` (`void rafraichir().then(() => viderFileTeleversement())`, non attendu).
- **Reproduction** : `npx vitest run` dans `apps/web`, 19 exécutions de la suite complète : 2 échecs (`expected "vi.fn()" to not be called`). 0 échec sur 32 exécutions du fichier seul.
- **Cause** : `rafraichir()` utilise le vrai WebCrypto, qui s'exécute hors du fil principal. `laisserFiler()` (20 tours de `setImmediate`) peut donc se terminer avant le vidage initial. Le test passe ensuite `reseau.onLine = true`, et le vidage initial, encore en attente, envoie le fichier. Ce n'est lié ni au fuseau horaire ni à la date : aucun test web n'en dépend.
- **Correctif** :
  - Faire renvoyer à `demarrerFileTeleversement()` la promesse du premier passage, et l'attendre dans les tests (`await mod.demarrerFileTeleversement()`).
  - Appliquer la même correction au test « vide la file au retour visible », fragile pour la même raison.
- **Effort** : S.

#### Q-32 — Erreurs de lecture affichées comme des listes vides

- **Emplacement** :
  - `features/portail/pages/AccueilPortailPage.tsx:198-257` (seul `chargement` est testé pour `rdv`, `plan.etapes` et `documents`) ;
  - `features/dossiers/fiche/evolutions.ts:107-175` (six `useCollection`, aucune `erreur` remontée) ;
  - `fiche/ProcedureCloture.tsx:36,92-104`.
- **Scénario** : en cas de requête refusée ou d'index manquant, l'écran affiche « Aucun rendez-vous prévu » ou « Aucun document à fournir ». Dans la clôture, une erreur sur les évaluations affiche « Il est recommandé de réaliser une évaluation finale », d'où un risque de doublon d'évaluation finale.
- **Correctif** : propager `erreur` (`useEvolutions` doit renvoyer `{…, erreur}`) et utiliser le composant `EtatListe` existant (`fiche/composants`), qui gère chargement, erreur et vide.
- **Effort** : S.

#### Q-33 — Lien d'appel faux quand le numéro comporte un poste

- **Emplacement** : `features/dossiers/fiche/composants.tsx:153` (`numero.replace(/[^\d+]/g, '')`) ; `pre-dossiers/SectionsPreDossier.tsx:116`. Le schéma accepte « poste » (`packages/shared/src/schemas.ts:107`).
- **Scénario** : « 514 555-1234 poste 22 » donne `tel:514555123422`. Depuis la fiche de terrain (contacts d'urgence, `FicheTerrain.tsx:128,160`), l'appel part vers un mauvais numéro.
- **Correctif** : déplacer `lienTelephone()` (`features/partenaires/logique.ts:107`, qui gère pause et poste) dans `@diane/shared` ou `lib/`, l'utiliser aux trois endroits et ajouter un test.
- **Effort** : S.

#### Q-34 — Croissance de l'audit : journalisation de consultation par ouverture de fiche

Traité avec Q-24, mais il faut noter l'arbitrage : la journalisation des consultations (§5.2) est la première source de croissance. Il est possible de dédupliquer par session : une entrée « lecture » par dossier, par personne et par jour, avec une clé `audit/{uid}_{dossierId}_{AAAAMMJJ}` en création seule.

- **Emplacement** : `features/dossiers/pages/FicheDossierPage.tsx:148`.
- **Correctif** : identifiant déterministe et création idempotente (`setDoc` refusé si le document existe déjà ; ajuster les règles `audit` en conséquence).
- **Effort** : S.

#### Q-35 — Divergence §5.1 : le cache hors ligne n'est pas chiffré, et la documentation renvoie à un fichier absent

- **Emplacement** : `apps/web/src/lib/firebase.ts:100` ; `docs/ARCHITECTURE.md:298` et `README.md:12` renvoient à `docs/SECURITE.md`, **qui n'existe pas**.
- **Description** : seule la file de téléversement est chiffrée (AES-GCM). Le cache Firestore (dossiers et notes) est en clair dans IndexedDB. Le cahier exige un « chiffrement local ».
- **Correctif** :
  - Rédiger `docs/SECURITE.md` : écart accepté, mesures compensatoires (chiffrement du disque exigé, verrouillage, purge à la déconnexion), dictée vocale transcrite par le fournisseur du navigateur.
  - Option : limiter le préchargement hors ligne aux fiches synthétiques.
  - *(La décision relève de l'audit de sécurité.)*
- **Effort** : S (documentation).

#### Q-36 — Effacement définitif : désactivation des comptes plafonnée à 5, erreurs avalées

- **Emplacement** : `apps/api/src/routes/admin-dossiers.ts:140-145` (`.slice(0, 5)`, `.catch(() => undefined)`).
- **Description** : les profils sont dissociés (`dossierId` supprimé) avant la désactivation des comptes Auth. Au-delà de 5 comptes, ou si la désactivation échoue, les comptes restent actifs et ne sont plus retrouvables à la reprise. L'audit indique pourtant « terminé ».
- **Correctif** : ne dissocier qu'après une désactivation réussie, traiter les comptes par lots sur plusieurs passes, compter les échecs et les inscrire dans le `details` de l'audit avec un statut « partiel ».
- **Effort** : S. *(Signalé à l'audit de sécurité.)*

#### Q-37 — Indicateurs de focus absents ou trop faibles (WCAG 2.4.7, 1.4.11)

- **Emplacement** :
  - `DialogueEvaluation.tsx:288-299` : l'échelle de 1 à 5 a un `RadioGroupItem` `sr-only` et un label qui ne réagit qu'à l'état coché, donc aucun focus visible ;
  - `ui/tabs.tsx:73` et `FicheDossierPage.tsx:286` : panneaux d'onglets focalisables avec `outline-none` ;
  - `VueGrille.tsx:84,162`, `VueMois.tsx:117,134`, `VueListe.tsx:52`, `taches/composants/CarteTache.tsx:37`, `orientations/OngletOrientations.tsx:63`, `partenaires/pages/PartenairesPage.tsx:190`, `SelecteurPartenaire.tsx:81` : halo `ring-ring/50` seul, soit 2,15:1.
- **Scénario** : un utilisateur clavier perd la position du focus dans l'agenda et dans l'échelle d'évaluation.
- **Correctif** :
  - Ajouter `has-focus-visible:ring-3 has-focus-visible:ring-ring` au label de l'échelle.
  - Remplacer `ring-ring/50` par `ring-ring` (5,5:1).
  - Retirer `outline-none` des panneaux d'onglets et ajouter `focus-visible:ring-3 focus-visible:ring-ring rounded-md`.
- **Effort** : S.

#### Q-38 — Contrastes de texte insuffisants (WCAG 1.4.3)

- **Emplacement** :
  - `ui/tabs.tsx:58` : onglet inactif `text-foreground/60` sur `muted`, 4,35:1 ;
  - `notes/CarteNote.tsx:106` : badge « Confidentielle », blanc sur `amber-600`, 3,19:1 en 12 px ;
  - `VueGrille`/`VueMois` : rendez-vous annulé à 70 % d'opacité, 3,36:1.
- **Correctif** :
  - Onglets : `text-foreground/70` ou `text-muted-foreground` (6,0:1 et 5,95:1).
  - Badge : `bg-amber-800 text-white` (7,1:1).
  - Rendez-vous annulé : `opacity-80` plus un barré.
- **Effort** : S.

#### Q-39 — Pas de titre de page par route (WCAG 2.4.2)

- **Emplacement** : `apps/web/src/app/layout.tsx:10-13` (`template: '%s · Diane'`). Aucun des 32 `page.tsx` n'exporte de `metadata`.
- **Scénario** : avec plusieurs onglets ouverts, tous s'appellent « Diane » ; l'historique du navigateur est inexploitable.
- **Correctif** :
  - Dans chaque `page.tsx` (composant serveur) : `export const metadata = { title: 'Dossiers' }`.
  - Pour la fiche et les autres pages à paramètres, mettre à jour `document.title` dans `EnTetePage` à partir du titre affiché (numéro de dossier, sans nom en clair).
- **Effort** : M.

#### Q-40 — Lignes de tableau focalisables sans rôle et doubles arrêts de tabulation (WCAG 4.1.2, 2.4.3)

- **Emplacement** : `components/commun/TableauDonnees.tsx:137-152,194` ; utilisé dans `ListeDossiers.tsx:71,164,253` (la ligne et le lien qu'elle contient sont tous deux focalisables), `UtilisateursPage.tsx:164` et `AuditPage.tsx:440`.
- **Correctif** :
  - Si la ligne contient un lien : `tabIndex={-1}` sur le `tr`, clic souris seulement.
  - Sinon : un vrai `<button>` ou `<Link>` dans la première cellule, étendu avec `after:absolute after:inset-0` et `relative` sur la ligne.
- **Effort** : M.

#### Q-41 — Cibles tactiles de l'agenda trop petites, contenu focalisé masqué par les barres fixes (WCAG 2.5.8, 2.4.11)

- **Emplacement** :
  - `VueMois.tsx:128-143` : environ 18 px de haut ;
  - `VueGrille.tsx:151` : `Math.max(durée,15) * 0.8`, soit 12 px pour 15 minutes ;
  - `coquille/CoquillePersonnel.tsx:129,151`, `CoquillePortail.tsx:81` et `ari/BulleAri.tsx:41` : éléments fixes qui recouvrent le contenu.
- **Correctif** :
  - `min-h-6` sur les rendez-vous, et `Math.max(…, 30)` dans la grille.
  - Dans `globals.css` : `html { scroll-padding-top: 4rem; scroll-padding-bottom: 8rem }`, et `5rem` en bas à partir de `md`.
- **Effort** : S.

#### Q-42 — Préavis de verrouillage pour inactivité trop bref (WCAG 2.2.1, à confirmer)

- **Emplacement** : `apps/web/src/lib/auth/VerrouillageInactivite.tsx:60` (toast d'une durée par défaut de 4 s ; activité détectée par `keydown` et les événements pointeur).
- **Scénario** : une personne qui lit une longue fiche au lecteur d'écran en mode navigation (les flèches sont interceptées par NVDA) est déconnectée sans avoir pu prolonger sa session.
- **Pour confirmer** : NVDA + Firefox, mode navigation, `verrouillageInactiviteMin` réduit à 2.
- **Correctif** : passer `duration: PREAVIS_MS`, ou mieux une `AlertDialog` avec le bouton « Rester connecté·e » focalisé.
- **Effort** : S.

#### Q-43 — CI : pas d'audit de dépendances, de couverture ni de test de bout en bout ; `--passWithNoTests`

- **Emplacement** : `.github/workflows/ci.yml` ; `apps/web/package.json` (`"test": "vitest run --passWithNoTests"`, `@playwright/test` présent mais inutilisé).
- **Description** : il n'y a :
  - ni `npm audit` ni Dependabot ;
  - ni mesure de couverture ;
  - ni parcours de bout en bout.

  Seuls 2 fichiers testent des composants (4 tests). Enfin, un motif d'inclusion cassé laisserait la CI au vert avec 0 test.
- **Correctif** :
  - Retirer `--passWithNoTests`.
  - Ajouter une étape `npm audit --omit=dev --audit-level=high` et un fichier `.github/dependabot.yml`.
  - Ajouter `vitest --coverage` avec des seuils sur `packages/shared` et `apps/api`.
  - Ajouter un parcours Playwright minimal sur émulateurs (connexion → fiche → note → portail), ou retirer la dépendance.
- **Effort** : M.

### Faible

| ID | Titre | Emplacement | Description, scénario et impact | Correctif | Effort |
| :-- | :-- | :-- | :-- | :-- | :-- |
| F-01 | Alerte d'échéance marquée « envoyée » sans destinataire | `apps/api/src/planifie/quotidien.ts:172-190` | Le marquage est hors du `if (dest && dossier)`. Une pièce d'un pré-dossier ou d'un dossier sans référent consomme son seuil sans aucune notification. | Ne marquer que si une notification est émise, ou se replier sur les profils habilités aux pré-dossiers. Exclure aussi les dossiers clos ou refusés (`:147-156`). | S |
| F-02 | Quota mensuel des pré-demandes non atomique | `apps/api/src/routes/portail.ts:246-253,376-381` | Des soumissions concurrentes dépassent le quota de quelques unités. | Lecture et incrément dans une transaction, ou précondition `majLe`. | S |
| F-03 | Fusion : traçabilité des champs d'identité non réconciliés | `apps/api/src/routes/fusion.ts` | Voir Q-07. Aucune trace des valeurs écartées. | Consigner dans l'audit les champs divergents. | S |
| F-04 | Échéances d'étapes et de tâches sans alerte | `quotidien.ts:1-13` ; `tableau-de-bord/calculs.ts:84` | Visibles seulement dans le tableau de bord (§4.3 « échéance imminente »). | Ajouter une étape quotidienne : groupe de collections `etapes` avec `echeance <= J+3` (l'index existe) et tâches. | M |
| F-05 | Pré-demande enregistrée « signature électronique » sans signature | `packages/shared/src/api.ts:324` ; `portail.ts:314-317` ; `schemas.ts:374-376` | Mode de consentement inexact. | Créer un mode « nom saisi en ligne », ou rendre la signature obligatoire selon la configuration. | S |
| F-06 | Plans « lecture seule » (admin niveau 1) : tout le plan est visible | `permissions.ts:350` ; `firestore.rules:748` | Le cahier prévoit les seules étapes logistiques partagées. | Filtrer par pôle ou par `responsableType == 'benevole'` si l'exigence est maintenue. | M |
| F-07 | Divergences ponctuelles entre `peut()` et les règles | `permissions.ts:416-420` (`tache.creer`, `pole == null` vaut vrai) ; `:266-267` (`modifierBase` de l'accueil inclut `domaines`, refusé par `rules:495`) ; `:383` (`agenda.lire` du bénéficiaire ignore `visiblePortail`) ; `FicheDossierPage.tsx:97` (onglet Notes masqué pour un membre du cercle hors équipe) ; `notes/SelecteurCercle.tsx:11` (admin `notes=0` sélectionnable) ; `lib/hors-ligne/prechargement.ts:150-163` (superadmin : notes incomplètes hors ligne) | Boutons ou onglets incohérents, ou capacité vraie refusée par les règles. Contournés aujourd'hui par des rustines locales (`taches/logique.ts:142-160`, `agenda/donnees.ts:433`). | Aligner `peut()` (contexte `tache.dossierId`, aspect `champs: 'fiche'`, `rendezVous.visiblePortail`). Calculer l'onglet Notes via `lectureNotes()`. Exposer `lectureNotes` dans `equipe/{uid}`. Écrire un **test de parité moteur ↔ règles** qui rejoue la table rôle × capacité dans l'émulateur. | M |
| F-08 | Orientation créée « Envoyée » avant la vérification du consentement | `features/orientations/donnees.ts:53-66` | Statistiques d'orientations gonflées. | Statut initial « en préparation ». | S |
| F-09 | Formats .doc et .xls refusés | `packages/shared/src/fichiers.ts:9-20` | §3.5 « documents bureautiques ». | Ajouter les types MIME et la signature OLE `D0 CF 11 E0`, ou documenter le refus. | S |
| F-10 | Export du droit d'accès incomplet | `apps/api/src/routes/admin-dossiers.ts:224-245` | Rendez-vous collectifs (`participantsDossierIds`) omis ; fichiers R2 listés mais non inclus. | Seconde requête `array-contains` ; archive ZIP des pièces. | S/M |
| F-11 | Synchronisation d'agenda externe limitée | `agenda/logique/ical.ts:72` | Export `.ics` ponctuel, sans abonnement. | Flux `webcal` signé par intervenant (route API à jeton révocable). | M |
| F-12 | Dates et fuseaux : écarts mineurs | `agenda/logique/calendrier.ts:160-161` (le jour du changement d'heure, un rendez-vous s'affiche une ligne trop haut) ; `tableau-de-bord/calculs.ts:15-18` (fuseau de l'appareil ; pas de rafraîchissement à minuit) ; `ari/contexte.ts:95` (`toISOString().slice(0,10)`, date UTC) ; `apps/api/src/ari/quota.ts:16` (jour UTC) | Décalages ponctuels. | Calculer à partir de `composantesDansFuseau()` / `dateCivileDansFuseau()` avec le fuseau de l'organisme ; minuterie de minuit. | S |
| F-13 | Ari : flux coupé considéré comme complet | `apps/web/src/features/ari/flux.ts:36-42` ; `useAri.ts:220-228` ; `apps/api/src/ari/routes.ts:178` | Sans événement `fin`, la réponse tronquée est présentée comme terminée. Le quota est décompté même si le fournisseur échoue. | Marquer `interrompu` en l'absence de `fin`. Rendre l'unité de quota en cas d'erreur du fournisseur. | S |
| F-14 | Liste des dossiers : pagination au coût quadratique, tri partiel | `features/dossiers/liste/useListeDossiers.ts:43` ; `planRequete.ts:131` | « Charger plus » relit tout (4 pages = 250 lectures). Les tris par nom ou numéro ne portent que sur la page chargée. | Pagination par curseur (`startAfter`) et `orderBy` côté serveur selon le tri. | M |
| F-15 | Logique dupliquée entre modules | CSV : `admin/logique/csv.ts:21` et `statistiques/logique.ts:457`. Téléchargement de Blob en 5 copies. Taille de fichier : `documents/logique/validation.ts:23` et `portail/logique/documents.ts:159`. Horodatage → ms en 4 copies. Deux `useMaintenant` aux signatures différentes. PDF jsPDF : `conformite/exportDossier.ts` et `statistiques/exports.ts`. | Une correction (par exemple l'anti-injection de formules CSV) risque de n'être faite qu'à un seul endroit. | Regrouper dans `lib/csv.ts`, `lib/telechargement.ts`, `lib/dates.ts`, `lib/pdf.ts`. | M |
| F-16 | Règle d'import entre modules non outillée | `apps/web/eslint.config.mjs` ; violation : `portail/pages/MessagesPortailPage.tsx:8` | La règle « un module n'importe que l'`index.ts` d'un autre » n'est vérifiée par rien. | `no-restricted-imports` sur `@/features/*/*`, avec des exceptions `pages/*` et `ari/branchements`. | S |
| F-17 | Code mort | `components/ui/{accordion,calendar,drawer,field,hover-card,pagination,scroll-area}.tsx` ; `@playwright/test` ; exports publics inutilisés (`taches`, `partenaires`, `orientations`, `admin`) | Poids de maintenance. | Supprimer, ou utiliser (`lienTelephone`, voir Q-33). | S |
| F-18 | Typographie française | Tout le code : 1 seule espace insécable U+00A0 ; 409 « « » suivis d'une espace ordinaire ; 25 apostrophes droites dans `packages/shared/src/constantes.ts`, dont le texte du consentement (879-894) | Ponctuation isolée en début de ligne sur mobile ; apostrophes mêlées. | Choisir une convention (l'OQLF, pour fr-CA, ne met pas d'espace avant `? ! ;`). Faire une passe de codemod et ajouter un contrôle grep en CI. | M |
| F-19 | Écriture inclusive incohérente | Point médian dominant (165 occurrences) ; mais « tous les intervenants » (`SecuritePage.tsx:206`), « File active par intervenant » (`StatistiquesPage.tsx:321`), doublets (« Tuteur ou tutrice ») ; environ 60 « (s) » alors que `pluriel()` existe (`AccueilPortailPage.tsx:32`) | Incohérence éditoriale. | Guide de rédaction d'une page (point médian ou formulation épicène) ; `pluriel()` déplacé dans `lib/`. | S |
| F-20 | Formats et messages | `components/ui/chart.tsx:222` (`toLocaleString()` sans locale : « 2.5 » sur un navigateur anglais) ; `lib/firestore/erreurs.ts:42` (tout `failed-precondition` traduit en « index manquant ») | Messages trompeurs. | `'fr-CA'` ; distinguer selon le texte du message (persistance multi-onglets). | S |
| F-21 | Pré-cache du service worker de 6,7 Mo, identique pour tous les rôles | `apps/web/scripts/generer-sw.mjs:28-29` | 228 URL (82 JS = 4,8 Mo, RSC `__next.*.txt` non exclus). Un bénéficiaire télécharge l'application du personnel. | Pré-cacher la coquille ; `StaleWhileRevalidate` sur `_next/static` ; exclure `**/__next.*.txt`. | M |
| F-22 | Accessibilité, finitions | `aria-required` absent malgré 22 astérisques (seuls `ChampsDossier.tsx` et `preDemande/champs.tsx` le posent) ; `VueMois.tsx:152` et `VueGrille.tsx:82` (nom accessible différent du texte visible, 2.5.3) ; `agenda/composants/presentation.tsx:21` (catégorie indiquée par la seule couleur, 1.4.1) ; `CoquillePersonnel.tsx:60` (`aria-label` sur une `div`, pastille hors du lien) ; `:173` (bouton Menu sans `aria-expanded`) ; `--chart-2` à 2,53:1 ; `ui/form.tsx` (`aria-describedby` vers un élément absent) | Gêne ponctuelle pour les technologies d'assistance. | Prop `obligatoire` dans `fiche/champs.tsx` ; nom accessible commençant par le texte visible ; légende des catégories ; `sr-only` dans le lien ; `aria-haspopup`/`aria-expanded` ; `--chart-2: oklch(0.6 0.13 75)` ; `aria-describedby` conditionnel. | M |

*Documentation (rattachée à F-23, Faible, effort S) :*
- `ARCHITECTURE.md` §5 omet `POST /api/portail/fusion` ;
- §4 omet `alerteInactiviteLe`, `alerteConservationLe`, `rappels.pointageSignale` et la collection `limites` ;
- §1 et §5 ne mentionnent pas `COURRIEL_EXPEDITEUR`, pourtant requis avec `RESEND_API_KEY` (`apps/api/src/courriel/index.ts:83`) ;
- la matrice §3.2 ne décrit pas les restrictions réelles (`taches` limitées aux pôles, `rendezVous` filtrés par `visiblePortail` pour le bénéficiaire, droit d'écriture exigé pour modifier une note) ;
- `DEPLOIEMENT.md` §3 donne `wrangler secret put` sans `cd apps/api` ;
- `.dev.vars.example` ne contient pas les hôtes d'émulateur ni `COURRIEL_EXPEDITEUR` ;
- `firebase/README.md:15` ne cite que l'émulateur Firestore, alors que le script lance aussi `auth`.

### Trous de couverture de tests prioritaires

1. **Tâches planifiées** :
   - rendez-vous sans compte portail (Q-02) ;
   - déplacement et renouvellement (Q-03) ;
   - plafonds atteints (Q-13, Q-14) ;
   - échec du fournisseur de courriel ou du commit (Q-15) ;
   - troncature des statistiques (Q-01).
2. **Parité moteur ↔ règles** : génération de la table rôle × capacité × contexte avec `peut()` et rejeu dans l'émulateur. Ce test aurait détecté Q-25, F-07 et Q-27.
3. **Règles** :
   - mise à jour d'une pièce ou d'une évaluation fusionnée (Q-05) ;
   - transitions de statut et gel des dossiers clos (Q-20) ;
   - configuration absente (Q-25) ;
   - admin sans champ `permissions`.
4. **Couches d'accès aux données web** (aucun test) :
   - `dossiers/fiche/donnees.ts` (`enregistrerEquipe`, `rouvrirDossier`) ;
   - `agenda/donnees.ts` ;
   - `documents/donnees.ts` ;
   - `pre-dossiers/actions.ts` ;
   - `lib/hors-ligne/{ecritures,prechargement}.ts` ;
   - `lib/auth/session.ts` (purge).
5. **API** :
   - `routes/fusion.ts` (3 tests seulement) ;
   - effacement (reprise, comptes multiples) ;
   - `routes/statistiques.ts` ;
   - `courriel/gabarits.ts` (échappement, dates).
6. **Composants** : états vide, erreur et accès refusé des pages et onglets (Q-32).

## 4. Points forts

- **Discipline technique.**
  - TypeScript strict, sans aucun `any`, `@ts-ignore` ni `catch {}` vide.
  - Lint, types et Prettier verts.
  - 804 tests unitaires, dont les tests d'API sur un simulateur Firestore plutôt que des maquettes.
  - Tests des règles dans un job de CI séparé.
- **Contrôle d'accès cohérent** sur les parcours principaux, vérifié rôle par rôle (accueil, admin restreint, coordination, intervenant hors équipe, bénévole, bénéficiaire).
  - Les requêtes de liste portent les filtres exigés par les règles.
  - Les index nécessaires existent.
  - Pas de N+1 sur les écrans principaux, et les écouteurs sont bien désabonnés.
- **Conception hors ligne soignée.**
  - File de téléversement chiffrée (AES-GCM non extractible), verrou entre onglets (`navigator.locks`).
  - Réenvoi idempotent.
  - Avertissement avant la purge à la déconnexion.
- **Accessibilité de base solide.**
  - `lang="fr-CA"`, lien d'évitement, focus placé sur le `h1` à chaque navigation, `prefers-reduced-motion` respecté.
  - Calendrier en grille ARIA navigable au clavier ; graphiques doublés d'un tableau.
  - Signature avec alternatives (papier, verbal) ; cibles tactiles de 44 px.
  - Erreurs annoncées en `role="alert"`.
- **Contenu entièrement en français**, avec des messages d'erreur Firebase et API traduits et aucun code brut affiché.
- **Transactions correctes** pour la réservation de créneaux (deux bénéficiaires sur le même créneau) ; compteurs API atomiques.

## 5. Les 15 correctifs à faire en premier

| Rang | Constat | Pourquoi d'abord | Effort |
| :-- | :-- | :-- | :-- |
| 1 | Q-01 — Statistiques par agrégations, bornées, recalcul manuel limité | Évite une interruption de service quotidienne probable | L |
| 2 | Q-02 — Rappels sans compte portail | Fonction phare du §4.3, correctif d'une ligne | S |
| 3 | Q-09 — Sauvegarde Firestore + R2 et restauration testée | Aucune reprise possible aujourd'hui | M |
| 4 | Q-05 — Clés `fusionDepuis` et `autoEvaluation` dans les règles | Pièces et évaluations bloquées dès la première fusion | S |
| 5 | Q-08 — `equipeIds` en `arrayUnion`/`arrayRemove` | Champ de contrôle d'accès exposé aux écritures concurrentes | S |
| 6 | Q-03 — Rappels et alertes rattachés à leur échéance | Rappels perdus après report ou renouvellement | S/M |
| 7 | Q-04 — Historiser la clôture avant réouverture | Perte de données d'accompagnement | M |
| 8 | Q-06 + Q-07 — Fusion : consentement recalculé, foyer et messages copiés | Respect du consentement ; perte de données | M |
| 9 | Q-12 + Q-22 — Crons séparés, bilan d'exécution, alerte | Rend visibles les échecs des tâches planifiées | M |
| 10 | Q-10 + Q-11 — `--input` contrasté ; `aria-labelledby` dans `ui/form.tsx` | Deux correctifs globaux qui règlent l'essentiel de l'accessibilité des formulaires | S |
| 11 | Q-13 + Q-14 — Filtres de statut sur les requêtes plafonnées | Alertes perdues à terme ; environ 6 000 lectures par jour économisées | S |
| 12 | Q-17 + Q-18 + Q-19 — Délai, masquage complémentaire, période des exports | Exactitude des bilans remis aux bailleurs de fonds | S/M |
| 13 | Q-20 — Gel des dossiers clos (interface + règles) | Intégrité des dossiers archivés | M |
| 14 | Q-31 + Q-43 — Test intermittent corrigé ; CI (audit npm, couverture, sans `--passWithNoTests`) | Fiabilité de la CI avant la vague de correctifs | S/M |
| 15 | Q-15 + Q-21 — Fiabilité des rappels (échec, commit) et libération des créneaux | Rappels en double ou perdus ; créneaux bloqués | M |
