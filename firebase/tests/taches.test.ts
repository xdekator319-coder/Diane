/**
 * taches/{id} — l'assigné (bénévole compris) lit ses tâches et ne touche qu'à l'avancement ;
 * admin assignations == 1 limité à ses pôles.
 */
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { describe, it } from 'vitest';

import {
  ACTEURS,
  auditCreation,
  auditMaj,
  bd,
  environnementDeTest,
  ko,
  ok,
  SOUS_EMULATEUR,
  type CleActeur,
} from './outils';

const uidDe = (a: CleActeur) => ACTEURS[a].uid;

describe.skipIf(!SOUS_EMULATEUR)('taches/{id}', () => {
  const t = environnementDeTest('taches');

  const tache = (a: CleActeur, o: Record<string, unknown> = {}) => ({
    titre: 'Accompagner à la banque alimentaire',
    type: 'mission_benevole',
    assigneIds: ['benevole'],
    assigneNoms: ['Bénévole'],
    pole: 'logement',
    consignes: 'Rendez-vous à 9 h',
    statut: 'a_faire',
    ...auditCreation(uidDe(a)),
    ...o,
  });

  describe('lecture', () => {
    it('bénévole : ses tâches seulement, requête assigneIds array-contains obligatoire', async () => {
      const db = bd(t.env, 'benevole');
      await ok(getDoc(doc(db, 'taches/tLogement')));
      await ko(getDoc(doc(db, 'taches/tInsertion')));
      await ok(getDocs(query(collection(db, 'taches'), where('assigneIds', 'array-contains', 'benevole'))));
      await ko(getDocs(collection(db, 'taches')));
    });

    it('intervenant : tâches assignées ou créées', async () => {
      await ok(getDoc(doc(bd(t.env, 'intervenant'), 'taches/tInsertion')));
      await ok(getDoc(doc(bd(t.env, 'intervenant'), 'taches/tInterv')));
      await ko(getDoc(doc(bd(t.env, 'intervenant'), 'taches/tLogement')));
      await ok(
        getDocs(
          query(collection(bd(t.env, 'intervenant'), 'taches'), where('creePar', '==', 'interv-equipe')),
        ),
      );
      await ko(getDocs(collection(bd(t.env, 'intervenant'), 'taches')));
    });

    it('superadmin et admin assignations ≥ 2 : toutes les tâches', async () => {
      await ok(getDocs(collection(bd(t.env, 'superadmin'), 'taches')));
      await ok(getDocs(collection(bd(t.env, 'adminEtendu'), 'taches')));
      await ok(getDoc(doc(bd(t.env, 'adminAssign2'), 'taches/tRestreint')));
    });

    it('admin assignations == 1 : tâches de ses pôles ou qu’il a créées', async () => {
      const db = bd(t.env, 'adminRestreint');
      await ok(getDoc(doc(db, 'taches/tLogement')));
      await ok(getDoc(doc(db, 'taches/tRestreint')));
      await ko(getDoc(doc(db, 'taches/tInsertion')));
      await ko(getDoc(doc(db, 'taches/tInterv')));
      await ko(getDocs(collection(db, 'taches')));
      await ok(getDocs(query(collection(db, 'taches'), where('pole', '==', 'logement'))));
      await ok(getDocs(query(collection(db, 'taches'), where('pole', 'in', ['logement']))));
      await ko(getDocs(query(collection(db, 'taches'), where('pole', '==', 'insertion'))));
      await ok(getDocs(query(collection(db, 'taches'), where('creePar', '==', 'admin-restreint'))));
    });

    it('bénéficiaire, admin sans assignations, accueil non concerné : refusés', async () => {
      await ko(getDoc(doc(bd(t.env, 'beneficiaire'), 'taches/tLogement')));
      await ko(
        getDocs(
          query(
            collection(bd(t.env, 'beneficiaire'), 'taches'),
            where('assigneIds', 'array-contains', 'benef'),
          ),
        ),
      );
      await ko(getDoc(doc(bd(t.env, 'adminZero'), 'taches/tLogement')));
      await ko(getDoc(doc(bd(t.env, 'accueil'), 'taches/tLogement')));
    });
  });

  describe('création', () => {
    it.each<CleActeur>(['superadmin', 'adminEtendu', 'intervenant'])('%s crée une tâche', async (a) => {
      await ok(setDoc(doc(bd(t.env, a), 'taches/n'), tache(a)));
    });

    it('admin assignations == 1 : pôle obligatoire, parmi les siens, sans dossier', async () => {
      const db = bd(t.env, 'adminRestreint');
      await ok(setDoc(doc(db, 'taches/a'), tache('adminRestreint')));
      await ko(setDoc(doc(db, 'taches/b'), tache('adminRestreint', { pole: 'insertion' })));
      const sansPole = tache('adminRestreint');
      delete (sansPole as Record<string, unknown>).pole;
      await ko(setDoc(doc(db, 'taches/c'), sansPole));
      await ko(setDoc(doc(db, 'taches/d'), tache('adminRestreint', { dossierId: 'D1' })));
    });

    it.each<CleActeur>(['adminZero', 'accueil', 'benevole', 'beneficiaire'])(
      '%s ne crée pas de tâche',
      async (a) => {
        await ko(setDoc(doc(bd(t.env, a), 'taches/n'), tache(a)));
      },
    );

    it('validation : creePar usurpé, statut inconnu, champ inattendu, avancement prérempli', async () => {
      const db = bd(t.env, 'intervenant');
      await ko(setDoc(doc(db, 'taches/x'), tache('intervenant', { creePar: 'superadmin' })));
      await ko(setDoc(doc(db, 'taches/x'), tache('intervenant', { statut: 'perdue' })));
      await ko(setDoc(doc(db, 'taches/x'), tache('intervenant', { notesDossier: 'confidentiel' })));
      await ko(setDoc(doc(db, 'taches/x'), tache('intervenant', { commentaireAssigne: 'fait' })));
    });
  });

  describe('mise à jour', () => {
    it('l’assigné (bénévole) ne modifie que statut, commentaireAssigne, termineLe', async () => {
      const db = bd(t.env, 'benevole');
      await ok(updateDoc(doc(db, 'taches/tLogement'), { statut: 'en_cours', ...auditMaj('benevole') }));
      await ok(
        updateDoc(doc(db, 'taches/tLogement'), {
          statut: 'terminee',
          commentaireAssigne: '12 colis distribués',
          termineLe: serverTimestamp(),
          ...auditMaj('benevole'),
        }),
      );
      await ko(updateDoc(doc(db, 'taches/tLogement'), { consignes: 'Autre', ...auditMaj('benevole') }));
      await ko(
        updateDoc(doc(db, 'taches/tLogement'), {
          assigneIds: ['benevole', 'interv-hors'],
          ...auditMaj('benevole'),
        }),
      );
      await ko(updateDoc(doc(db, 'taches/tLogement'), { dossierId: 'D1', ...auditMaj('benevole') }));
      await ko(updateDoc(doc(db, 'taches/tInsertion'), { statut: 'terminee', ...auditMaj('benevole') }));
    });

    it('gestionnaires : superadmin, admin ≥ 2, créateur intervenant, admin de pôle sur son pôle', async () => {
      await ok(
        updateDoc(doc(bd(t.env, 'adminEtendu'), 'taches/tInsertion'), {
          titre: 'Nouveau',
          ...auditMaj('admin-etendu'),
        }),
      );
      await ok(
        updateDoc(doc(bd(t.env, 'intervenant'), 'taches/tInterv'), {
          assigneIds: ['interv-hors'],
          ...auditMaj('interv-equipe'),
        }),
      );
      await ok(
        updateDoc(doc(bd(t.env, 'adminRestreint'), 'taches/tLogement'), {
          consignes: 'X',
          ...auditMaj('admin-restreint'),
        }),
      );
      await ko(
        updateDoc(doc(bd(t.env, 'adminRestreint'), 'taches/tLogement'), {
          pole: 'insertion',
          ...auditMaj('admin-restreint'),
        }),
      );
      await ko(
        updateDoc(doc(bd(t.env, 'adminRestreint'), 'taches/tInsertion'), {
          titre: 'X',
          ...auditMaj('admin-restreint'),
        }),
      );
      await ko(
        updateDoc(doc(bd(t.env, 'intervenantHors'), 'taches/tInterv'), {
          titre: 'X',
          ...auditMaj('interv-hors'),
        }),
      );
      await ko(
        updateDoc(doc(bd(t.env, 'superadmin'), 'taches/tLogement'), {
          creePar: 'superadmin',
          ...auditMaj('superadmin'),
        }),
      );
    });

    it('pas de suppression (statut annulée)', async () => {
      await ko(deleteDoc(doc(bd(t.env, 'superadmin'), 'taches/tLogement')));
      await ko(deleteDoc(doc(bd(t.env, 'benevole'), 'taches/tLogement')));
    });
  });

  describe('cloisonnement du bénévole', () => {
    it('aucun dossier ni sous-collection, même liés à sa tâche', async () => {
      const db = bd(t.env, 'benevole');
      for (const chemin of [
        'dossiers/D1',
        'dossiers/D1/contacts/c1',
        'dossiers/D1/foyer/f1',
        'dossiers/D1/consentements/k1',
        'dossiers/D1/evaluations/e1',
        'dossiers/D1/historique/h1',
        'dossiers/D1/documents/admin1',
        'dossiers/D1/notes/equipe1',
        'dossiers/D1/objectifs/o1',
        'dossiers/D1/etapes/s1',
        'dossiers/D1/orientations/or1',
        'dossiers/D1/messages/m1',
        'dossiers/D1/interne/controle',
      ]) {
        await ko(getDoc(doc(db, chemin)));
      }
    });
  });
});
