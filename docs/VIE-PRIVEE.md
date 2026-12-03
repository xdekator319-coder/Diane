# Diane — Vie privée : sous-traitants, registre, conservation, droits, gabarit d'EFVP

> **Ce document n'est pas un avis juridique.** Il décrit le fonctionnement technique de Diane et propose des
> gabarits pour aider l'organisme à remplir ses obligations. Les références visent la *Loi sur la protection
> des renseignements personnels dans le secteur privé* du Québec, modifiée par la Loi 25 (« Loi privé »), et,
> lorsqu'elle s'applique, la LPRPDE fédérale. Le régime applicable dépend de la nature de l'organisme et de ses
> activités : faites valider vos choix par une personne compétente (juriste, responsable de la protection des
> renseignements personnels).
>
> Sécurité technique et limites : [`SECURITE.md`](SECURITE.md). Constats d'audit :
> [`audits/AUDIT-SECURITE.md`](audits/AUDIT-SECURITE.md) (S-11 à S-15, S-24, S-29).

## 1. Rôles

- **L'organisme** qui exploite Diane est responsable des renseignements personnels qu'il y consigne. Sa
  personne ayant la plus haute autorité est, par défaut, responsable de leur protection (Loi privé, art. 3.1) ;
  cette fonction peut être déléguée par écrit.
- **Diane** est un logiciel libre fourni sans garantie (licence AGPL). Ses auteurs n'ont accès à aucune instance.
- Les **fournisseurs d'infrastructure** (§ 2) traitent les données pour le compte de l'organisme, selon leurs
  conditions. L'organisme contracte directement avec eux (comptes Google, Cloudflare, etc.).

## 2. Où sont traitées les données

Vérifié en décembre 2026 dans la documentation publique des fournisseurs ; **à revérifier lors de chaque EFVP**,
car ces conditions changent.

| Service | Données | Lieu de traitement | Remarques |
| :-- | :-- | :-- | :-- |
| Cloud Firestore (Google) | Tous les dossiers, notes, rendez-vous, configuration, journal d'audit | **Montréal** (`northamerica-northeast1`), emplacement choisi à la création de la base | Emplacement des données au repos. Le support et l'exploitation de Google peuvent intervenir depuis d'autres pays. |
| Firebase Authentication avec Identity Platform (Google) | Courriel, nom affiché, empreinte du mot de passe, second facteur, adresses IP de connexion | **États-Unis** : selon la page de confidentialité de Firebase, Authentication « traite les données exclusivement aux États-Unis » | Pas de choix de région. Les courriels de réinitialisation sont envoyés par Firebase. Les adresses IP journalisées sont conservées quelques semaines. |
| Cloudflare Workers | Toutes les requêtes à l'application et à l'API (donc les données en transit), journaux d'exécution | **Mondial** : chaque requête est traitée par le centre de données Cloudflare le plus proche de l'utilisateur | Les journaux du Worker (observabilité activée dans `wrangler.jsonc`) peuvent contenir des chemins de requête et des messages d'erreur ; ils sont conservés par Cloudflare. |
| Cloudflare R2 | Pièces téléversées (identité, preuves de revenus, documents de santé…) | **Amérique du Nord**, sans garantie de pays ni de province : l'indication d'emplacement (« Amérique du Nord Est ») est un « meilleur effort » ; les juridictions garanties offertes par R2 sont l'Union européenne, les États-Unis et FedRAMP, **pas le Canada** | Chiffrement au repos par Cloudflare. |
| Workers AI (Cloudflare) — Ari, fournisseur par défaut | Questions et contexte pseudonymisé (§ 5) | Réseau Cloudflare ; emplacement de l'inférence **non précisé** par Cloudflare | Cloudflare déclare ne pas utiliser le contenu des clients traité par Workers AI pour entraîner des modèles. |
| Google Gemini API — Ari, optionnel | Idem | Google, hors Québec | **Palier gratuit : Google peut utiliser les contenus pour améliorer ses produits, et des personnes peuvent les relire. À proscrire pour des données réelles.** Palier payant : contenus non utilisés pour améliorer les produits, conservés un temps limité pour la détection d'abus. |
| Anthropic API (Claude) — Ari, optionnel | Idem | Anthropic, États-Unis | Conditions commerciales de l'API à vérifier lors de l'EFVP (réutilisation, durée de conservation, lieu). |
| Resend — courriel, optionnel | Adresse du destinataire, contenu des rappels de rendez-vous | Envoi depuis la région choisie pour le domaine (par défaut Virginie du Nord, États-Unis) ; **données du compte aux États-Unis** quelle que soit la région | Inactif tant que `RESEND_API_KEY` n'est pas défini. Voir S-15 avant activation. |
| Navigateur de l'utilisateur | Cache hors ligne des dossiers consultés (non chiffré), file de téléversement chiffrée | Appareil | Voir `SECURITE.md` § 3, point 1. La **dictée vocale** peut transmettre l'audio au fournisseur du navigateur (Google pour Chrome, Microsoft pour Edge). |
| GitHub | Code source seulement | — | Aucune donnée personnelle ni secret dans le dépôt. |

