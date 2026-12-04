# Diane — Sécurité : modèle de menaces, mesures, limites et consignes d'exploitation

> Document de référence pour l'organisme qui exploite Diane et pour les personnes qui y contribuent.
> Il décrit ce que l'application protège, comment, et **ce qu'elle ne protège pas**. Il complète
> [`ARCHITECTURE.md`](ARCHITECTURE.md) (contrat technique), [`DEPLOIEMENT.md`](DEPLOIEMENT.md) (exploitation)
> et [`VIE-PRIVEE.md`](VIE-PRIVEE.md) (renseignements personnels, Loi 25 / LPRPDE).
> Constats détaillés et état de leur correction : [`audits/AUDIT-SECURITE.md`](audits/AUDIT-SECURITE.md)
> (préfixe `S-`) et [`audits/AUDIT-QUALITE.md`](audits/AUDIT-QUALITE.md) (préfixe `Q-`).
> Signaler une vulnérabilité : voir [`SECURITY.md`](../SECURITY.md) (jamais par un ticket public).

## 1. Ce qu'on protège, contre qui

Diane contient des **dossiers sociaux** : identité, coordonnées, situation familiale, santé et soutien
psychosocial, notes d'intervention, pièces justificatives, rendez-vous et lieux. Pour une partie des personnes
accompagnées (violence conjugale, itinérance, protection de la jeunesse), **la divulgation d'une adresse ou
d'un horaire de rendez-vous peut mettre une vie en danger**. Ce risque prime sur tous les autres.

