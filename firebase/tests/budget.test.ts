/**
 * Budget de 1000 expressions par requête (relecture 3ᵉ passe, section 5) : les écritures légitimes les plus
 * coûteuses doivent passer, avec et sans second facteur (`config/securite.mfaObligatoire == false`, compte sans
 * second facteur : `mfaOk()` lit alors `config/securite`).
 *
 * Fiche « complète » : 20 langues, 10 téléphones, adresse, domiciliation, tous les champs facultatifs de
 * l'identité, des coordonnées et du dossier (situation, urgences des 5 domaines, urgence globale, 5 domaines,
 * ouverture, dernier contact, conservation).
 *
 * Marges mesurées (unités neutres ajoutables en tête de la règle avant le refus, 164 unités = budget entier) :
 * voir firebase/README.md. Une marge qui fond fera d'abord échouer ces tests : ne pas les affaiblir, alléger
 * les règles (formes équivalentes) ou déplacer la vérification dans l'API.
 *
 * Les allègements de creationValide reposent sur des formes équivalentes (champ requis lu directement plutôt
 * que hasAll, `matches` plutôt qu'une liste, `keys()` plutôt que `is map`) : les refus correspondants sont
 * vérifiés ici.
 */
import { arrayUnion, doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { describe, it } from 'vitest';

import {
  ACTEURS,
  auditMaj,
  bd,
  environnementDeTest,
  ko,
  nouveauDossier,
  ok,
  sansRegles,
  SOUS_EMULATEUR,
  type Acteur,
  type CleActeur,
} from './outils';

const EQUIPE_3 = ['interv-hors', 'interv-equipe', 'interv-equipe2'];

function identiteComplete() {
  return {
    nom: 'Gagnon-Tremblay',
    prenom: 'Samuel',
    nomUsage: 'Sam',
    dateNaissance: '1985-04-12',
    lieuNaissance: 'Montréal',
    genre: 'homme',
    langues: Array.from({ length: 20 }, (_, i) => `langue${i}`),
    interpretariat: true,
    langueInterpretariat: 'arabe',
  };
}

function coordonneesCompletes() {
  return {
    telephones: Array.from({ length: 10 }, (_, i) => ({
      numero: `+1 (514) 555-01${10 + i}`,
      type: 'mobile',
      principal: i === 0,
    })),
    courriel: 'sam@exemple.test',
    adresse: {
      ligne1: '123 rue Principale',
      ligne2: 'App. 4',
      ville: 'Montréal',
      province: 'QC',
      codePostal: 'H2X 1Y4',
    },
    sansDomicileFixe: false,
    adresseDomiciliation: 'Refuge, 456 rue Secondaire, Montréal',
    preferenceContact: 'courriel',
  };
}

function ficheComplete(
  uid: string,
  equipeIds: string[],
  referentId: string | null,
  o: Record<string, unknown> = {},
) {
  return nouveauDossier(uid, {
    referentId,
    equipeIds,
    situationMatrimoniale: 'separe',
    identite: identiteComplete(),
    coordonnees: coordonneesCompletes(),
    domaines: ['social', 'logement', 'insertion', 'aide_materielle', 'psychosocial'],
    urgenceGlobale: 'eleve',
    urgences: {
      logement: 'critique',
      alimentation: 'faible',
      finances_droits: 'modere',
      emploi_formation: 'eleve',
      sante_psychosocial: 'faible',
    },
    ouvertLe: serverTimestamp(),
    dernierContactLe: serverTimestamp(),
    conservationJusquau: '2032-01-01',
    ...o,
  });
}

/** Créateurs : acteur, équipe initiale, référent. */
const CREATEURS: [string, CleActeur, string[], string | null][] = [
  ['admin dossiers 1 + assignations 2, équipe de 3', 'adminD1Assign2', EQUIPE_3, 'interv-hors'],
  ['admin étendu, équipe de 3', 'adminEtendu', EQUIPE_3, 'interv-hors'],
  ['superadmin, équipe de 3', 'superadmin', EQUIPE_3, 'interv-hors'],
  ['accueil, référent seul', 'accueil', ['interv-hors'], 'interv-hors'],
  ['intervenant, lui-même référent', 'intervenant', ['interv-equipe'], 'interv-equipe'],
];

describe.skipIf(!SOUS_EMULATEUR)(
  'budget de 1000 expressions (écritures légitimes les plus coûteuses)',
  () => {
    const t = environnementDeTest('budget');

    for (const mfa of [true, false]) {
      const config = mfa ? 'second facteur présent' : 'sans second facteur, mfaObligatoire == false';
      const acteur = (a: CleActeur): Acteur => ({ ...ACTEURS[a], mfa });
      const preparer = async () => {
        if (!mfa) {
          await sansRegles(t.env, (s) => updateDoc(doc(s, 'config/securite'), { mfaObligatoire: false }));
        }
      };

      describe(config, () => {
        it.each(CREATEURS)('création d’une fiche complète : %s', async (_nom, a, equipe, referent) => {
          await preparer();
          await ok(
            setDoc(doc(bd(t.env, acteur(a)), 'dossiers/NT'), ficheComplete(ACTEURS[a].uid, equipe, referent)),
          );
        });

        it('validation d’un pré-dossier sans compte par l’accueil (lot du web)', async () => {
          await preparer();
          await sansRegles(t.env, (s) => updateDoc(doc(s, 'dossiers/P1'), { beneficiaireUid: null }));
          await ok(
            updateDoc(doc(bd(t.env, acteur('accueil')), 'dossiers/P1'), {
              statut: 'actif',
              referentId: 'interv-hors',
              equipeIds: arrayUnion('interv-hors'),
              ouvertLe: serverTimestamp(),
              ...auditMaj('accueil'),
            }),
          );
        });

        it('identité et coordonnées complètes, intervenant de l’équipe', async () => {
          await preparer();
          await ok(
            updateDoc(doc(bd(t.env, acteur('intervenant')), 'dossiers/D1'), {
              identite: identiteComplete(),
              coordonnees: coordonneesCompletes(),
              situationMatrimoniale: 'separe',
              recherche: ['gagnon', 'tremblay', 'samuel', 'sam'],
              cleDoublon: 'gagnon-tremblay|samuel|1985-04-12',
              ...auditMaj('interv-equipe'),
            }),
          );
        });
      });
    }

    // Formes équivalentes de creationValide : les refus qu'assuraient hasAll, cles(), `is map`, `in [...]`.
    describe('création : refus conservés par les formes allégées', () => {
      // `SANS` : champ retiré de la fiche (SANS n'est pas permis dans un set() sans fusion).
      const SANS = Symbol('sans');
      const creer = (o: Record<string, unknown>, a: CleActeur = 'superadmin') => {
        const f = ficheComplete(ACTEURS[a].uid, EQUIPE_3, 'interv-hors', o);
        for (const [k, v] of Object.entries(f)) if (v === SANS) delete f[k];
        return setDoc(doc(bd(t.env, a), 'dossiers/NT'), f);
      };

      it('fiche complète de référence acceptée', async () => {
        await ok(creer({}));
      });

      it('chaque champ requis manquant : refus', async () => {
        for (const champ of [
          'numero',
          'statut',
          'canal',
          'identite',
          'coordonnees',
          'recherche',
          'cleDoublon',
          'referentId',
          'equipeIds',
          'beneficiaireUid',
          'domaines',
          'creeLe',
          'creePar',
          'modifieLe',
          'modifiePar',
        ]) {
          await ko(creer({ [champ]: SANS }));
        }
        // Équipe vide sans référent : le champ referentId reste requis (null), equipeIds aussi.
        await ok(creer({ equipeIds: [], referentId: null }));
        await ko(creer({ equipeIds: [], referentId: SANS }));
        await ko(creer({ equipeIds: SANS, referentId: null }));
      });

      it('marqueur `demo` et clé inconnue refusés ; consentement absent ou nul seulement', async () => {
        await ko(creer({ demo: true }));
        await ko(creer({ inconnu: 1 }));
        await ok(creer({ consentement: SANS }));
        await ko(creer({ consentement: null }));
        await ko(creer({ consentement: { statut: 'absent', partageEquipe: false } }));
      });

      it('structures qui ne sont pas des cartes, valeurs non textuelles : refus', async () => {
        await ko(creer({ identite: 'Sam' }));
        await ko(creer({ identite: ['Sam'] }));
        await ko(creer({ coordonnees: 'x' }));
        await ko(creer({ coordonnees: { ...coordonneesCompletes(), adresse: '123 rue' } }));
        await ko(creer({ urgences: ['critique'] }));
        await ko(creer({ urgences: null }));
        await ko(creer({ numero: 251203 }));
        await ko(creer({ identite: { ...identiteComplete(), genre: 1 } }));
        await ko(creer({ identite: { ...identiteComplete(), genre: null } }));
        await ko(creer({ coordonnees: { ...coordonneesCompletes(), preferenceContact: true } }));
        await ko(creer({ situationMatrimoniale: 3 }));
        await ko(creer({ situationMatrimoniale: null }));
        await ko(creer({ situationMatrimoniale: 'marie|veuf' }));
        await ko(creer({ urgenceGlobale: 2 }));
        await ko(creer({ urgenceGlobale: 'eleve|critique' }));
        await ko(creer({ conservationJusquau: 20320101 }));
        await ok(creer({ urgenceGlobale: null, situationMatrimoniale: SANS, urgences: SANS }));
      });

      it('rôle du créateur et équipe initiale : mêmes refus', async () => {
        // Admin sans `dossiers ≥ 1`, bénévole, bénéficiaire : refus.
        await ko(creer({}, 'adminAssign2'));
        await ko(creer({}, 'benevole'));
        await ko(creer({}, 'beneficiaire'));
        // Admin `dossiers == 1` sans `assignations ≥ 2` (préréglage restreint) : pas d'équipe initiale.
        await ko(creer({}, 'adminRestreint'));
        await ok(creer({ equipeIds: [], referentId: null }, 'adminRestreint'));
        // Membre d'équipe non habilité (bénévole, accueil, inactif, inconnu) : refus.
        for (const membre of ['benevole', 'accueil', 'interv-inactif', 'inconnu']) {
          await ko(
            creer({ equipeIds: ['interv-hors', membre], referentId: 'interv-hors' }, 'adminD1Assign2'),
          );
        }
        await sansRegles(t.env, (s) =>
          updateDoc(doc(s, 'equipe/interv-equipe2'), { role: 'intervenant|admin' }),
        );
        await ko(creer({}, 'adminD1Assign2'));
        await sansRegles(t.env, (s) => updateDoc(doc(s, 'equipe/interv-equipe2'), { role: 7 }));
        await ko(creer({}, 'adminD1Assign2'));
      });
    });
  },
);
