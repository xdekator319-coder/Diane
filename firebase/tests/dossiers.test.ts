/**
 * dossiers/{id} — fiche de base : lecture, création, mise à jour par groupes de champs, pilotage, suppression.
 * Matrice : docs/ARCHITECTURE.md §3.2, ligne `dossiers/{id}`.
 */
import {
  arrayRemove,
  arrayUnion,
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
  writeBatch,
} from 'firebase/firestore';
import { describe, it } from 'vitest';

import {
  ACTEURS,
  amorcer,
  auditCreation,
  auditMaj,
  bd,
  environnementDeTest,
  ko,
  nouveauDossier,
  ok,
  sansRegles,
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
      // Q-08 : l'équipe s'écrit par opération élémentaire (arrayUnion / arrayRemove), jamais par tableau entier.
      await ok(maj('intervenant', 'D1', { equipeIds: arrayUnion('interv-hors') }));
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
          consentement: { statut: 'valide', partageEquipe: true, partagePartenaires: false, pieceId: 'k1' },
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
          pieceId: 'k1',
          ...o,
        },
      });
      await ok(maj('intervenant', 'D1', c()));
      await ok(maj('adminRestreint', 'D1', c({ statut: 'retire', partageEquipe: false })));
      await ok(maj('accueil', 'D1', c({ statut: 'expire', expireLe: '2025-12-31' })));
      await ko(maj('accueil', 'D1', c({ statut: 'signe' })));
      await ko(maj('accueil', 'D1', c({ partageEquipe: 'oui' })));
      await ko(maj('accueil', 'D1', c({ statut: 'expire', expireLe: 'demain' })));
      await ko(maj('accueil', 'D1', c({ portee: 'totale' })));
      await ko(maj('accueil', 'D1', c({ statut: 'retire', pieceId: 'x'.repeat(129) })));
      await ko(maj('accueil', 'D1', { consentement: 'valide' }));
      await ko(maj('intervenantHors', 'D1', c()));
      await ko(maj('benevole', 'D1', c()));
      await ko(maj('beneficiaire', 'D1', c({ statut: 'retire' })));
    });

    // N-09 : un résumé « valide » repose sur une pièce consentements/{pieceId} existante, non révoquée, conforme.
    describe('résumé « valide » adossé à une pièce (N-09)', () => {
      const valide = (o: Record<string, unknown> = {}) => ({
        consentement: {
          statut: 'valide',
          partageEquipe: true,
          partagePartenaires: false,
          pieceId: 'k1',
          ...o,
        },
      });
      const piece = (uid: string, o: Record<string, unknown> = {}) => ({
        versionTexte: '1.0',
        finalites: 'Accompagnement',
        partageEquipe: true,
        partagePartenaires: true,
        mode: 'verbal_consigne',
        signataire: 'Alex Tremblay',
        recueilliPar: uid,
        date: Timestamp.now(),
        valideJusquau: '2030-01-01',
        creeLe: serverTimestamp(),
        creePar: uid,
        ...o,
      });

      it('sans pièce, pièce absente ou identifiant invalide : refusé, même au superadmin', async () => {
        await ko(
          maj('superadmin', 'D1', {
            consentement: { statut: 'valide', partageEquipe: true, partagePartenaires: false },
          }),
        );
        await ko(maj('accueil', 'D1', valide({ pieceId: 'inexistante' })));
        await ko(maj('accueil', 'D1', valide({ pieceId: 'k1/../k2' })));
        await ko(maj('accueil', 'D1', valide({ pieceId: '' })));
        await ok(maj('accueil', 'D1', valide()));
      });

      it('pièce révoquée, partages ou échéance différents : refusé', async () => {
        await ko(maj('accueil', 'D1', valide({ partagePartenaires: true })));
        await ko(maj('accueil', 'D1', valide({ partageEquipe: false })));
        await ko(maj('accueil', 'D1', valide({ expireLe: '2030-01-01' })));
        await sansRegles(t.env, (s) =>
          updateDoc(doc(s, 'dossiers/D1/consentements/k1'), {
            revocation: { date: Timestamp.now(), par: 'accueil' },
          }),
        );
        await ko(maj('accueil', 'D1', valide()));
      });

      it('pièce et résumé dans le même lot (comme le web) : permis ; pièce révoquée dans le lot : refusé', async () => {
        const d = bd(t.env, 'intervenant');
        const lot = writeBatch(d);
        lot.set(doc(d, 'dossiers/D1/consentements/n9'), piece('interv-equipe'));
        lot.update(doc(d, 'dossiers/D1'), {
          ...valide({ pieceId: 'n9', partagePartenaires: true, expireLe: '2030-01-01' }),
          ...auditMaj('interv-equipe'),
        });
        await ok(lot.commit());
        // Révocation de n9 en laissant le résumé « valide » qui la cite (inchangé) : refus.
        await ko(
          updateDoc(doc(d, 'dossiers/D1/consentements/n9'), {
            revocation: { date: serverTimestamp(), par: 'interv-equipe' },
          }),
        );
        // Révocation d'une autre pièce (k1, non citée) : permise.
        await ok(
          updateDoc(doc(d, 'dossiers/D1/consentements/k1'), {
            revocation: { date: serverTimestamp(), par: 'interv-equipe' },
          }),
        );
        // Révocation de n9 avec un résumé `retire` dans le même lot : permis.
        const lot3 = writeBatch(d);
        lot3.update(doc(d, 'dossiers/D1/consentements/n9'), {
          revocation: { date: serverTimestamp(), par: 'interv-equipe' },
        });
        lot3.update(doc(d, 'dossiers/D1'), {
          consentement: { statut: 'retire', partageEquipe: false, partagePartenaires: false },
          ...auditMaj('interv-equipe'),
        });
        await ok(lot3.commit());
      });

      // N-09 (réserve) : pas de (re)passage à « valide » sur une pièce dont `valideJusquau` est dépassé.
      it('pièce échue : (re)passage à « valide » refusé ; pièce du jour ou sans échéance : permis', async () => {
        const jour = (decalageJours: number) =>
          new Date(Date.now() + decalageJours * 86_400_000).toISOString().slice(0, 10);
        const poserPiece = (id: string, valideJusquau: string) =>
          sansRegles(t.env, (s) =>
            setDoc(doc(s, `dossiers/D1/consentements/${id}`), {
              ...piece('accueil', { creeLe: Timestamp.now(), valideJusquau }),
              partagePartenaires: false,
            }),
          );
        await poserPiece('echue', '2020-01-01');
        await poserPiece('avantHier', jour(-2));
        await poserPiece('duJour', jour(0));
        await ko(maj('accueil', 'D1', valide({ pieceId: 'echue', expireLe: '2020-01-01' })));
        await ko(maj('superadmin', 'D1', valide({ pieceId: 'avantHier', expireLe: jour(-2) })));
        // Résumé passé à « expire » par la tâche quotidienne : pas de retour à « valide » sur la même pièce.
        await sansRegles(t.env, (s) =>
          updateDoc(doc(s, 'dossiers/D1'), {
            consentement: {
              statut: 'expire',
              partageEquipe: true,
              partagePartenaires: false,
              pieceId: 'echue',
              expireLe: '2020-01-01',
            },
          }),
        );
        await ko(maj('intervenant', 'D1', valide({ pieceId: 'echue', expireLe: '2020-01-01' })));
        await ok(maj('accueil', 'D1', valide({ pieceId: 'duJour', expireLe: jour(0) })));
        await ok(maj('accueil', 'D1', valide()));
        // Date impossible (30 février) : refus.
        await poserPiece('impossible', '2099-02-30');
        await ko(maj('accueil', 'D1', valide({ pieceId: 'impossible', expireLe: '2099-02-30' })));
      });

      it('nouvelle pièce échue écrite dans le même lot que le résumé : refusé', async () => {
        const d = bd(t.env, 'intervenant');
        const lot = writeBatch(d);
        lot.set(
          doc(d, 'dossiers/D1/consentements/n10'),
          piece('interv-equipe', { valideJusquau: '2021-06-30' }),
        );
        lot.update(doc(d, 'dossiers/D1'), {
          ...valide({ pieceId: 'n10', partagePartenaires: true, expireLe: '2021-06-30' }),
          ...auditMaj('interv-equipe'),
        });
        await ko(lot.commit());
      });

      it('résumé inchangé (données antérieures sans pieceId) : pas revalidé ; autres statuts sans pièce', async () => {
        await sansRegles(t.env, (s) =>
          updateDoc(doc(s, 'dossiers/D1'), {
            consentement: { statut: 'valide', partageEquipe: true, partagePartenaires: true },
          }),
        );
        await ok(maj('intervenant', 'D1', { 'identite.nom': 'Autre' }));
        await ok(
          maj('accueil', 'D1', {
            consentement: { statut: 'absent', partageEquipe: false, partagePartenaires: false },
          }),
        );
        await ok(
          maj('accueil', 'D1', {
            consentement: { statut: 'retire', partageEquipe: false, partagePartenaires: false },
          }),
        );
      });

      it('dossier clos : retrait d’une pièce parmi deux, le résumé reste « valide » sur l’autre', async () => {
        await sansRegles(t.env, async (s) => {
          await setDoc(doc(s, 'dossiers/D1/consentements/k2'), {
            ...piece('accueil', { creeLe: Timestamp.now() }),
            partagePartenaires: false,
            valideJusquau: '2031-01-01',
          });
          await updateDoc(doc(s, 'dossiers/D1'), {
            statut: 'clos',
            consentement: {
              statut: 'valide',
              partageEquipe: true,
              partagePartenaires: false,
              pieceId: 'k2',
              expireLe: '2031-01-01',
            },
            cloture: { motif: 'autre', bilan: 'b', par: 'superadmin', date: Timestamp.now() },
          });
        });
        const d = bd(t.env, 'accueil');
        const lot = writeBatch(d);
        lot.update(doc(d, 'dossiers/D1/consentements/k2'), {
          revocation: { date: serverTimestamp(), par: 'accueil' },
        });
        lot.update(doc(d, 'dossiers/D1'), { ...valide(), ...auditMaj('accueil') });
        await ok(lot.commit());
        // Sans pieceId : refus, même sur un dossier fermé.
        await ko(
          maj('accueil', 'D1', {
            consentement: { statut: 'valide', partageEquipe: true, partagePartenaires: false },
          }),
        );
      });
    });

    // R-01 / R-02 (variante sans fusion) : un pré-dossier encore lié à un compte du portail n'est jamais validé
    // par un client ; le web appelle d'abord POST /api/portail/acces/retrait (compte supprimé, beneficiaireUid null).
    describe('validation d’un pré-dossier lié à un compte du portail (R-01)', () => {
      const valider = (a: CleActeur, o: Record<string, unknown> = {}) =>
        maj(a, 'P1', {
          statut: 'actif',
          referentId: 'interv-hors',
          equipeIds: ['interv-hors'],
          ouvertLe: serverTimestamp(),
          ...o,
        });
      const retirerCompte = () =>
        sansRegles(t.env, (s) => updateDoc(doc(s, 'dossiers/P1'), { beneficiaireUid: null }));

      it('compte lié : `actif` et `en_attente` refusés, même courriel concordant et même au superadmin', async () => {
        // Le courriel de la fiche est celui du compte (amorçage) : sans effet, la règle ne regarde que le lien.
        await ko(valider('accueil'));
        await ko(valider('superadmin'));
        await ko(valider('adminEtendu'));
        await ko(maj('superadmin', 'P1', { statut: 'en_attente' }));
        await ko(valider('accueil', { 'coordonnees.courriel': 'benef-pre@exemple.test' }));
      });

      it('compte lié : le refus (`pre_dossier` → `refuse`) reste permis', async () => {
        await ok(maj('accueil', 'P1', { statut: 'refuse' }));
        await amorcer(t.env);
        await ok(maj('superadmin', 'P1', { statut: 'refuse' }));
      });

      it('compte lié : la fiche reste modifiable sans changer le statut', async () => {
        await ok(
          maj('accueil', 'P1', {
            'identite.nom': 'Corrigé',
            referentId: 'interv-hors',
            equipeIds: ['interv-hors'],
          }),
        );
      });

      it('compte retiré par l’API (beneficiaireUid null) : validation permise, sans contrôle du courriel', async () => {
        await sansRegles(t.env, (s) =>
          updateDoc(doc(s, 'dossiers/P1'), {
            beneficiaireUid: null,
            'coordonnees.courriel': 'autre@exemple.test',
          }),
        );
        await ok(valider('accueil'));
        await amorcer(t.env);
        await retirerCompte();
        await ok(maj('superadmin', 'P1', { statut: 'en_attente' }));
      });

      it('le client ne retire pas lui-même le compte (beneficiaireUid immuable)', async () => {
        await ko(valider('superadmin', { beneficiaireUid: null }));
        await ko(maj('accueil', 'P1', { beneficiaireUid: null }));
      });
    });

    // R-08 : un pré-dossier ne sort que vers `actif`, `en_attente` (sans compte lié) ou `refuse`.
    describe('sorties d’un pré-dossier (R-08)', () => {
      const cloture = (par: string) => ({
        statut: 'clos',
        cloture: { motif: 'autre', bilan: 'Bilan', par, date: serverTimestamp() },
      });

      it('pre_dossier → clos refusé à tout pilote, avec ou sans compte lié', async () => {
        await ko(maj('superadmin', 'P1', cloture('superadmin')));
        await ko(maj('adminEtendu', 'P1', cloture('admin-etendu')));
        await sansRegles(t.env, (s) => updateDoc(doc(s, 'dossiers/P1'), { beneficiaireUid: null }));
        await ko(maj('superadmin', 'P1', cloture('superadmin')));
      });

      it('pre_dossier → archive ou pre_dossier → clos sans clôture : refusés', async () => {
        await ko(maj('superadmin', 'P1', { statut: 'archive', archiveLe: serverTimestamp() }));
        await ko(maj('superadmin', 'P1', { statut: 'archive' }));
        await ko(maj('superadmin', 'P1', { statut: 'clos' }));
      });

      it('actif → clos et en_attente → clos : toujours permis', async () => {
        await ok(maj('superadmin', 'D1', cloture('superadmin')));
        await sansRegles(t.env, (s) => updateDoc(doc(s, 'dossiers/D2'), { statut: 'en_attente' }));
        await ok(maj('superadmin', 'D2', cloture('superadmin')));
      });
    });

    it('accueil : validation d’un pré-dossier sans compte lié (pre_dossier → actif | refuse) avec référent', async () => {
      await sansRegles(t.env, (s) => updateDoc(doc(s, 'dossiers/P1'), { beneficiaireUid: null }));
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
      await ko(maj('accueil', 'P1', { statut: 'en_attente' }));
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

  // S-02 (test négatif de l'audit) : référent et membres = personnel habilité (intervenant, admin, superadmin actifs).
  describe('équipe et référent : personnel habilité (S-02)', () => {
    const creer = (a: CleActeur, o: Record<string, unknown>, id = 'NH') =>
      setDoc(doc(bd(t.env, a), `dossiers/${id}`), nouveauDossier(ACTEURS[a].uid, o));

    it('création : référent bénéficiaire, bénévole, accueil, inactif ou inconnu refusé', async () => {
      for (const r of ['benef', 'benevole', 'accueil', 'interv-inactif', 'inconnu']) {
        await ko(creer('superadmin', { referentId: r, equipeIds: [r] }));
      }
      await ok(
        creer('superadmin', { referentId: 'interv-hors', equipeIds: ['interv-hors', 'admin-etendu'] }),
      );
    });

    it('création : au plus MAX_EQUIPE_INITIALE (3) membres', async () => {
      await ok(
        creer('adminEtendu', {
          referentId: 'interv-hors',
          equipeIds: ['interv-hors', 'interv-equipe', 'interv-equipe2'],
        }),
      );
      await ko(
        creer(
          'adminEtendu',
          {
            referentId: 'interv-hors',
            equipeIds: ['interv-hors', 'interv-equipe', 'interv-equipe2', 'superadmin'],
          },
          'NH2',
        ),
      );
    });

    it('mise à jour : référent ou membre non habilité refusé', async () => {
      await ko(maj('superadmin', 'D1', { referentId: 'benef', equipeIds: arrayUnion('benef') }));
      await ko(maj('superadmin', 'D1', { equipeIds: arrayUnion('benevole') }));
      await ko(maj('superadmin', 'D1', { equipeIds: arrayUnion('accueil') }));
      // Membre déjà présent mais inactif : ne peut pas devenir référent.
      await ko(maj('superadmin', 'D1', { referentId: 'interv-inactif' }));
      await ok(maj('superadmin', 'D1', { referentId: 'interv-equipe2' }));
    });
  });

  // Q-08 : opérations élémentaires sur l'équipe ; un tableau périmé ne réintroduit personne.
  describe('équipe : opérations élémentaires (Q-08)', () => {
    it('un ajout et un retrait par écriture (S-02) ; remplacement du référent', async () => {
      await ok(maj('superadmin', 'D1', { equipeIds: arrayUnion('interv-hors') }));
      await ko(maj('superadmin', 'D1', { equipeIds: arrayUnion('admin-etendu', 'superadmin') }));
      // Plusieurs retraits d'un coup : refusés ; un par écriture : permis.
      await ko(maj('superadmin', 'D1', { equipeIds: arrayRemove('interv-inactif', 'interv-hors') }));
      await ko(maj('intervenant', 'D1', { equipeIds: ['interv-equipe'], referentId: 'interv-equipe' }));
      await ok(maj('superadmin', 'D1', { equipeIds: arrayRemove('interv-inactif') }));
      await ok(maj('superadmin', 'D1', { equipeIds: arrayRemove('interv-hors') }));
      // Remplacement du référent : gagne le nouveau, perd l'ancien, dans la même écriture.
      await ok(
        maj('superadmin', 'D1', {
          referentId: 'admin-etendu',
          equipeIds: ['interv-equipe2', 'admin-etendu'],
        }),
      );
    });

    it('remplacement du référent écrit comme le web : arrayUnion puis arrayRemove dans un même lot', async () => {
      const d = bd(t.env, 'superadmin');
      const lot = writeBatch(d);
      lot.update(doc(d, 'dossiers/D1'), {
        referentId: 'admin-etendu',
        equipeIds: arrayUnion('admin-etendu'),
        ...auditMaj(ACTEURS.superadmin.uid),
      });
      lot.update(doc(d, 'dossiers/D1'), { equipeIds: arrayRemove('interv-equipe') });
      await ok(lot.commit());
      // Même forme, mais retrait d'un autre membre que l'ancien référent : refus.
      const lot2 = writeBatch(d);
      lot2.update(doc(d, 'dossiers/D1'), {
        referentId: 'interv-hors',
        equipeIds: arrayUnion('interv-hors'),
        ...auditMaj(ACTEURS.superadmin.uid),
      });
      lot2.update(doc(d, 'dossiers/D1'), { equipeIds: arrayRemove('interv-equipe2') });
      await ko(lot2.commit());
    });

    it('tableau recalculé hors ligne : réintroduction d’un membre retiré refusée', async () => {
      // Session A retire interv-equipe2 ; session B, partie de l'ancien tableau, ajoute interv-hors.
      await ok(maj('superadmin', 'D1', { equipeIds: arrayRemove('interv-equipe2') }));
      await ko(
        maj('superadmin', 'D1', {
          equipeIds: ['interv-equipe', 'interv-equipe2', 'interv-inactif', 'interv-hors'],
        }),
      );
      // Ajout + retrait d'un autre membre que l'ancien référent : refusé.
      await ko(maj('superadmin', 'D1', { equipeIds: ['interv-equipe', 'interv-hors'] }));
      // Le nouveau référent doit être le seul ajout.
      await ko(
        maj('superadmin', 'D1', {
          referentId: 'interv-hors',
          equipeIds: arrayUnion('interv-hors', 'admin-etendu'),
        }),
      );
      await ko(
        maj('superadmin', 'D1', { referentId: 'interv-inactif', equipeIds: arrayUnion('interv-hors') }),
      );
    });
  });

  // S-16 (test négatif de l'audit) : schéma fermé de identite / coordonnees / urgences / domaines.
  describe('schéma de la fiche (S-16)', () => {
    const creer = (o: Record<string, unknown>, id = 'NS') =>
      setDoc(doc(bd(t.env, 'superadmin'), `dossiers/${id}`), nouveauDossier('superadmin', o));
    const id = { nom: 'Gagnon', prenom: 'Sam', langues: ['fr'], interpretariat: false };

    it('clés supplémentaires refusées dans identite et coordonnees', async () => {
      await ko(creer({ identite: { ...id, nas: '000' } }));
      await ko(creer({ coordonnees: { telephones: [], sansDomicileFixe: true, notesLibres: 'x' } }));
      await ko(creer({ coordonnees: { telephones: [], adresse: { ligne1: 'x', pays: 'y' } } }));
      await ko(maj('intervenant', 'D1', { 'identite.surnom': 'X' }));
      await ko(maj('intervenant', 'D1', { 'coordonnees.secret': 'X' }));
    });

    it('types et tailles des champs imbriqués', async () => {
      await ko(creer({ identite: { ...id, nom: '' } }));
      await ko(creer({ identite: { ...id, nom: 'x'.repeat(201) } }));
      await ko(creer({ identite: { ...id, genre: 'inconnu' } }));
      await ko(creer({ identite: { ...id, dateNaissance: '01/01/2000' } }));
      await ko(creer({ identite: { ...id, interpretariat: 'oui' } }));
      await ko(creer({ identite: { ...id, langues: [{ code: 'fr' }] } }));
      await ko(creer({ identite: { ...id, langues: ['x'.repeat(61)] } }));
      await ko(creer({ identite: { ...id, langues: Array.from({ length: 21 }, (_, i) => `l${i}`) } }));
      await ok(creer({ identite: { ...id, langues: Array.from({ length: 20 }, (_, i) => `l${i}`) } }));
      await ko(creer({ coordonnees: { telephones: [], courriel: 'x'.repeat(255) } }, 'NS2'));
      await ko(
        creer(
          { coordonnees: { telephones: Array(11).fill({ numero: '1', type: 'mobile', principal: false }) } },
          'NS2',
        ),
      );
      await ko(creer({ coordonnees: { telephones: [], preferenceContact: 'pigeon' } }, 'NS2'));
      await ko(creer({ coordonnees: { telephones: [], adresseDomiciliation: 'x'.repeat(2001) } }, 'NS2'));
    });

    // Budget de 1000 expressions : la création la plus coûteuse admise (3 membres, 10 numéros, 20 langues) passe.
    // Le contenu des numéros n'est pas validé par les règles (mesuré : hors budget, voir coordonneesValides).
    it('budget : création avec 3 membres, 10 téléphones et 20 langues', async () => {
      const dix = Array.from({ length: 10 }, (_, i) => ({
        numero: `+1 (514) 555-01${10 + i}`,
        type: 'mobile',
        principal: i === 0,
      }));
      await ok(
        setDoc(
          doc(bd(t.env, 'adminEtendu'), 'dossiers/NT'),
          nouveauDossier('admin-etendu', {
            referentId: 'interv-hors',
            equipeIds: ['interv-hors', 'interv-equipe', 'interv-equipe2'],
            identite: { ...id, langues: Array.from({ length: 20 }, (_, i) => `l${i}`) },
            coordonnees: { telephones: dix, sansDomicileFixe: false, courriel: 'a@exemple.test' },
            urgences: { logement: 'critique', alimentation: 'faible' },
          }),
        ),
      );
    });

    it('domaines et urgences fermés', async () => {
      await ko(creer({ domaines: ['inconnu'] }));
      await ko(creer({ urgences: { logement: 'extreme' } }));
      await ko(creer({ urgences: { astrologie: 'faible' } }));
      await ok(creer({ urgences: { logement: 'critique', sante_psychosocial: 'faible' } }));
      await ko(maj('intervenant', 'D1', { urgences: { logement: 'apocalyptique' } }));
    });

    it('le consentement ne naît jamais « valide » avec la fiche', async () => {
      await ko(creer({ consentement: { statut: 'valide', partageEquipe: true, partagePartenaires: false } }));
      await ko(creer({ consentement: { statut: 'absent', partageEquipe: true, partagePartenaires: false } }));
    });
  });

  // Q-20 : dossier clos, archivé ou refusé en lecture seule, sauf transitions de pilotage prévues.
  describe('dossier fermé (Q-20)', () => {
    const fermer = (id: string, o: Record<string, unknown>) =>
      sansRegles(t.env, (s) => updateDoc(doc(s, `dossiers/${id}`), o));

    it('dossier clos : fiche, équipe et sous-collections figées', async () => {
      await fermer('D1', { statut: 'clos' });
      await ko(maj('intervenant', 'D1', { 'identite.nom': 'X' }));
      await ko(maj('superadmin', 'D1', { equipeIds: arrayUnion('interv-hors') }));
      await ko(maj('superadmin', 'D1', { statut: 'en_attente' }));
      await ko(
        setDoc(doc(bd(t.env, 'intervenant'), 'dossiers/D1/contacts/c9'), {
          nom: 'X',
          lien: 'ami',
          role: 'urgence',
          ...auditCreation('interv-equipe'),
        }),
      );
    });

    it('dossier clos : réouverture, archivage, prolongation et retrait de consentement permis', async () => {
      await fermer('D1', {
        statut: 'clos',
        consentement: { statut: 'valide', partageEquipe: true, partagePartenaires: false },
        cloture: { motif: 'autre', bilan: 'b', par: 'superadmin', date: Timestamp.now() },
      });
      await ok(
        maj('accueil', 'D1', {
          consentement: { statut: 'retire', partageEquipe: false, partagePartenaires: false },
        }),
      );
      await ko(
        maj('accueil', 'D1', {
          consentement: { statut: 'valide', partageEquipe: true, partagePartenaires: true },
        }),
      );
      await ok(maj('adminEtendu', 'D1', { conservationJusquau: '2035-01-01' }));
      await ok(maj('adminEtendu', 'D1', { statut: 'archive', archiveLe: serverTimestamp() }));
      await ko(maj('intervenant', 'D1', { 'identite.nom': 'X' }));
      await ok(
        maj('superadmin', 'D1', { statut: 'actif', archiveLe: deleteField(), cloture: deleteField() }),
      );
      await ok(maj('intervenant', 'D1', { 'identite.nom': 'X' }));
    });

    // Q-04 : la clôture précédente est archivée intégralement dans `clotures`, dans le lot de la réouverture.
    it('clotures : copie exacte de la clôture, dans le lot de la réouverture, pilotes seulement', async () => {
      const date = Timestamp.fromMillis(Date.now() - 86_400_000);
      const bilan = 'b'.repeat(15000);
      await fermer('D1', { statut: 'clos', cloture: { motif: 'autre', bilan, par: 'admin-etendu', date } });
      const entree = (o: Record<string, unknown> = {}) => ({
        date,
        motif: 'autre',
        bilan,
        par: 'admin-etendu',
        rouvertLe: serverTimestamp(),
        rouvertPar: 'interv-equipe',
        ...o,
      });
      const db = bd(t.env, 'intervenant');
      const rouvrir = (o: Record<string, unknown> = {}, acteur: CleActeur = 'intervenant', id = 'c1') => {
        const d = bd(t.env, acteur);
        const lot = writeBatch(d);
        lot.update(doc(d, 'dossiers/D1'), {
          statut: 'actif',
          cloture: deleteField(),
          ...auditMaj(ACTEURS[acteur].uid),
        });
        lot.set(doc(d, `dossiers/D1/clotures/${id}`), entree({ rouvertPar: ACTEURS[acteur].uid, ...o }));
        return lot.commit();
      };
      // N-16 : identifiant automatique du SDK seulement (20 alphanumériques).
      const auto = 'Ab3dEf6hIj9lMn2pQr5t';
      await ko(rouvrir({}, 'intervenant', 'c1'));
      await ko(rouvrir({}, 'intervenant', 'Ab3dEf6hIj9lMn2pQr5'));
      await ko(rouvrir({}, 'intervenant', 'Ab3dEf6hIj9lMn2pQr5t-'));
      // Sans réouverture dans le même lot : refus.
      await ko(setDoc(doc(db, 'dossiers/D1/clotures/x'), entree()));
      // Copie altérée, champ supplémentaire, auteur usurpé : refus.
      await ko(rouvrir({ bilan: 'autre bilan' }, 'intervenant', auto));
      await ko(rouvrir({ motif: 'demenagement' }, 'intervenant', auto));
      await ko(rouvrir({ note: 'x' }, 'intervenant', auto));
      await ko(rouvrir({ rouvertPar: 'superadmin' }, 'intervenant', auto));
      // Non-pilote (accueil) : refus.
      await ko(rouvrir({}, 'accueil', auto));
      await ok(rouvrir({}, 'intervenant', auto));
      // Lecture : droits « sensible » ; jamais de modification ni de suppression.
      await ok(getDoc(doc(db, `dossiers/D1/clotures/${auto}`)));
      await ko(getDoc(doc(bd(t.env, 'accueil'), `dossiers/D1/clotures/${auto}`)));
      await ko(updateDoc(doc(bd(t.env, 'superadmin'), `dossiers/D1/clotures/${auto}`), { bilan: 'x' }));
      await ko(deleteDoc(doc(bd(t.env, 'superadmin'), `dossiers/D1/clotures/${auto}`)));
    });

    it('dossier refusé : aucune écriture client', async () => {
      await fermer('D1', { statut: 'refuse' });
      await ko(maj('superadmin', 'D1', { statut: 'actif' }));
      await ko(maj('superadmin', 'D1', { 'identite.nom': 'X' }));
    });

    it('dossier ouvert : pas d’archivage direct ni de clôture sans statut clos', async () => {
      await ko(maj('superadmin', 'D1', { statut: 'archive', archiveLe: serverTimestamp() }));
      await ko(maj('superadmin', 'D1', { archiveLe: serverTimestamp() }));
      await ko(
        maj('superadmin', 'D1', {
          cloture: { motif: 'autre', bilan: 'b', par: 'superadmin', date: serverTimestamp() },
        }),
      );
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