**Conséquence** : même avec Firestore à Montréal, l'utilisation de Diane implique des **communications de
renseignements personnels hors du Québec** (au minimum : authentification aux États-Unis, transit par le réseau
mondial de Cloudflare, pièces dans R2). La Loi privé (art. 17) exige, **avant** de communiquer des
renseignements hors du Québec, une évaluation des facteurs relatifs à la vie privée (EFVP) tenant compte de leur
sensibilité, de la finalité, des mesures de protection (y compris contractuelles) et du régime juridique de
l'État où ils sont communiqués, ainsi qu'une entente écrite. Voir § 7.

## 3. Registre des traitements (gabarit)

À compléter et tenir à jour par l'organisme. Une ligne par finalité.

| Traitement | Finalité | Catégories de personnes | Renseignements | Source | Accès (rôles) | Sous-traitants | Conservation | Base / consentement |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| Dossier social | Accueil, évaluation, accompagnement | Personnes accompagnées, membres du foyer, contacts | Identité, coordonnées, foyer, situation, évaluations, notes, plan, orientations | Personne, partenaires (avec consentement) | Matrice `ARCHITECTURE.md` § 3.2 | Google (Firestore, Auth), Cloudflare | *à fixer* (réglage par défaut : 5 ans après clôture) | Consentement recueilli au dossier (*Consentement*) |
| Pièces justificatives | Vérifier l'admissibilité, constituer le dossier | Personnes accompagnées | Documents d'identité, revenus, santé, décisions | Personne, équipe | Équipe ; sensibles : intervenant de l'équipe, admin `dossiers ≥ 2` | Cloudflare R2 | *à fixer* (suivre le dossier ; pièces d'identité : plus courte si possible) | Idem |
| Agenda et rappels | Organiser les rendez-vous, limiter les oublis | Personnes accompagnées, personnel | Date, lieu, catégorie, nom | Équipe, portail | Voir S-07 | Google, Cloudflare, Resend (si activé) | *à fixer* | Consentement explicite aux rappels par courriel recommandé (S-15) |
| Portail | Accès de la personne à son dossier partagé | Personnes accompagnées | Compte, messages, pièces déposées | Personne | Personne et équipe | Google, Cloudflare | Tant que le compte est actif | Consentement / demande de la personne |
| Statistiques | Pilotage, reddition de comptes | — (agrégats) | Effectifs anonymisés (petits effectifs < 5 masqués à l'export) | Dossiers | Admin `statistiques` | Google | *à fixer* | Anonymisation (S-24, Q-18 : risque résiduel de réidentification) |
| Journal d'audit | Sécurité, preuve, enquêtes d'incident | Personnel, personnes accompagnées (cibles) | Qui a fait quoi, quand, sur quel dossier | Système | Superadmin | Google | *à fixer* (aucune purge automatique aujourd'hui) | Obligation de sécurité |
| Ari | Aide à la rédaction et à la synthèse | Personnes accompagnées (pseudonymisées), personnel | Questions, contexte de dossier pseudonymisé | Utilisateur | Selon audience | Fournisseur d'IA choisi | Aucune conservation côté Diane ; selon le fournisseur | EFVP préalable (§ 5) |
| Comptes du personnel | Authentification, permissions | Personnel, bénévoles | Nom, courriel, rôle, second facteur, dernière connexion | Super administrateur | Superadmin | Google (États-Unis) | Durée de l'emploi + *à fixer* | Relation d'emploi / bénévolat |

## 4. Durées de conservation

Ce que fait l'application **aujourd'hui** (version auditée) :

| Donnée | Comportement |
| :-- | :-- |
| Dossiers clos ou archivés | Échéance `conservationJusquau` calculée selon `config/securite.conservationAnnees` (5 ans par défaut) ; la tâche quotidienne **signale** au super administrateur les dossiers échus ; **aucune suppression automatique**. L'effacement est une décision humaine (*Administration → Conformité*). |
| Effacement définitif d'un dossier | Supprime le dossier, ses sous-collections et ses fichiers R2. Ne supprime pas encore : le compte d'authentification et le profil du bénéficiaire (désactivés), le texte du motif dans l'audit, un pré-dossier fusionné, les notifications sans dossier (S-13, Q-36). |
| Journal d'audit, notifications, journal des courriels | **Aucune purge** (S-13, Q-24) : croissance continue. |
| Compteurs de limitation de débit | Purgés chaque jour par la tâche planifiée. |
| Sauvegardes | Hors de l'application : la durée de conservation des fichiers de sauvegarde est fixée par l'organisme ([`DEPLOIEMENT.md` § 8](DEPLOIEMENT.md#8-sauvegarde-et-reprise)) ; un dossier effacé subsiste dans les sauvegardes antérieures jusqu'à leur destruction. |
| Authentification (Google) | Adresses IP de connexion : quelques semaines ; le reste jusqu'à la suppression du compte. |

**À décider par l'organisme** et à inscrire dans sa politique (Loi privé, art. 3.2 et 23) : durée de
conservation après clôture, par catégorie si nécessaire ; durée de l'audit (suggestion : 2 à 5 ans) ; des
notifications lues (suggestion : 90 jours) ; du journal des courriels (suggestion : 12 mois) ; des sauvegardes
(suggestion : 5 sauvegardes hebdomadaires + 12 mensuelles). Tant que la purge automatique n'existe pas,
planifier une revue manuelle annuelle.

## 5. Ari : ce qui est envoyé, à qui, et ce qui ne l'est pas

Ari est **désactivée par défaut** ; l'envoi d'un contexte de dossier (`config/ari.contexteDossier`) l'est aussi.

**Ce qui est envoyé au fournisseur** : la question de l'utilisateur, les consignes système de son audience, et,
si le contexte de dossier est activé et que l'intervenant·e le demande, un extrait du dossier que cette
personne a déjà le droit de lire (synthèse, évaluations, plan, notes d'équipe récentes, messages).

**Ce qui est masqué ou retiré** avant l'envoi :

- côté client : le nom de la personne accompagnée remplacé par « la personne accompagnée », coordonnées
  retirées, date de naissance remplacée par l'âge ; **les notes confidentielles ne sont jamais envoyées** ;
- côté serveur, sur tout le texte : courriels, numéros de téléphone, NAS, numéros d'assurance maladie,
  codes postaux et adresses reconnus par des expressions régulières.

**Ce qui n'est PAS masqué** (S-11) : les **noms de tiers** écrits en texte libre (conjoint·e, enfants,
employeur, autre intervenant·e), les lieux et les détails circonstanciés (« la fille de 7 ans, la mère
travaille au dépanneur de la rue… ») qui permettent souvent de réidentifier une personne, et tout
renseignement saisi dans une forme non reconnue par les motifs.

**Recommandation par défaut** :

1. Fournisseur **Workers AI** (Cloudflare, déjà sous-traitant de l'organisme, sans entraînement sur les données).
2. Gemini ou Claude **seulement après** une EFVP (§ 7) et la conclusion d'une entente avec le fournisseur
   (conditions commerciales, lieu, durée de conservation, interdiction de réutilisation) ; **jamais** un palier
   gratuit susceptible d'utiliser les données pour l'entraînement ou la relecture humaine.
3. Laisser `contexteDossier` désactivé tant que l'EFVP ne l'a pas expressément autorisé ; former le personnel à
   ne pas coller de noms ni de détails identifiants dans les questions.
4. Informer les personnes accompagnées (politique de confidentialité, consentement) si leur dossier peut être
   résumé par une IA.

## 6. Droits des personnes et marche à suivre dans l'application

Délai de réponse : 30 jours (Loi privé, art. 32). Vérifier l'identité du demandeur **en personne ou par un canal
déjà connu** — jamais sur la seule foi d'un courriel ou d'un compte au portail (risque d'usurpation par un
agresseur, S-01).

| Droit | Marche à suivre |
| :-- | :-- |
| Accès (art. 27) | Le personnel habilité exporte le dossier (*Administration → Conformité*, export du dossier). Relire l'export avant remise : retirer les renseignements concernant des tiers et, au besoin, ceux dont la communication pourrait nuire gravement à la personne ou à un tiers (art. 37 et suivants). Le portail donne déjà accès aux rendez-vous, au plan partagé, aux pièces partagées et aux messages. Limite : l'export omet les rendez-vous collectifs et ne contient pas les fichiers eux-mêmes (F-10) ; joindre les pièces téléchargées séparément. |
| Portabilité (art. 27, al. 3) | Remettre l'export JSON (format technologique structuré et couramment utilisé), filtré comme ci-dessus. Il n'y a pas d'export en libre-service au portail (S-29). |
| Rectification (art. 28) | Modifier la fiche (*Identité et foyer*, *Coordonnées*) ; l'audit conserve la trace de la modification. |
| Retrait du consentement | Fiche → *Consentement* → révoquer ; la personne peut le demander par message au portail. Le retrait bloque les envois aux partenaires (fiches de liaison). |
| Effacement / destruction (art. 28 et 28.1, 23) | Super administrateur : *Administration → Conformité* → effacement définitif, motif obligatoire. Compléter manuellement ce que l'effacement ne couvre pas encore (§ 4) : supprimer le compte du bénéficiaire dans Firebase Authentication, vérifier l'absence de pré-dossier fusionné. Les sauvegardes antérieures contiennent encore le dossier jusqu'à leur destruction : le dire à la personne. |
| Plainte | Responsable de la protection des renseignements personnels de l'organisme, puis Commission d'accès à l'information du Québec (ou Commissariat fédéral, selon le régime). |

## 7. Gabarit d'évaluation des facteurs relatifs à la vie privée (EFVP)

Obligatoire avant la mise en service (Loi privé, art. 3.3 : projet d'acquisition ou de développement d'un
système d'information) et avant toute communication hors du Québec (art. 17). Proportionnée à la sensibilité :
ici **élevée**. Conserver l'EFVP signée et la réviser à chaque changement notable (nouveau fournisseur, activation
d'Ari ou du courriel, ouverture de l'auto-inscription).

1. **Description du projet** : finalités, personnes concernées (nombre estimé), rôles qui accèdent aux données,
   modules activés (portail, auto-inscription, Ari, courriel, contexte de dossier).
2. **Inventaire des renseignements** : reprendre le § 3 ; marquer les renseignements sensibles (santé, situation
   familiale, violence, revenus, statut d'immigration).
3. **Nécessité et proportionnalité** : chaque champ est-il nécessaire ? Quels champs facultatifs désactiver ?
4. **Flux et lieux** : reprendre le § 2 ; pour chaque communication hors Québec, documenter le régime juridique
   de l'État de destination (lois d'accès des autorités, recours), la sensibilité et les mesures contractuelles.
5. **Mesures de sécurité** : `SECURITE.md` § 2 ; consignes sur les appareils (§ 4.2) ; sauvegarde chiffrée.
6. **Risques résiduels** (à coter : probabilité × gravité), au minimum :
   - accès d'un agresseur au dossier d'une victime (S-01, S-02, S-03, S-07) et rappels par courriel (S-15) ;
   - perte ou vol d'un appareil avec cache non chiffré (S-14) ;
   - transferts hors Québec (authentification, Cloudflare, R2, courriel, IA) ;
   - réidentification via Ari (S-11) ou via les statistiques (S-24, Q-18) ;
   - indisponibilité ou perte de données sur le palier gratuit (S-04, Q-01, Q-09) ;
   - abus interne (S-05, S-09).
7. **Décisions** : mesures retenues, risques acceptés et par qui, modules à laisser désactivés, conditions de
   révision.
8. **Ententes** : liste des ententes écrites avec les fournisseurs (conditions de traitement des données de
   Google Cloud / Firebase, Cloudflare, Resend, fournisseur d'IA), confidentialité, sécurité, avis d'incident,
   restitution et destruction en fin de contrat.
9. **Signatures** : responsable de la protection des renseignements personnels, direction.

## 8. Ce que l'organisme doit décider et signer lui-même

- Désignation (et délégation écrite éventuelle) de la personne responsable de la protection des renseignements
  personnels ; publication de ses coordonnées.
- Politique de gouvernance des renseignements personnels (art. 3.2) et politique de confidentialité présentée
  aux personnes (contenu du texte de consentement : *Administration → Organisme*) mentionnant les
  sous-traitants et les communications hors Québec.
- L'EFVP (§ 7) et les ententes écrites avec chaque fournisseur.
- Les durées de conservation (§ 4) et la politique de sauvegarde (lieu, détenteurs de la phrase secrète).
- L'activation ou non : de l'auto-inscription, des rappels par courriel, d'Ari et du contexte de dossier, des
  fournisseurs d'IA externes.
- La politique d'usage des appareils et la procédure de départ du personnel (`SECURITE.md` § 4).
- La procédure de gestion des incidents et la tenue du registre (`SECURITE.md` § 4.6).
