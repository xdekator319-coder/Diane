/**
 * dossiers/{id} — fiche de base : lecture, création, mise à jour par groupes de champs, pilotage, suppression.
 * Matrice : docs/ARCHITECTURE.md §3.2, ligne `dossiers/{id}`.
 */
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { describe, it } from 'vitest';

import {
  ACTEURS,
  amorcer,
  auditMaj,
  bd,
  environnementDeTest,
  ko,
  nouveauDossier,
  ok,
  SOUS_EMULATEUR,
  type CleActeur,
} from './outils';

describe.skipIf(!SOUS_EMULATEUR)('dossiers/{id}', () => {
  const t = environnementDeTest('dossiers');
  const maj = (a: CleActeur, id: string, champs: Record<string, unknown>) =>
    updateDoc(doc(bd(t.env, a), `dossiers/${id}`), { ...champs, ...auditMaj(ACTEURS[a].uid) });

  describe('lecture', () => {
    it.each<CleActeur>([
      'superadmin',
      'adminEtendu',
      'adminRestreint',
      'accueil',
      'intervenant',
      'intervenantHors',
    ])('%s lit la fiche (partageEquipeBase = true)', async (a) => {
      await ok(getDoc(doc(bd(t.env, a), 'dossiers/D1')));
    });

    it.each<CleActeur>(['adminZero', 'adminAssign2', 'adminNotes1', 'benevole', 'autreBeneficiaire'])(
      '%s ne lit pas la fiche',
      async (a) => {
        await ko(getDoc(doc(bd(t.env, a), 'dossiers/D1')));
      },
    );

    it('bénéficiaire : son dossier uniquement', async () => {
      const db = bd(t.env, 'beneficiaire');
      await ok(getDoc(doc(db, 'dossiers/D1')));
      await ko(getDoc(doc(db, 'dossiers/D2')));
      await ko(getDoc(doc(db, 'dossiers/P1')));
    });

    it('partageEquipeBase = false : l’intervenant hors équipe ne lit plus la fiche', async () => {
      await amorcer(t.env, { securite: { partageEquipeBase: false } });
      await ko(getDoc(doc(bd(t.env, 'intervenantHors'), 'dossiers/D1')));
      await ok(getDoc(doc(bd(t.env, 'intervenantHors'), 'dossiers/D2')));
      await ok(getDoc(doc(bd(t.env, 'intervenant'), 'dossiers/D1')));
      await ok(getDoc(doc(bd(t.env, 'accueil'), 'dossiers/D1')));
    });

    it('requêtes de liste : personnel autorisé sans filtre', async () => {
      await ok(getDocs(collection(bd(t.env, 'accueil'), 'dossiers')));
      await ok(
        getDocs(
          query(collection(bd(t.env, 'adminRestreint'), 'dossiers'), where('statut', '==', 'pre_dossier')),
        ),
      );
      await ok(getDocs(collection(bd(t.env, 'intervenantHors'), 'dossiers')));
    });

    it('requêtes de liste : intervenant sans partage d’équipe → filtre equipeIds obligatoire', async () => {
      await amorcer(t.env, { securite: { partageEquipeBase: false } });
      const db = bd(t.env, 'intervenantHors');
      await ko(getDocs(collection(db, 'dossiers')));
      await ok(
        getDocs(query(collection(db, 'dossiers'), where('equipeIds', 'array-contains', 'interv-hors'))),
      );
      await ko(
        getDocs(query(collection(db, 'dossiers'), where('equipeIds', 'array-contains', 'interv-equipe'))),
      );
    });

    it('requêtes de liste : bénéficiaire → filtre beneficiaireUid == uid obligatoire', async () => {
      const db = bd(t.env, 'beneficiaire');
      await ok(getDocs(query(collection(db, 'dossiers'), where('beneficiaireUid', '==', 'benef'))));
      await ko(getDocs(collection(db, 'dossiers')));
      await ko(getDocs(query(collection(db, 'dossiers'), where('beneficiaireUid', '==', 'benef-autre'))));
    });

    it('requêtes de liste : bénévole et admin sans accès dossier → refusées', async () => {
      await ko(getDocs(collection(bd(t.env, 'benevole'), 'dossiers')));
      await ko(
        getDocs(
          query(
            collection(bd(t.env, 'benevole'), 'dossiers'),
            where('equipeIds', 'array-contains', 'benevole'),
          ),
        ),
      );
      await ko(getDocs(collection(bd(t.env, 'adminZero'), 'dossiers')));
    });
  });

  describe('création', () => {
    const creer = (a: CleActeur, o: Record<string, unknown> = {}, id = 'NOUVEAU') =>
      setDoc(doc(bd(t.env, a), `dossiers/${id}`), nouveauDossier(ACTEURS[a].uid, o));

    it.each<CleActeur>(['superadmin', 'adminEtendu', 'adminRestreint', 'intervenant', 'accueil'])(
      '%s crée une fiche valide',
      async (a) => {
        await ok(creer(a));
      },
    );

    it.each<CleActeur>(['adminZero', 'adminAssign2', 'benevole', 'beneficiaire'])(
      '%s ne crée pas de dossier',
      async (a) => {
        await ko(creer(a));
      },
    );

    it('jamais de pré-dossier côté client (statut ou canal portail), même superadmin', async () => {
      await ko(creer('superadmin', { statut: 'pre_dossier' }));
      await ko(creer('accueil', { statut: 'pre_dossier', canal: 'portail' }));
      await ko(creer('accueil', { canal: 'portail' }));
      await ko(creer('superadmin', { statut: 'clos' }));
      await ok(creer('accueil', { statut: 'en_attente' }));
    });

    it('beneficiaireUid doit être null (le lien au compte passe par l’API)', async () => {
      await ko(creer('superadmin', { beneficiaireUid: 'benef' }));
      await ko(creer('intervenant', { beneficiaireUid: 'interv-equipe' }));
    });

    it('champs d’audit : creePar = uid et horodatages serveur', async () => {
      await ko(creer('accueil', { creePar: 'superadmin' }));
      await ko(creer('accueil', { modifiePar: 'superadmin' }));
      await ko(creer('accueil', { creeLe: Timestamp.fromMillis(0) }));
    });

    it('champs obligatoires présents et typés', async () => {
      await ko(creer('accueil', { numero: 'X-1' }));
      await ko(creer('accueil', { identite: { prenom: 'Sam', langues: [], interpretariat: false } }));
      await ko(creer('accueil', { identite: { nom: 'A'.repeat(201), prenom: 'Sam' } }));
      await ko(creer('accueil', { recherche: 'pas une liste' }));
      await ko(creer('accueil', { recherche: Array.from({ length: 101 }, (_, i) => `j${i}`) }));
      await ko(creer('accueil', { statut: 'inconnu' }));
      const sansEquipe = nouveauDossier('accueil');
      delete sansEquipe.equipeIds;
      await ko(setDoc(doc(bd(t.env, 'accueil'), 'dossiers/NOUVEAU'), sansEquipe));
    });

    it('champ inattendu ou champ de clôture à la création : refusé', async () => {
      await ko(creer('superadmin', { estAdmin: true }));
      await ko(creer('superadmin', { cloture: { motif: 'autre', bilan: 'x' } }));
      await ko(creer('superadmin', { archiveLe: serverTimestamp() }));
    });

    it('le référent, s’il est défini, fait partie de equipeIds', async () => {
      await ko(creer('superadmin', { referentId: 'interv-hors', equipeIds: [] }));
      await ok(creer('superadmin', { referentId: 'interv-hors', equipeIds: ['interv-hors'] }));
    });

    it('équipe initiale : l’intervenant ne s’attribue que lui-même', async () => {
      await ok(creer('intervenant', { referentId: 'interv-equipe', equipeIds: ['interv-equipe'] }));
      await ko(creer('intervenant', { referentId: 'interv-hors', equipeIds: ['interv-hors'] }, 'N2'));
      await ko(creer('intervenant', { equipeIds: ['interv-equipe', 'interv-hors'] }, 'N3'));
    });

    it('équipe initiale : l’accueil n’attribue que le référent', async () => {
      await ok(creer('accueil', { referentId: 'interv-hors', equipeIds: ['interv-hors'] }));
      await ko(
        creer('accueil', { referentId: 'interv-hors', equipeIds: ['interv-hors', 'interv-equipe'] }, 'N2'),
      );
    });

    it('équipe initiale : un admin « fiche administrative seule » n’attribue personne', async () => {
      await ko(creer('adminRestreint', { referentId: 'interv-hors', equipeIds: ['interv-hors'] }));
      await ko(creer('adminRestreint', { equipeIds: ['admin-restreint'] }, 'N2'));
      await ok(
        creer('adminEtendu', { referentId: 'interv-hors', equipeIds: ['interv-hors', 'interv-equipe'] }),
      );
    });
  });

  describe('mise à jour', () => {
    it('intervenant de l’équipe : identité, fiche, urgences et pilotage', async () => {
      await ok(maj('intervenant', 'D1', { 'identite.nom': 'Nouveau' }));
      await ok(maj('intervenant', 'D1', { domaines: ['logement'], urgenceGlobale: 'critique' }));
      await ok(maj('intervenant', 'D1', { statut: 'en_attente' }));
      await ok(maj('intervenant', 'D1', { equipeIds: ['interv-equipe', 'interv-equipe2', 'interv-hors'] }));
    });

    it('intervenant hors équipe : ne modifie rien, pas même modifieLe', async () => {
      await ko(maj('intervenantHors', 'D1', { 'identite.nom': 'X' }));
      await ko(maj('intervenantHors', 'D1', {}));
      await ko(maj('intervenantHors', 'D1', { statut: 'clos' }));
    });

    it('impossible de s’ajouter soi-même à equipeIds hors pilotage', async () => {
      await ko(
        maj('intervenantHors', 'D1', { equipeIds: ['interv-equipe', 'interv-equipe2', 'interv-hors'] }),
      );
      await ko(
        maj('adminRestreint', 'D1', { equipeIds: ['interv-equipe', 'interv-equipe2', 'admin-restreint'] }),
      );
      await ko(maj('accueil', 'D1', { equipeIds: ['interv-equipe', 'interv-equipe2', 'accueil'] }));
    });

    it('accueil : identité, coordonnées, situation, recherche, résumé du consentement uniquement', async () => {
      await ok(maj('accueil', 'D1', { 'identite.prenom': 'Alexis', 'coordonnees.sansDomicileFixe': true }));
      await ok(
        maj('accueil', 'D1', { situationMatrimoniale: 'separe', recherche: ['tremblay'], cleDoublon: 'x' }),
      );
      await ko(maj('accueil', 'D1', { domaines: ['logement'] }));
      await ko(maj('accueil', 'D1', { urgenceGlobale: 'faible' }));
      await ok(
        maj('accueil', 'D1', {
          consentement: { statut: 'valide', partageEquipe: true, partagePartenaires: true },
        }),
      );
      await ko(maj('accueil', 'D1', { statut: 'clos' }));
      await ko(
        maj('accueil', 'D1', {
          cloture: { motif: 'autre', bilan: 'x', par: 'accueil', date: serverTimestamp() },
        }),
      );
    });

    it('résumé du consentement : rédacteurs de la fiche, forme validée', async () => {
      const c = (o: Record<string, unknown> = {}) => ({
        consentement: {
          statut: 'valide',
          partageEquipe: true,
          partagePartenaires: false,
          expireLe: '2027-12-31',
          ...o,
        },
      });
      await ok(maj('intervenant', 'D1', c()));
      await ok(maj('adminRestreint', 'D1', c({ statut: 'retire' })));
      await ok(maj('accueil', 'D1', c({ statut: 'expire' })));
      await ko(maj('accueil', 'D1', c({ statut: 'signe' })));
      await ko(maj('accueil', 'D1', c({ partageEquipe: 'oui' })));
      await ko(maj('accueil', 'D1', c({ expireLe: 'demain' })));
      await ko(maj('accueil', 'D1', c({ portee: 'totale' })));
      await ko(maj('accueil', 'D1', { consentement: 'valide' }));
      await ko(maj('intervenantHors', 'D1', c()));
      await ko(maj('benevole', 'D1', c()));
      await ko(maj('beneficiaire', 'D1', c({ statut: 'retire' })));
    });

    it('accueil : validation d’un pré-dossier (pre_dossier → actif | refuse) avec référent', async () => {
      await ok(
        maj('accueil', 'P1', {
          statut: 'actif',
          referentId: 'interv-hors',
          equipeIds: ['interv-hors'],
          ouvertLe: serverTimestamp(),
        }),
      );
      await amorcer(t.env);
      await ok(maj('accueil', 'P1', { statut: 'refuse' }));
    });

    it('accueil : aucune autre transition de statut', async () => {
      await ko(maj('accueil', 'P1', { statut: 'clos' }));
      await ko(maj('accueil', 'D1', { statut: 'refuse' }));
      await ko(maj('accueil', 'D1', { ouvertLe: serverTimestamp() }));
    });

    it('accueil : attribution du référent (l’équipe ne gagne que le nouveau référent)', async () => {
      await ok(
        maj('accueil', 'D1', {
          referentId: 'interv-hors',
          equipeIds: ['interv-equipe2', 'interv-inactif', 'interv-hors'],
        }),
      );
      await amorcer(t.env);
      await ko(maj('accueil', 'D1', { referentId: 'interv-hors', equipeIds: ['interv-hors'] }));
    });

    it('admin « fiche administrative seule » : fiche oui, urgences et pilotage non', async () => {
      await ok(maj('adminRestreint', 'D1', { 'identite.nom': 'X', domaines: ['insertion'] }));
      await ko(maj('adminRestreint', 'D1', { urgences: { logement: 'critique' } }));
      await ko(maj('adminRestreint', 'D1', { statut: 'clos' }));
      await ko(maj('adminRestreint', 'D1', { referentId: 'interv-equipe2' }));
    });

    it('admin assignations ≥ 2 sans accès dossier : pilotage seulement', async () => {
      await ok(maj('adminAssign2', 'D1', { referentId: 'interv-equipe2' }));
      await ko(maj('adminAssign2', 'D1', { 'identite.nom': 'X' }));
      await ko(maj('adminZero', 'D1', { referentId: 'interv-equipe2' }));
    });

    it('admin étendu : clôture et archivage valides', async () => {
      await ok(
        maj('adminEtendu', 'D1', {
          statut: 'clos',
          cloture: {
            motif: 'objectifs_atteints',
            bilan: 'Bilan final',
            par: 'admin-etendu',
            date: serverTimestamp(),
          },
        }),
      );
      await ok(maj('adminEtendu', 'D1', { statut: 'archive', archiveLe: serverTimestamp() }));
    });

    it('clôture mal formée refusée (signataire usurpé, motif inconnu)', async () => {
      await ko(
        maj('adminEtendu', 'D1', {
          cloture: { motif: 'autre', bilan: 'x', par: 'superadmin', date: serverTimestamp() },
        }),
      );
      await ko(
        maj('adminEtendu', 'D1', {
          cloture: { motif: 'inconnu', bilan: 'x', par: 'admin-etendu', date: serverTimestamp() },
        }),
      );
    });

    it('jamais de retour au statut pre_dossier côté client, même superadmin', async () => {
      await ko(maj('superadmin', 'D1', { statut: 'pre_dossier' }));
    });

    it.each(['numero', 'creeLe', 'creePar', 'canal', 'beneficiaireUid'])(
      'champ immuable %s : refusé même au superadmin',
      async (champ) => {
        const valeurs: Record<string, unknown> = {
          numero: 'D-999999-ZZZZ',
          creeLe: serverTimestamp(),
          creePar: 'superadmin',
          canal: 'intervenant',
          beneficiaireUid: 'benef-autre',
        };
        await ko(maj('superadmin', 'D1', { [champ]: valeurs[champ] }));
      },
    );

    it('beneficiaireUid ne peut pas être retiré ni posé', async () => {
      await ko(maj('superadmin', 'D1', { beneficiaireUid: null }));
      await ko(maj('superadmin', 'D1', { beneficiaireUid: deleteField() }));
      await ko(maj('intervenant', 'D2', { beneficiaireUid: 'interv-equipe' }));
    });

    it('champs d’audit de mise à jour obligatoires et non usurpables', async () => {
      await ko(updateDoc(doc(bd(t.env, 'intervenant'), 'dossiers/D1'), { 'identite.nom': 'X' }));
      await ko(
        updateDoc(doc(bd(t.env, 'intervenant'), 'dossiers/D1'), {
          'identite.nom': 'X',
          modifieLe: serverTimestamp(),
          modifiePar: 'superadmin',
        }),
      );
    });

    it('champ inattendu et référent hors équipe : refusés', async () => {
      await ko(maj('superadmin', 'D1', { role: 'superadmin' }));
      await ko(maj('superadmin', 'D1', { referentId: 'interv-hors' }));
    });

    it('bénéficiaire, bénévole : aucune modification', async () => {
      await ko(maj('beneficiaire', 'D1', { 'coordonnees.courriel': 'moi@exemple.test' }));
      await ko(maj('benevole', 'D1', { 'identite.nom': 'X' }));
    });
  });

  describe('suppression', () => {
    it.each<CleActeur>(['superadmin', 'adminEtendu', 'intervenant', 'accueil', 'beneficiaire'])(
      '%s : jamais de suppression côté client',
      async (a) => {
        await ko(deleteDoc(doc(bd(t.env, a), 'dossiers/D1')));
      },
    );
  });
});
