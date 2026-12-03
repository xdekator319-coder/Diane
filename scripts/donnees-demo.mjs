#!/usr/bin/env node
/**
 * Données de démonstration MANIFESTEMENT FICTIVES (noms « Démo », téléphones 555-01xx, adresses
 * @exemple.test, rue Fictive) : 12 dossiers avec foyer, contacts, consentement, évaluation, notes,
 * objectifs/étapes, pièce demandée, orientation, rendez-vous ; partenaires, salles, créneaux, tâches.
 * Chaque document porte `demo: true` et un identifiant `demo-…` (relancer le script remplace les mêmes
 * documents). Aucun compte n'est créé.
 *
 *   GOOGLE_APPLICATION_CREDENTIALS=… node scripts/donnees-demo.mjs --oui [--intervenant <uid>]…
 *   GOOGLE_APPLICATION_CREDENTIALS=… node scripts/donnees-demo.mjs --purger --oui
 *
 * Émulateurs : FIRESTORE_EMULATOR_HOST (+ --projet) — `--oui` n'y est pas exigé.
 * Sans --intervenant : référents choisis parmi les membres actifs de `equipe` (intervenant, accueil).
 * `--purger` supprime uniquement les documents `demo: true` (et les sous-collections des dossiers démo).
 */
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

import { cheminModule } from './lib/charger-ts.mjs';

const partage = await import(cheminModule('packages', 'shared', 'src', 'index.ts'));
const { Firestore, HEURE_SERVEUR, idAleatoire } = await import(
  cheminModule('apps', 'api', 'src', 'lib', 'firestore.ts')
);
const { analyserCompteService, jetonAccesGoogle } = await import(
  cheminModule('apps', 'api', 'src', 'lib', 'google.ts')
);

const arreter = (m) => {
  console.error(`Erreur : ${m}`);
  process.exit(1);
};

const { values: o } = parseArgs({
  options: {
    projet: { type: 'string' },
    purger: { type: 'boolean', default: false },
    oui: { type: 'boolean', default: false },
    intervenant: { type: 'string', multiple: true, default: [] },
  },
});

// --- Connexion ----------------------------------------------------------------------------------
const emu = process.env.FIRESTORE_EMULATOR_HOST;
let projet = o.projet;
let jeton;
if (emu) {
  if (!projet) arreter('--projet est obligatoire avec l’émulateur.');
  jeton = () => 'owner';
} else {
  if (!o.oui) arreter('base réelle : ajoutez --oui pour confirmer (données fictives marquées demo: true).');
  const chemin = process.env.GOOGLE_APPLICATION_CREDENTIALS;
  if (!chemin) arreter('GOOGLE_APPLICATION_CREDENTIALS doit désigner le fichier JSON du compte de service.');
  let compte;
  try {
    compte = analyserCompteService(readFileSync(chemin, 'utf8'));
  } catch (e) {
    arreter(`compte de service illisible (${e.message}).`);
  }
  projet ??= compte.project_id;
  jeton = () => jetonAccesGoogle(compte);
}
const fs = new Firestore({ projectId: projet, jeton, ...(emu ? { urlBase: `http://${emu}/v1` } : {}) });

async function valider(ecritures) {
  for (let i = 0; i < ecritures.length; i += 400) await fs.ecrireLot(ecritures.slice(i, i + 400));
}

// --- Purge ----------------------------------------------------------------------------------------
const SOUS_COLLECTIONS = [
  'contacts',
  'foyer',
  'consentements',
  'evaluations',
  'historique',
  'documents',
  'notes',
  'objectifs',
  'etapes',
  'planRevisions',
  'orientations',
  'messages',
  'interne',
];
const RACINES = ['dossiers', 'rendezVous', 'partenaires', 'salles', 'creneaux', 'taches', 'notifications'];

