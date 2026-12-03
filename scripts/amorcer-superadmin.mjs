#!/usr/bin/env node
/**
 * Amorçage de Diane : premier super administrateur + documents `config/*` par défaut.
 *
 *   GOOGLE_APPLICATION_CREDENTIALS=/chemin/compte-de-service.json \
 *     node scripts/amorcer-superadmin.mjs --courriel personne@organisme.example --nom Nom --prenom Prénom
 *
 * Options : --projet <id> (défaut : project_id du compte de service), --url-app <https://…> (retour après
 * définition du mot de passe), --sans-courriel (n'envoie pas le lien de définition du mot de passe).
 * Émulateurs (développement) : FIRESTORE_EMULATOR_HOST et FIREBASE_AUTH_EMULATOR_HOST (+ --projet).
 *
 * Idempotent : peut être relancé sans dommage (compte existant réutilisé, profil remis superadmin actif,
 * documents `config/*` créés seulement s'ils sont absents). N'affiche jamais de secret, de mot de passe
 * ni de lien de connexion.
 */
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

import { cheminModule } from './lib/charger-ts.mjs';

const partage = await import(cheminModule('packages', 'shared', 'src', 'index.ts'));
const { Firestore, HEURE_SERVEUR, idAleatoire } = await import(
  cheminModule('apps', 'api', 'src', 'lib', 'firestore.ts')
);
const { Identite } = await import(cheminModule('apps', 'api', 'src', 'lib', 'identite.ts'));
const { analyserCompteService, jetonAccesGoogle } = await import(
  cheminModule('apps', 'api', 'src', 'lib', 'google.ts')
);

function arreter(message) {
  console.error(`Erreur : ${message}`);
  process.exit(1);
}

const { values: o } = parseArgs({
  options: {
    courriel: { type: 'string' },
    nom: { type: 'string' },
    prenom: { type: 'string' },
    projet: { type: 'string' },
    'url-app': { type: 'string' },
    'sans-courriel': { type: 'boolean', default: false },
    aide: { type: 'boolean', short: 'h', default: false },
  },
});
if (o.aide) {
  console.log(
    'Usage : node scripts/amorcer-superadmin.mjs --courriel <adresse> --nom <nom> --prenom <prénom>',
  );
  process.exit(0);
}

const courriel = partage.adresseCourrielSchema.safeParse(o.courriel ?? '');
if (!courriel.success) arreter('--courriel absent ou invalide.');
const nom = partage.texteRequisSchema.safeParse(o.nom ?? '');
const prenom = partage.texteRequisSchema.safeParse(o.prenom ?? '');
if (!nom.success || !prenom.success) arreter('--nom et --prenom sont obligatoires.');

// --- Connexion aux services (compte de service ou émulateurs) --------------------------------------
const emuFs = process.env.FIRESTORE_EMULATOR_HOST;
const emuAuth = process.env.FIREBASE_AUTH_EMULATOR_HOST;
let projet = o.projet;
let jeton;
if (emuFs || emuAuth) {
  if (!emuFs || !emuAuth) arreter('Définissez les DEUX variables d’émulateur (Firestore et Auth).');
  if (!projet) arreter('--projet est obligatoire avec les émulateurs.');
  jeton = () => 'owner';
  console.log(`Mode émulateur (projet ${projet}).`);
} else {
  const chemin = process.env.GOOGLE_APPLICATION_CREDENTIALS;
  if (!chemin) arreter('GOOGLE_APPLICATION_CREDENTIALS doit désigner le fichier JSON du compte de service.');
  let compte;
  try {
    compte = analyserCompteService(readFileSync(chemin, 'utf8'));
  } catch (e) {
    arreter(`compte de service illisible (${e.message}).`);
  }
  projet ??= compte.project_id;
  if (!projet) arreter('--projet est obligatoire (project_id absent du compte de service).');
  jeton = () => jetonAccesGoogle(compte);
}

const fs = new Firestore({
  projectId: projet,
  jeton,
  ...(emuFs ? { urlBase: `http://${emuFs}/v1` } : {}),
});
const idt = new Identite({
  projectId: projet,
  jeton,
  ...(emuAuth ? { urlBase: `http://${emuAuth}/identitytoolkit.googleapis.com` } : {}),
});

