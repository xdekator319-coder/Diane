#!/usr/bin/env node
/**
 * Comptes de RECETTE pour les ÉMULATEURS uniquement (refuse toute base réelle).
 *
 * Crée un compte par rôle (super administrateur, administrateur délégué, intervenant, accueil, bénévole,
 * bénéficiaire) avec un mot de passe aléatoire commun, écrit dans `.tools/comptes-recette.json` (ignoré par
 * git, jamais affiché). Désactive l'exigence de 2FA dans `config/securite` (l'émulateur ne sert qu'aux
 * essais) et ouvre l'auto-inscription du portail.
 *
 *   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 \
 *     node scripts/comptes-recette.mjs --projet diane-dossiers-sociaux
 *
 * Enchaîner ensuite `node scripts/donnees-demo.mjs --projet …` pour les dossiers fictifs.
 */
import { randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { cheminModule } from './lib/charger-ts.mjs';

const partage = await import(cheminModule('packages', 'shared', 'src', 'index.ts'));
const { Firestore, HEURE_SERVEUR } = await import(cheminModule('apps', 'api', 'src', 'lib', 'firestore.ts'));
const { Identite } = await import(cheminModule('apps', 'api', 'src', 'lib', 'identite.ts'));

const arreter = (m) => {
  console.error(`Erreur : ${m}`);
  process.exit(1);
};

const { values: o } = parseArgs({ options: { projet: { type: 'string' } } });
const emuFs = process.env.FIRESTORE_EMULATOR_HOST;
const emuAuth = process.env.FIREBASE_AUTH_EMULATOR_HOST;
if (!emuFs || !emuAuth)
  arreter('script réservé aux émulateurs : définissez les deux variables *_EMULATOR_HOST.');
if (
  !/^(127\.0\.0\.1|localhost|\[::1\]):\d+$/.test(emuFs) ||
  !/^(127\.0\.0\.1|localhost|\[::1\]):\d+$/.test(emuAuth)
) {
  arreter('les émulateurs doivent être locaux (127.0.0.1 ou localhost).');
}
if (!o.projet) arreter('--projet est obligatoire.');

const jeton = () => 'owner';
const fs = new Firestore({ projectId: o.projet, jeton, urlBase: `http://${emuFs}/v1` });
const idt = new Identite({
  projectId: o.projet,
  jeton,
  urlBase: `http://${emuAuth}/identitytoolkit.googleapis.com`,
});

// Conforme à la politique : 12 caractères min., majuscule, minuscule, chiffre.
const motDePasse = `Rc${randomBytes(12).toString('base64url')}7a`;

const COMPTES = [
  { cle: 'superadmin', role: 'superadmin', prenom: 'Sacha', nom: 'Démo-Direction' },
  {
    cle: 'admin',
    role: 'admin',
    prenom: 'Alex',
    nom: 'Démo-Coordination',
    permissions: { dossiers: 2, notes: 1, plans: 2, assignations: 2, statistiques: 3, basculePortail: true },
    poles: ['logement', 'social'],
  },
  { cle: 'intervenant', role: 'intervenant', prenom: 'Inès', nom: 'Démo-Intervention' },
  { cle: 'accueil', role: 'accueil', prenom: 'Camille', nom: 'Démo-Accueil' },
  { cle: 'benevole', role: 'benevole', prenom: 'Bao', nom: 'Démo-Bénévolat' },
  { cle: 'beneficiaire', role: 'beneficiaire', prenom: 'Dominique', nom: 'Démo-Portail' },
];

const sortie = { motDePasse, comptes: {} };
for (const c of COMPTES) {
  const courriel = `${c.cle}@exemple.test`;
  const existant = await idt.chercherParCourriel(courriel);
  if (existant) await idt.supprimer(existant.uid);
  const uid = await idt.creerCompte({
    courriel,
    motDePasse,
    courrielVerifie: true,
    nomAffiche: `${c.prenom} ${c.nom}`,
    uid: `recette-${c.cle}`,
  });
  await idt.modifier(uid, { revendications: { role: c.role } });
  const ecritures = [
    {
      type: 'remplacer',
      chemin: `utilisateurs/${uid}`,
      donnees: {
        courriel,
        nom: c.nom,
        prenom: c.prenom,
        role: c.role,
        actif: true,
        ...(c.permissions ? { permissions: c.permissions } : {}),
        ...(c.poles ? { poles: c.poles } : {}),
        creeLe: HEURE_SERVEUR,
        creePar: uid,
        modifieLe: HEURE_SERVEUR,
        modifiePar: uid,
      },
    },
  ];
  if (c.role !== 'beneficiaire') {
    ecritures.push({
      type: 'remplacer',
      chemin: `equipe/${uid}`,
      donnees: {
        nom: c.nom,
        prenom: c.prenom,
        role: c.role,
        actif: true,
        ...(c.poles ? { poles: c.poles } : {}),
      },
    });
  }
  await fs.ecrireLot(ecritures);
  sortie.comptes[c.cle] = { courriel, uid };
}

const portail = structuredClone(partage.DEFAUT_CONFIG_PORTAIL);
portail.modules.autoInscription.actif = true;
await fs.ecrireLot([
  { type: 'remplacer', chemin: 'config/portail', donnees: portail },
  {
    type: 'remplacer',
    chemin: 'config/securite',
    donnees: { ...partage.DEFAUT_CONFIG_SECURITE, mfaObligatoire: false },
  },
  { type: 'remplacer', chemin: 'config/organisme', donnees: partage.DEFAUT_CONFIG_ORGANISME },
  { type: 'remplacer', chemin: 'config/ari', donnees: { ...partage.DEFAUT_CONFIG_ARI, actif: true } },
]);

const fichier = resolve(dirname(fileURLToPath(import.meta.url)), '..', '.tools', 'comptes-recette.json');
mkdirSync(dirname(fichier), { recursive: true });
writeFileSync(fichier, `${JSON.stringify(sortie, null, 2)}\n`);
console.log(
  `${COMPTES.length} comptes de recette créés (émulateur). Identifiants : .tools/comptes-recette.json`,
);