async function purger() {
  const suppressions = [];
  for (const col of RACINES) {
    const docs = await fs.requete({ collection: col, filtres: [['demo', '==', true]], champs: ['__name__'] });
    for (const d of docs) {
      if (col === 'dossiers') {
        for (const sc of SOUS_COLLECTIONS) {
          const enfants = await fs.requete({ collection: sc, champs: ['demo'] }, { parent: d.chemin });
          // Seuls les documents démo sont supprimés, même sous un dossier démo.
          for (const e of enfants) if (e.donnees.demo === true) suppressions.push(e.chemin);
        }
      }
      suppressions.push(d.chemin);
    }
  }
  await valider(suppressions.map((chemin) => ({ type: 'supprimer', chemin })));
  return suppressions.length;
}

if (o.purger) {
  const n = await purger();
  console.log(`${n} document(s) de démonstration supprimé(s).`);
  process.exit(0);
}

// --- Équipe de référence -------------------------------------------------------------------------------
let equipe = o.intervenant.map((uid) => ({ uid, nom: 'Intervenant·e' }));
if (equipe.length === 0) {
  const membres = await fs.requete({ collection: 'equipe', filtres: [['actif', '==', true]], limite: 50 });
  equipe = membres
    .filter((m) => ['intervenant', 'accueil', 'admin', 'superadmin'].includes(m.donnees.role))
    .sort((a, b) => (a.donnees.role === 'intervenant' ? -1 : 0) - (b.donnees.role === 'intervenant' ? -1 : 0))
    .map((m) => ({ uid: m.id, nom: `${m.donnees.prenom ?? ''} ${m.donnees.nom ?? ''}`.trim() }));
}
if (equipe.length === 0) console.log('Aucun membre d’équipe actif : dossiers créés sans référent.');
const auteur = equipe[0]?.uid ?? 'demo';

// --- Jeu de données ---------------------------------------------------------------------------------
const J = 86_400_000;
const maintenant = Date.now();
const date = (jours, heure = 10) => {
  const d = new Date(maintenant + jours * J);
  d.setHours(heure, 0, 0, 0);
  return d;
};
const civile = (jours) => partage.dateCivile(new Date(maintenant + jours * J));
const pad = (n) => String(n).padStart(2, '0');
const audit = {
  creeLe: HEURE_SERVEUR,
  creePar: auteur,
  modifieLe: HEURE_SERVEUR,
  modifiePar: auteur,
  demo: true,
};

const PERSONNES = [
  ['Démo-Tremblay', 'Alexis', 'logement', 'eleve'],
  ['Démo-Gagnon', 'Camille', 'social', 'modere'],
  ['Démo-Roy', 'Sacha', 'insertion', 'faible'],
  ['Démo-Côté', 'Dominique', 'aide_materielle', 'critique'],
  ['Démo-Bouchard', 'Noa', 'psychosocial', 'modere'],
  ['Démo-Gauthier', 'Charlie', 'logement', 'eleve'],
  ['Démo-Morin', 'Eden', 'social', 'faible'],
  ['Démo-Lavoie', 'Robin', 'insertion', 'modere'],
  ['Démo-Fortin', 'Maxime', 'aide_materielle', 'eleve'],
  ['Démo-Gagné', 'Andrea', 'psychosocial', 'faible'],
  ['Démo-Ouellet', 'Jade', 'logement', 'modere'],
  ['Démo-Pelletier', 'Lou', 'social', 'faible'],
];
const DOMAINE_EVAL = {
  logement: 'logement',
  social: 'finances_droits',
  insertion: 'emploi_formation',
  aide_materielle: 'alimentation',
  psychosocial: 'sante_psychosocial',
};
const domaineEval = (d) =>
  partage.DOMAINES_EVALUATION.includes(DOMAINE_EVAL[d]) ? DOMAINE_EVAL[d] : partage.DOMAINES_EVALUATION[0];

const ecritures = [];
const poser = (chemin, donnees) => ecritures.push({ type: 'remplacer', chemin, donnees });