// --- 1. Compte d'authentification ----------------------------------------------------------------------
const adresse = courriel.data;
const existant = await idt.chercherParCourriel(adresse);
let uid;
if (existant) {
  uid = existant.uid;
  console.log(`Compte existant réutilisé (uid ${uid}).`);
} else {
  // Mot de passe aléatoire fort, jamais affiché : la personne définit le sien par le lien envoyé.
  uid = await idt.creerCompte({
    courriel: adresse,
    courrielVerifie: true,
    nomAffiche: `${prenom.data} ${nom.data}`,
  });
  console.log(`Compte créé (uid ${uid}).`);
}
await idt.modifier(uid, {
  revendications: { ...(existant?.revendications ?? {}), role: 'superadmin' },
  desactive: false,
  courrielVerifie: true,
});
console.log('Revendication « role: superadmin » posée.');

// --- 2. Profil, équipe, configuration --------------------------------------------------------------------
const chemins = ['utilisateurs', 'equipe'].map((c) => `${c}/${uid}`);
const configs = {
  portail: partage.DEFAUT_CONFIG_PORTAIL,
  securite: partage.DEFAUT_CONFIG_SECURITE,
  organisme: partage.DEFAUT_CONFIG_ORGANISME,
  ari: partage.DEFAUT_CONFIG_ARI,
};
const lus = await fs.lireLot([...chemins, ...Object.keys(configs).map((n) => `config/${n}`)]);
const ecritures = [];
const profil = lus.get(`utilisateurs/${uid}`);
if (profil) {
  ecritures.push({
    type: 'modifier',
    chemin: `utilisateurs/${uid}`,
    champs: { role: 'superadmin', actif: true, modifieLe: HEURE_SERVEUR, modifiePar: uid },
  });
} else {
  ecritures.push({
    type: 'creer',
    chemin: `utilisateurs/${uid}`,
    donnees: {
      courriel: adresse,
      nom: nom.data,
      prenom: prenom.data,
      role: 'superadmin',
      actif: true,
      creeLe: HEURE_SERVEUR,
      creePar: uid,
      modifieLe: HEURE_SERVEUR,
      modifiePar: uid,
    },
  });
}
const p = profil?.donnees ?? {};
ecritures.push({
  type: 'remplacer',
  chemin: `equipe/${uid}`,
  donnees: {
    nom: typeof p.nom === 'string' ? p.nom : nom.data,
    prenom: typeof p.prenom === 'string' ? p.prenom : prenom.data,
    role: 'superadmin',
    actif: true,
    ...(Array.isArray(p.poles) ? { poles: p.poles } : {}),
  },
});
const crees = [];
for (const [n, defaut] of Object.entries(configs)) {
  if (lus.get(`config/${n}`)) continue;
  crees.push(n);
  ecritures.push({
    type: 'creer',
    chemin: `config/${n}`,
    donnees: { ...structuredClone(defaut), modifieLe: HEURE_SERVEUR, modifiePar: uid },
  });
}
ecritures.push({
  type: 'creer',
  chemin: `audit/${idAleatoire()}`,
  donnees: {
    date: HEURE_SERVEUR,
    acteurId: uid,
    acteurRole: 'superadmin',
    action: 'permission',
    cible: { type: 'utilisateur', id: uid },
    details: `Amorçage du super administrateur (script)${crees.length ? ` ; config créée : ${crees.join(', ')}` : ''}`,
    source: 'serveur',
  },
});
await fs.ecrireLot(ecritures);
console.log(
  `Profil et fiche d’équipe à jour. Configuration créée : ${crees.join(', ') || 'aucune (déjà présente)'}.`,
);

// --- 3. Lien de définition du mot de passe ---------------------------------------------------------------
if (o['sans-courriel']) {
  console.log(
    'Aucun courriel envoyé (--sans-courriel). Utilisez « Mot de passe oublié » sur l’écran de connexion.',
  );
} else {
  const base = o['url-app']?.replace(/\/+$/, '');
  try {
    await idt.lienMotDePasse(adresse, {
      envoyer: true,
      ...(base ? { continueUrl: `${base}/connexion/` } : {}),
    });
    console.log('Courriel de définition du mot de passe envoyé.');
  } catch (e) {
    console.log(
      `Le courriel n’a pas pu être envoyé (${e.code ?? 'erreur'}). Utilisez « Mot de passe oublié » sur l’écran de connexion.`,
    );
  }
}
console.log('Ensuite : connexion, puis inscription du second facteur (TOTP) exigée pour le personnel.');