| Acteur | Capacités supposées | Ce qu'il cherche |
| :-- | :-- | :-- |
| Personne anonyme sur Internet | Routes publiques, clé API web Firebase (publique par conception) | Inscription abusive, déni de service sur les quotas, énumération de comptes |
| **Agresseur d'une personne accompagnée** (menace principale) | Connaît le nom, la date de naissance, parfois le courriel de la victime ; peut créer un compte au portail si l'auto-inscription est ouverte | Localiser la personne : rendez-vous, adresse, lieux, intervenant |
| Bénéficiaire malveillant | Compte authentifié au portail | Lire d'autres dossiers, usurper un membre du personnel dans la messagerie |
| Bénévole curieux ou compromis | Rôle du personnel le plus faible (aucun dossier) | Accéder à des dossiers par des chemins détournés |
| Personnel (accueil, intervenant, admin) | Accès légitime étendu | Dépasser son besoin d'en connaître ; prendre le contrôle d'un compte de bénéficiaire |
| Appareil perdu ou volé | Accès physique à un navigateur ayant servi à une session | Lire le cache hors ligne |
| Fournisseurs (Google/Firebase, Cloudflare, Resend, fournisseurs d'IA) | Traitent les données pour l'organisme | Réutilisation, accès par une autorité étrangère, incident chez le fournisseur |

Hors de portée de l'application : poste de travail compromis par un logiciel malveillant, personne qui
regarde l'écran, compte Google ou Cloudflare de l'organisme compromis (voir § 4.1).

## 2. Mesures en place

### 2.1 Authentification

- Firebase Authentication avec Identity Platform : courriel + mot de passe, politique de mot de passe
  (12 caractères minimum, majuscule, minuscule, chiffre), protection contre l'énumération des courriels,
  **inscription côté client désactivée** (tout compte est créé par l'API).
- **Second facteur TOTP obligatoire pour tout le personnel**, vérifié à la fois par les règles Firestore et par
  l'API (`firebase.sign_in_second_factor == 'totp'`). Réglage `config/securite.mfaObligatoire` : ne le
  désactiver que pour une démonstration, jamais avec des données réelles.
- Rôle porté par une revendication (*custom claim*) posée par l'API **et** par le profil `utilisateurs/{uid}` ;
  les deux doivent concorder. La désactivation d'un compte est immédiate (le profil est relu à chaque requête).
- Jetons vérifiés par l'API : RS256 contre le JWKS de Google, `iss`, `aud`, `auth_time`.
- Verrouillage de session après inactivité (`verrouillageInactiviteMin`, 30 min par défaut) ; purge du cache
  local à la déconnexion.

Points faibles connus (audit) : enrôlement du second facteur « au premier usage » d'un compte neuf ou
réinitialisé (S-10) ; jeton encore accepté par l'API jusqu'à une heure après une réinitialisation du facteur
(S-10) ; lien de définition du mot de passe remis au personnel quand aucun courriel n'est envoyé (S-09).

### 2.2 Contrôle d'accès

- **Les règles Firestore sont la frontière de sécurité** : refus par défaut, matrice d'accès
  (`ARCHITECTURE.md` § 3.2), validation des champs, journal d'audit non modifiable. Plus de 180 tests sur
  émulateur, exécutés en CI. L'interface n'est pas une frontière : elle ne fait qu'afficher ce que `peut()`
  autorise.
- L'API (Worker) revérifie chaque droit avec le moteur partagé `peut()` et relit les métadonnées d'un fichier
  **avec le jeton de l'appelant** avant de le servir.
- Le bénévole n'accède à aucun dossier ; les notes confidentielles ne sont lues que par leur cercle.

L'audit a relevé des chemins de liaison inter-dossiers (S-01 à S-03, S-07, S-08) dont les correctifs relèvent
de la vague 6 : consulter le rapport et l'historique du dépôt pour savoir lesquels sont corrigés dans la
version déployée. **Tant que les correctifs de la troisième relecture (T-01 à T-08, voir `audits/SUIVI.md`) n'ont pas été relus par un
tiers et que le scénario T-02 n'a pas été rejoué sur un projet Firebase d'essai, laisser le module `autoInscription`
désactivé** (bascule réservée au super administrateur). Pour un dossier venu du portail, l'adresse courriel de la
fiche a été saisie par l'auteur de la pré-demande : le portail n'y est ouvert qu'après confirmation de cette adresse
avec la personne elle-même (en personne, ou à un numéro connu par une autre voie), enregistrée dans la fiche.

### 2.3 API, fichiers, navigateur

- API sur la même origine que l'application (`/api/*`), sans CORS ; entrées validées par zod ; erreurs sans
  détail interne ; `Cache-Control: no-store`.
- Fichiers (R2) : jamais d'accès direct au seau ; 15 Mo maximum, vérification des octets magiques, aucun
  HTML/SVG ; réponses `Content-Disposition` sûres, `nosniff`, CSP `sandbox` ; chiffrement au repos assuré par R2.
- Pages : CSP à nonce renouvelé à chaque requête (`strict-dynamic`), HSTS, `X-Frame-Options: DENY`, COOP,
  `Referrer-Policy: no-referrer`, `Permissions-Policy`. Service worker sans cache d'exécution, `/api` exclu.
- Exports CSV protégés contre l'injection de formules ; texte de recherche jamais placé dans l'URL.
- Limitation de débit par compteurs Firestore (clés hachées par HMAC) ; liaison Workers `LIMITE_RAFALE`
  facultative (commentée dans `wrangler.jsonc`, voir S-04).

### 2.4 Journal d'audit

- Création seule, jamais modifié ni supprimé (règles). Les actions passant par l'API (fichiers, comptes,
  permissions, configuration, Ari, effacement) sont journalisées côté serveur (`source: 'serveur'`).
- Limites : les consultations sont journalisées « au mieux » par le client ; un client peut forger des
  entrées `source: 'client'` à son nom (S-05). En cas d'enquête, accorder plus de poids aux entrées serveur.

### 2.5 Ari (assistante IA)

Désactivée par défaut (`config/ari.actif: false`), activable par audience par le super administrateur.
Détail de ce qui est transmis, à qui, et de ce qui n'est **pas** masqué : [`VIE-PRIVEE.md` § 5](VIE-PRIVEE.md#5-ari--ce-qui-est-envoyé-à-qui-et-ce-qui-ne-lest-pas).
En résumé : aucune écriture automatique, aucun outil, aucune conversation conservée côté serveur, audit sans
contenu, quota journalier, contenu de dossier balisé comme non fiable, réponse rendue en Markdown sans HTML
(les liens restent actifs : S-34).

### 2.6 Chaîne d'approvisionnement

- Dépôt public sans secret (vérifié par l'audit) ; secrets uniquement comme secrets chiffrés du Worker.
- CI à permissions minimales (`contents: read`), sans `pull_request_target`, actions épinglées par empreinte de
  commit, audit `npm audit --omit=dev` bloquant au-delà de l'avis accepté S-23, Dependabot hebdomadaire.
- Compte de service de l'API limité à `datastore.user` et `firebaseauth.admin`.

## 3. Limites connues — à lire avant toute mise en service

1. **Le cache hors ligne n'est pas chiffré.** Le SDK Firestore conserve les dossiers et notes consultés dans
   IndexedDB, en clair (Q-35, S-14). Seule la file de téléversement est chiffrée (AES-GCM), et sa clé réside
   dans le même profil de navigateur. Le verrouillage pour inactivité masque l'écran sans purger le cache et,
   dans la version auditée, ne se déclenche pas hors ligne. Conséquences **obligatoires** :
   - chiffrement intégral du disque de tout appareil utilisé (BitLocker, FileVault, chiffrement Android/iOS) ;
   - verrouillage automatique de la session du système d'exploitation (5 minutes au plus) ;
   - jamais de session Diane sur un poste partagé ou personnel non géré ; se **déconnecter** (pas seulement
     fermer l'onglet) en fin de journée, ce qui purge le cache.
2. **Palier gratuit.** Quotas faciles à épuiser par un tiers (S-04 : 20 000 écritures par jour) ou par
   l'application elle-même (Q-01 : recalcul des statistiques). Pas de sauvegarde gérée ni de restauration à un
   instant donné : la seule reprise possible est la sauvegarde manuelle ([`DEPLOIEMENT.md` § 8](DEPLOIEMENT.md#8-sauvegarde-et-reprise)).
3. **Données hors du Québec et du Canada.** Firestore est à Montréal, mais l'authentification est traitée aux
   États-Unis, le Worker s'exécute dans le monde entier, R2 n'offre pas de garantie canadienne, et le courriel
   et l'IA externe sont américains. Détail et obligations : [`VIE-PRIVEE.md` § 2](VIE-PRIVEE.md#2-où-sont-traitées-les-données).
4. **Confiance envers le personnel.** Superadmin et intervenants ont un accès étendu par conception. Le journal
   d'audit côté client n'a pas de valeur probante absolue (S-05). Atténuations : comptes nominatifs, revue
   trimestrielle des accès, principe du moindre privilège dans les permissions granulaires.
5. **Texte libre.** Notes, messages, consignes de tâches et titres ne sont pas analysés : rien n'empêche d'y
   écrire une donnée sensible qui sera ensuite visible plus largement que prévu, ou transmise à Ari.
6. **Dictée vocale.** Elle utilise la reconnaissance vocale du navigateur ; selon le navigateur (Chrome, Edge),
   l'audio est transcrit par les serveurs du fournisseur du navigateur. À désactiver par consigne pour les
   entretiens sensibles si l'EFVP le juge nécessaire.
7. **Domaine `workers.dev`** partagé tant qu'aucun domaine propre n'est configuré (S-32).
8. **Rappels par courriel** : dans la version auditée, ils ne respectent pas `preferenceContact` et peuvent
   contenir le lieu (S-15). Ne pas activer l'envoi de courriels (`RESEND_API_KEY`) avant la correction de S-15
   si des personnes à risque sont suivies.

## 4. Consignes d'exploitation

### 4.1 Comptes d'infrastructure

- Comptes Google (Firebase/Google Cloud), Cloudflare, GitHub et Resend : **double authentification** sur chacun,
  au moins **deux** propriétaires nommés (jamais un compte partagé), adresses de récupération à jour.
- Revue semestrielle des membres des projets Google Cloud et Cloudflare ; retrait immédiat des départs.
- Clé API web Firebase : publique par conception, mais **restreinte** (référents HTTP, API autorisées) — voir la
  liste de contrôle de mise en production, [`DEPLOIEMENT.md` § 10](DEPLOIEMENT.md#10-liste-de-contrôle-de-mise-en-production).

### 4.2 Appareils

| Exigence | Pourquoi |
| :-- | :-- |
| Disque chiffré, verrouillage automatique ≤ 5 min, mot de passe ou NIP de session | Cache hors ligne en clair (§ 3, point 1) |
| Système et navigateur à jour (mises à jour automatiques) | Le navigateur est la frontière d'exécution |
| Profil de navigateur dédié au travail, sans extension non approuvée | Une extension peut lire les pages |
| Pas de synchronisation des mots de passe vers un compte personnel | Séparation vie privée / travail |
| Appareil perdu ou volé : le signaler **le jour même** | Voir § 4.4 |

### 4.3 Arrivée et départ d'un membre du personnel

- **Arrivée** : compte créé par le super administrateur (*Administration → Utilisateurs*), rôle et permissions
  minimaux, inscription du TOTP à la première connexion, lecture de ce document et de la politique d'usage.
- **Départ** (le jour même) :
  1. *Administration → Utilisateurs* : désactiver le compte (effet immédiat : jetons révoqués, profil inactif) ;
  2. réaffecter ses dossiers (référent, équipes) et ses tâches ; vérifier qu'il ne reste pas dans le `cercle`
     de notes confidentielles (S-08) ;
  3. récupérer les appareils de l'organisme ; si un appareil personnel a servi, demander la déconnexion et la
     suppression des données du site dans le navigateur ;
  4. s'il avait un accès d'infrastructure (Google Cloud, Cloudflare, GitHub) : le retirer et **faire tourner**
     les secrets auxquels il a pu accéder (§ 4.5).

### 4.4 Appareil perdu ou volé

1. Désactiver immédiatement le compte de la personne (ou réinitialiser son second facteur et son mot de passe,
   puis le réactiver une fois l'appareil remplacé).
2. Évaluer ce qui était dans le cache : dossiers consultés ou marqués « disponibles hors ligne ».
3. Si l'appareil n'était pas chiffré, ou était déverrouillé : traiter comme un **incident de confidentialité**
   (§ 4.6).

### 4.5 Rotation des secrets

| Secret | Où | Rotation | Procédure |
| :-- | :-- | :-- | :-- |
| Clé du compte de service (`FIREBASE_SERVICE_ACCOUNT`) | Secret du Worker | Annuelle, et à tout départ d'une personne y ayant eu accès | `DEPLOIEMENT.md` § 4 : nouvelle clé, `wrangler secret put`, vérification, suppression de l'ancienne |
| `RESEND_API_KEY`, `GEMINI_API_KEY`, `ANTHROPIC_API_KEY` | Secrets du Worker | Annuelle, ou dès soupçon | Créer la nouvelle clé chez le fournisseur, `wrangler secret put`, révoquer l'ancienne |
| Phrase secrète des sauvegardes (`DIANE_SAUVEGARDE_PHRASE`) | Gestionnaire de mots de passe de l'organisme (deux détenteurs) | À tout départ d'un détenteur | Nouvelle phrase pour les sauvegardes suivantes ; conserver l'ancienne tant que des sauvegardes chiffrées avec elle sont conservées |
| Jeton Cloudflare / session `wrangler` | Poste de l'exploitant | Durée de vie courte ; révoquer au départ | Tableau de bord Cloudflare → jetons d'API |

Ne jamais coller un secret dans un ticket, un courriel, un clavardage ou un fichier du dépôt.

### 4.6 Incident de confidentialité

Définition (Loi 25, art. 3.6) : accès, utilisation ou communication non autorisés, perte, ou toute atteinte à
la protection d'un renseignement personnel. **Tout incident est consigné, même sans risque de préjudice.**

1. **Contenir** : désactiver les comptes concernés, faire tourner les secrets exposés, retirer un accès, mettre
   le module en cause hors service (*Administration → Portail*), au besoin couper le Worker (`wrangler rollback`
   ou désactivation de la route).
2. **Conserver les traces** : exporter le journal d'audit pertinent (*Administration → Audit*), les journaux du
   Worker (`DEPLOIEMENT.md` § 9) ; ne rien effacer.
3. **Évaluer le risque de préjudice sérieux** (sensibilité, conséquences, probabilité d'utilisation
   malveillante) avec la personne responsable de la protection des renseignements personnels.
4. **Aviser** si le risque est sérieux : la Commission d'accès à l'information (Québec) et les personnes
   concernées, avec diligence ; pour une organisation assujettie à la LPRPDE, le Commissariat à la protection de
   la vie privée du Canada. Les personnes à risque (violence) doivent être jointes par un canal sûr, après
   avis de l'intervenant·e.
5. **Consigner** dans le registre des incidents (modèle CSV : *Administration → Conformité → Registre des
   incidents de confidentialité*) : date, description, renseignements visés, nombre de personnes, évaluation du
   risque, avis donnés, mesures prises. Conserver le registre (au moins 5 ans recommandés).
6. **Corriger et apprendre** : correctif, test de non-régression, mise à jour de ce document.

### 4.7 Revue périodique

| Fréquence | Action |
| :-- | :-- |
| Hebdomadaire | Sauvegarde chiffrée et contrôle des tâches planifiées (`DEPLOIEMENT.md` § 8 et § 9) |
| Mensuelle | Lecture des alertes de quota ; demandes Dependabot traitées |
| Trimestrielle | Revue des comptes actifs et des permissions ; test de restauration à blanc |
| Annuelle | Rotation des secrets ; restauration complète dans un projet de test ; mise à jour de l'EFVP et de ce document |

## 5. Signaler une vulnérabilité

Voir [`SECURITY.md`](../SECURITY.md) : avis de sécurité privés de GitHub, jamais de ticket public.