// Partenaires et salles.
const PARTENAIRES = [
  ['demo-partenaire-hebergement', 'Maison d’hébergement Démo', 'hebergement', 'logement'],
  ['demo-partenaire-alimentaire', 'Banque alimentaire Exemple', 'banque_alimentaire', 'aide_materielle'],
  ['demo-partenaire-emploi', 'Carrefour emploi Fictif', 'emploi', 'insertion'],
  ['demo-partenaire-juridique', 'Clinique juridique Démo', 'aide_juridique', 'social'],
];
for (const [id, nom, categorie, domaine] of PARTENAIRES) {
  poser(`partenaires/${id}`, {
    nom,
    categories: [categorie],
    domaines: [domaine],
    description: 'Partenaire fictif (données de démonstration).',
    territoire: 'Ville Fictive',
    adresse: '100, rue Fictive, Ville Fictive',
    telephone: '555-010-0100',
    courriel: 'partenaire@exemple.test',
    contacts: [{ nom: 'Contact Démo', fonction: 'Coordination' }],
    actif: true,
    recherche: partage.jetonsTexte(nom),
    ...audit,
  });
}
const SALLES = [
  ['demo-salle-1', 'Salle Démo A'],
  ['demo-salle-2', 'Salle Démo B'],
];
for (const [id, nom] of SALLES)
  poser(`salles/${id}`, { nom, capacite: 6, emplacement: '1er étage', actif: true, ...audit });

// Créneaux libres réservables en ligne.
if (equipe[0]) {
  for (let i = 0; i < 6; i++) {
    poser(`creneaux/demo-creneau-${pad(i + 1)}`, {
      debut: date(3 + i, 9 + (i % 4)),
      fin: new Date(date(3 + i, 9 + (i % 4)).getTime() + 45 * 60_000),
      intervenantId: equipe[0].uid,
      intervenantNom: equipe[0].nom,
      categorie: partage.CATEGORIES_CRENEAU[i % partage.CATEGORIES_CRENEAU.length],
      lieu: { type: 'salle', salleId: SALLES[i % 2][0], salleNom: SALLES[i % 2][1] },
      statut: 'libre',
      ...audit,
    });
  }
}

PERSONNES.forEach(([nom, prenom, domaine, urgence], i) => {
  const n = i + 1;
  const id = `demo-dossier-${pad(n)}`;
  const base = `dossiers/${id}`;
  const ref = equipe.length ? equipe[i % equipe.length] : null;
  const ouvert = -(20 + n * 9);
  const numero = `D-${partage
    .dateCivile(new Date(maintenant + ouvert * J))
    .slice(2)
    .replace(/-/g, '')}-DM${pad(n)}`;
  const identite = {
    nom,
    prenom,
    dateNaissance: `19${60 + n * 3}-0${1 + (n % 9)}-1${n % 10}`,
    genre: partage.GENRES[n % partage.GENRES.length],
    langues: n % 3 === 0 ? ['français', 'espagnol'] : ['français'],
    interpretariat: n % 6 === 0,
  };
  const coordonnees = {
    telephones: [{ numero: `555-010-01${pad(n)}`, type: 'mobile', principal: true }],
    courriel: `demo${pad(n)}@exemple.test`,
    sansDomicileFixe: n === 4,
    ...(n === 4
      ? { adresseDomiciliation: 'Domiciliation fictive, Ville Fictive' }
      : {
          adresse: {
            ligne1: `${10 * n}, rue Fictive`,
            ville: 'Ville Fictive',
            province: 'QC',
            codePostal: 'H0H 0H0',
          },
        }),
    preferenceContact: 'telephone',
  };
  const statut = n === 12 ? 'pre_dossier' : n === 11 ? 'clos' : n === 10 ? 'en_attente' : 'actif';
  const de = domaineEval(domaine);
  poser(base, {
    numero,
    statut,
    canal: n === 12 ? 'portail' : n % 2 ? 'accueil' : 'intervenant',
    identite,
    coordonnees,
    situationMatrimoniale: partage.SITUATIONS_MATRIMONIALES[n % 6],
    recherche: partage.jetonsRecherche({ numero, identite, coordonnees }),
    cleDoublon: partage.cleDoublon(identite),
    referentId: n === 12 ? null : (ref?.uid ?? null),
    equipeIds: n === 12 || !ref ? [] : [ref.uid],
    beneficiaireUid: null,
    domaines: [domaine],
    urgenceGlobale: n === 12 ? null : urgence,
    urgences: n === 12 ? {} : { [de]: urgence },
    consentement: {
      statut: 'valide',
      partageEquipe: true,
      partagePartenaires: n % 2 === 0,
      expireLe: civile(n === 9 ? 10 : 365),
    },
    ouvertLe: date(ouvert),
    dernierContactLe: date(n === 7 ? -45 : -(n % 5) - 1),
    ...(statut === 'clos'
      ? {
          cloture: { motif: 'objectifs_atteints', bilan: 'Bilan fictif.', date: date(-5), par: auteur },
          conservationJusquau: partage.dateConservation(date(-5), 5),
        }
      : {}),
    ...audit,
  });
  if (n === 12) {
    poser(`${base}/interne/controle`, { doublonsPotentiels: [], verifieLe: HEURE_SERVEUR, demo: true });
  }
  if (n % 3 === 0) {
    poser(`${base}/foyer/demo-membre-1`, {
      prenom: 'Enfant Démo',
      lien: 'enfant',
      aCharge: true,
      dateNaissance: '2016-05-01',
      ...audit,
    });
  }
  poser(`${base}/contacts/demo-contact-1`, {
    nom: 'Proche Démo',
    lien: 'Ami·e',
    telephone: '555-010-0999',
    role: 'urgence',
    ...audit,
  });
  poser(`${base}/consentements/demo-consentement-1`, {
    versionTexte: partage.VERSION_CONSENTEMENT_DEFAUT,
    finalites: 'Texte de consentement de démonstration.',
    partageEquipe: true,
    partagePartenaires: n % 2 === 0,
    mode: 'verbal_consigne',
    signataire: `${prenom} ${nom}`,
    recueilliPar: auteur,
    date: date(ouvert),
    creeLe: HEURE_SERVEUR,
    creePar: auteur,
    demo: true,
  });
  poser(`${base}/evaluations/demo-evaluation-1`, {
    type: 'initiale',
    date: date(ouvert + 1),
    domaines: Object.fromEntries(
      partage.DOMAINES_EVALUATION.map((d) => [
        d,
        d === de
          ? { niveau: urgence, besoins: ['Besoin fictif de démonstration'] }
          : { niveau: 'faible', besoins: [] },
      ]),
    ),
    synthese: 'Synthèse fictive (démonstration).',
    urgenceGlobale: urgence,
    indicateurs: {
      stabiliteResidentielle: 2 + (n % 3),
      autonomieFinanciere: 2,
      insertion: 1 + (n % 4),
      bienEtre: 3,
    },
    ...(n === 12 ? { autoEvaluation: true } : {}),
    ...audit,
  });
  if (n === 12) return; // pré-dossier : rien d'autre
  const auteurNom = ref?.nom ?? 'Équipe';
  poser(`${base}/notes/demo-note-1`, {
    date: date(ouvert + 1),
    dureeMin: 45,
    modalite: 'entretien',
    thematiques: [domaine],
    contenu: 'Note de démonstration : premier entretien (contenu fictif).',
    confidentialite: 'equipe',
    cercle: [],
    auteurId: ref?.uid ?? auteur,
    auteurNom,
    ...audit,
  });
  if (n % 4 === 0) {
    poser(`${base}/notes/demo-note-2`, {
      date: date(-3),
      modalite: 'appel',
      thematiques: [domaine],
      contenu: 'Note confidentielle fictive.',
      confidentialite: 'confidentielle',
      cercle: ref ? [ref.uid] : [],
      auteurId: ref?.uid ?? auteur,
      auteurNom,
      ...audit,
    });
  }
  poser(`${base}/objectifs/demo-objectif-1`, {
    titre: 'Objectif de démonstration',
    domaine,
    horizon: 'court',
    statut: 'actif',
    partageBeneficiaire: true,
    ordre: 1,
    ...audit,
  });
  poser(`${base}/etapes/demo-etape-1`, {
    objectifId: 'demo-objectif-1',
    titre: 'Rassembler les pièces (démo)',
    responsableType: 'beneficiaire',
    echeance: civile(14),
    statut: 'en_cours',
    partageBeneficiaire: true,
    ordre: 1,
    ...audit,
  });
  poser(`${base}/etapes/demo-etape-2`, {
    objectifId: 'demo-objectif-1',
    titre: 'Rendez-vous avec le partenaire (démo)',
    responsableType: 'intervenant',
    ...(ref ? { responsableId: ref.uid, responsableNom: ref.nom } : {}),
    statut: 'a_planifier',
    partageBeneficiaire: true,
    ordre: 2,
    ...audit,
  });
  poser(`${base}/documents/demo-document-1`, {
    nom: 'Preuve de résidence (démo)',
    categorie: 'domicile',
    sensibilite: partage.sensibiliteDocument('domicile'),
    origine: 'equipe',
    statut: 'demande',
    visiblePortail: true,
    ...(n % 5 === 0 ? { dateExpiration: civile(6) } : {}),
    ...audit,
  });
  if (n % 2 === 0) {
    const [pid, pnom, , pdom] = PARTENAIRES[n % PARTENAIRES.length];
    poser(`${base}/orientations/demo-orientation-1`, {
      partenaireId: pid,
      partenaireNom: pnom,
      motif: 'Orientation fictive (démonstration).',
      domaine: pdom,
      statut: 'envoyee',
      consentementVerifie: true,
      dateEnvoi: date(-7),
      historiqueStatuts: [{ statut: 'envoyee', date: date(-7), par: auteur }],
      ...audit,
    });
  }
  // Rendez-vous : un passé réalisé, un futur planifié (tous les deux dossiers).
  const rdv = (suffixe, jours, statutRdv) => {
    const debut = date(jours, 14);
    poser(`rendezVous/demo-rdv-${pad(n)}-${suffixe}`, {
      titre: 'Rendez-vous de suivi (démo)',
      type: 'individuel',
      categorie: 'suivi',
      debut,
      fin: new Date(debut.getTime() + 60 * 60_000),
      dossierId: id,
      dossierNumero: numero,
      beneficiaireNom: `${prenom} ${nom}`,
      beneficiaireUid: null,
      intervenantIds: ref ? [ref.uid] : [],
      lieu: { type: 'salle', salleId: SALLES[n % 2][0], salleNom: SALLES[n % 2][1] },
      statut: statutRdv,
      visiblePortail: true,
      rappels: { envoyes: [] },
      ...audit,
    });
  };
  rdv('passe', -(n % 6) - 2, 'realise');
  if (n % 2 === 1 && statut === 'actif') rdv('futur', 1 + n, 'planifie');
});

// Tâches.
const TACHES = [
  ['demo-tache-1', 'Préparer les paniers (démo)', 'mission_benevole', 'distribution'],
  ['demo-tache-2', 'Relancer un partenaire (démo)', 'tache', 'administratif'],
  ['demo-tache-3', 'Atelier budget (démo)', 'mission_benevole', 'atelier'],
  ['demo-tache-4', 'Compléter un dossier (démo)', 'tache', 'administratif'],
];
TACHES.forEach(([id, titre, type, categorie], i) => {
  poser(`taches/${id}`, {
    titre,
    type,
    categorie,
    assigneIds: equipe[0] ? [equipe[0].uid] : [],
    assigneNoms: equipe[0] ? [equipe[0].nom] : [],
    dossierId: i === 3 ? 'demo-dossier-01' : null,
    ...(type === 'tache' ? { pole: 'social' } : { consignes: 'Consignes fictives.' }),
    echeance: civile(3 + i),
    statut: i === 1 ? 'en_cours' : 'a_faire',
    ...audit,
  });
});

ecritures.push({
  type: 'creer',
  chemin: `audit/${idAleatoire()}`,
  donnees: {
    date: HEURE_SERVEUR,
    acteurId: auteur,
    acteurRole: 'superadmin',
    action: 'creation',
    cible: { type: 'demo' },
    details: 'Chargement des données de démonstration (script)',
    source: 'serveur',
  },
});

await valider(ecritures);
console.log(
  `${ecritures.length - 1} document(s) de démonstration écrits (${PERSONNES.length} dossiers). Purge : --purger.`,
);
