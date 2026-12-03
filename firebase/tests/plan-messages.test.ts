/**
 * Plan d'accompagnement (objectifs, étapes, révisions), messagerie, et effet IMMÉDIAT des modules du portail
 * (planPartage, messagerie, priseRdv, depotPieces) sur les opérations du bénéficiaire.
 */
import {
  arrayUnion,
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
  CONFIG_PORTAIL,
  environnementDeTest,
  ko,
  nouveauDocument,
  nouveauMessage,
  nomProfil,
  ok,
  sansRegles,
  SOUS_EMULATEUR,
  type CleActeur,
} from './outils';

const uidDe = (a: CleActeur) => ACTEURS[a].uid;
const desactiver = (module: string) => ({ [`modules.${module}.actif`]: false }) as Record<string, unknown>;

describe.skipIf(!SOUS_EMULATEUR)('plan, messagerie et modules du portail', () => {
  const t = environnementDeTest('plan-messages');

  describe('objectifs, étapes, révisions', () => {
    const objectif = (a: CleActeur) => ({
      titre: 'Emploi',
      domaine: 'insertion',
      horizon: 'moyen',
      statut: 'actif',
      partageBeneficiaire: true,
      ordre: 2,
      ...auditCreation(uidDe(a)),
    });

    it.each<CleActeur>(['superadmin', 'adminEtendu', 'adminRestreint', 'intervenant'])(
      '%s lit le plan complet',
      async (a) => {
        const db = bd(t.env, a);
        await ok(getDoc(doc(db, 'dossiers/D1/objectifs/o2')));
        await ok(getDocs(collection(db, 'dossiers/D1/etapes')));
        await ok(getDocs(collection(db, 'dossiers/D1/planRevisions')));
      },
    );

    it.each<CleActeur>(['accueil', 'intervenantHors', 'benevole', 'adminZero', 'autreBeneficiaire'])(
      '%s ne lit pas le plan',
      async (a) => {
        const db = bd(t.env, a);
        await ko(getDoc(doc(db, 'dossiers/D1/objectifs/o1')));
        await ko(getDoc(doc(db, 'dossiers/D1/etapes/s1')));
      },
    );

    it.each<CleActeur>(['superadmin', 'adminEtendu', 'intervenant'])('%s écrit le plan', async (a) => {
      const db = bd(t.env, a);
      await ok(setDoc(doc(db, 'dossiers/D1/objectifs/n'), objectif(a)));
      await ok(updateDoc(doc(db, 'dossiers/D1/etapes/s1'), { statut: 'atteint', ...auditMaj(uidDe(a)) }));
      const revision = (parNom: string) => ({
        date: serverTimestamp(),
        commentaire: 'Révision',
        instantane: { objectifs: [], etapes: [] },
        par: uidDe(a),
        parNom,
      });
      // S-17 : `parNom` = « prénom nom » du profil, jamais un nom libre.
      await ko(setDoc(doc(db, 'dossiers/D1/planRevisions/n'), revision('X')));
      await ko(setDoc(doc(db, 'dossiers/D1/planRevisions/n'), revision(nomProfil('superadmin') + ' ')));
      await ok(setDoc(doc(db, 'dossiers/D1/planRevisions/n'), revision(nomProfil(uidDe(a)))));
    });

    it('marqueur « demo » : document démo modifiable, marqueur jamais posé ni changé par un client', async () => {
      await sansRegles(t.env, (s) => updateDoc(doc(s, 'dossiers/D1/etapes/s1'), { demo: true }));
      const db = bd(t.env, 'intervenant');
      const maj = auditMaj(uidDe('intervenant'));
      await ok(updateDoc(doc(db, 'dossiers/D1/etapes/s1'), { statut: 'atteint', ...maj }));
      await ko(updateDoc(doc(db, 'dossiers/D1/etapes/s1'), { demo: false, ...maj }));
      await ko(updateDoc(doc(db, 'dossiers/D1/etapes/s2'), { demo: true, ...maj }));
      await ko(setDoc(doc(db, 'dossiers/D1/objectifs/n'), { ...objectif('intervenant'), demo: true }));
    });

    it.each<CleActeur>(['adminRestreint', 'accueil', 'intervenantHors', 'beneficiaire'])(
      '%s n’écrit pas le plan',
      async (a) => {
        const db = bd(t.env, a);
        await ko(setDoc(doc(db, 'dossiers/D1/objectifs/n'), objectif(a)));
        await ko(
          updateDoc(doc(db, 'dossiers/D1/objectifs/o1'), {
            partageBeneficiaire: false,
            ...auditMaj(uidDe(a)),
          }),
        );
      },
    );

    it('révisions : immuables ; objectifs supprimables par les rédacteurs du plan', async () => {
      await ko(
        updateDoc(doc(bd(t.env, 'intervenant'), 'dossiers/D1/planRevisions/r1'), { commentaire: 'X' }),
      );
      await ko(deleteDoc(doc(bd(t.env, 'superadmin'), 'dossiers/D1/planRevisions/r1')));
      await ok(deleteDoc(doc(bd(t.env, 'intervenant'), 'dossiers/D1/objectifs/o2')));
      await ko(deleteDoc(doc(bd(t.env, 'adminRestreint'), 'dossiers/D1/objectifs/o1')));
    });

    it('bénéficiaire : éléments partagés seulement, jamais les révisions', async () => {
      const db = bd(t.env, 'beneficiaire');
      await ok(getDoc(doc(db, 'dossiers/D1/objectifs/o1')));
      await ok(getDoc(doc(db, 'dossiers/D1/etapes/s1')));
      await ko(getDoc(doc(db, 'dossiers/D1/objectifs/o2')));
      await ko(getDoc(doc(db, 'dossiers/D1/etapes/s2')));
      await ko(getDocs(collection(db, 'dossiers/D1/objectifs')));
      await ok(
        getDocs(query(collection(db, 'dossiers/D1/objectifs'), where('partageBeneficiaire', '==', true))),
      );
      await ok(
        getDocs(query(collection(db, 'dossiers/D1/etapes'), where('partageBeneficiaire', '==', true))),
      );
      await ko(getDoc(doc(db, 'dossiers/D1/planRevisions/r1')));
      await ko(getDoc(doc(db, 'dossiers/D2/objectifs/o1')));
    });
  });

  describe('messages', () => {
    it.each<CleActeur>(['superadmin', 'adminEtendu', 'intervenant', 'beneficiaire'])(
      '%s lit et écrit la messagerie de D1',
      async (a) => {
        const db = bd(t.env, a);
        const role = a === 'beneficiaire' ? 'beneficiaire' : 'personnel';
        await ok(getDocs(collection(db, 'dossiers/D1/messages')));
        await ok(setDoc(doc(db, 'dossiers/D1/messages/n'), nouveauMessage(uidDe(a), role)));
      },
    );

    it.each<CleActeur>(['adminRestreint', 'accueil', 'intervenantHors', 'benevole', 'autreBeneficiaire'])(
      '%s : aucun accès à la messagerie de D1',
      async (a) => {
        const db = bd(t.env, a);
        await ko(getDoc(doc(db, 'dossiers/D1/messages/m1')));
        await ko(setDoc(doc(db, 'dossiers/D1/messages/n'), nouveauMessage(uidDe(a), 'personnel')));
      },
    );

    // S-17 : nom affiché = profil de l'auteur ; Q-20 : pas de nouveau message sur un dossier fermé.
    it('auteurNom usurpé refusé ; dossier clos : plus de message, accusé de lecture permis', async () => {
      const db = bd(t.env, 'intervenant');
      await ko(
        setDoc(
          doc(db, 'dossiers/D1/messages/u1'),
          nouveauMessage('interv-equipe', 'personnel', { auteurNom: 'Direction' }),
        ),
      );
      await ko(
        setDoc(
          doc(bd(t.env, 'beneficiaire'), 'dossiers/D1/messages/u2'),
          nouveauMessage('benef', 'beneficiaire', { auteurNom: 'Test interv-equipe' }),
        ),
      );
      await sansRegles(t.env, (s) => updateDoc(doc(s, 'dossiers/D1'), { statut: 'clos' }));
      await ko(setDoc(doc(db, 'dossiers/D1/messages/u3'), nouveauMessage('interv-equipe', 'personnel')));
    });

    it('création : auteur et rôle d’auteur cohérents, pas de champ inattendu', async () => {
      await ko(
        setDoc(
          doc(bd(t.env, 'beneficiaire'), 'dossiers/D1/messages/x'),
          nouveauMessage('benef', 'personnel'),
        ),
      );
      await ko(
        setDoc(
          doc(bd(t.env, 'intervenant'), 'dossiers/D1/messages/x'),
          nouveauMessage('interv-equipe', 'beneficiaire'),
        ),
      );
      await ko(
        setDoc(
          doc(bd(t.env, 'beneficiaire'), 'dossiers/D1/messages/x'),
          nouveauMessage('interv-equipe', 'personnel'),
        ),
      );
      await ko(
        setDoc(
          doc(bd(t.env, 'beneficiaire'), 'dossiers/D1/messages/x'),
          nouveauMessage('benef', 'beneficiaire', { urgent: true }),
        ),
      );
      await ko(
        setDoc(
          doc(bd(t.env, 'beneficiaire'), 'dossiers/D1/messages/x'),
          nouveauMessage('benef', 'beneficiaire', { luPar: ['benef', 'interv-equipe'] }),
        ),
      );
      await ko(
        setDoc(
          doc(bd(t.env, 'beneficiaire'), 'dossiers/D1/messages/x'),
          nouveauMessage('benef', 'beneficiaire', { contenu: 'a'.repeat(5001) }),
        ),
      );
    });

    it('seul luPar est modifiable, par l’ajout de soi-même', async () => {
      const db = bd(t.env, 'beneficiaire');
      await ok(updateDoc(doc(db, 'dossiers/D1/messages/m1'), { luPar: arrayUnion('benef') }));
      await ko(
        updateDoc(doc(bd(t.env, 'intervenant'), 'dossiers/D1/messages/m1'), {
          luPar: arrayUnion('interv-equipe2'),
        }),
      );
      await ko(updateDoc(doc(bd(t.env, 'intervenant'), 'dossiers/D1/messages/m1'), { contenu: 'Modifié' }));
      await ko(
        updateDoc(doc(bd(t.env, 'adminEtendu'), 'dossiers/D1/messages/m1'), { luPar: ['admin-etendu'] }),
      );
      await ok(
        updateDoc(doc(bd(t.env, 'adminEtendu'), 'dossiers/D1/messages/m1'), {
          luPar: arrayUnion('admin-etendu'),
        }),
      );
    });

    it('pas de suppression', async () => {
      await ko(deleteDoc(doc(bd(t.env, 'superadmin'), 'dossiers/D1/messages/m1')));
      await ko(deleteDoc(doc(bd(t.env, 'beneficiaire'), 'dossiers/D1/messages/m1')));
    });
  });

  describe('modules du portail : désactivation à effet immédiat', () => {
    const couper = (module: string) =>
      sansRegles(t.env, (db) => updateDoc(doc(db, 'config/portail'), desactiver(module)));

    it('planPartage : lecture du plan bloquée pour le bénéficiaire, pas pour l’équipe', async () => {
      const db = bd(t.env, 'beneficiaire');
      await ok(getDoc(doc(db, 'dossiers/D1/objectifs/o1')));
      await couper('planPartage');
      await ko(getDoc(doc(db, 'dossiers/D1/objectifs/o1')));
      await ko(
        getDocs(query(collection(db, 'dossiers/D1/etapes'), where('partageBeneficiaire', '==', true))),
      );
      await ok(getDoc(doc(bd(t.env, 'intervenant'), 'dossiers/D1/objectifs/o1')));
    });

    it('messagerie : lecture, envoi et accusé de lecture bloqués pour le bénéficiaire', async () => {
      const db = bd(t.env, 'beneficiaire');
      await ok(getDoc(doc(db, 'dossiers/D1/messages/m1')));
      await couper('messagerie');
      await ko(getDoc(doc(db, 'dossiers/D1/messages/m1')));
      await ko(setDoc(doc(db, 'dossiers/D1/messages/n'), nouveauMessage('benef', 'beneficiaire')));
      await ko(updateDoc(doc(db, 'dossiers/D1/messages/m1'), { luPar: arrayUnion('benef') }));
      await ok(
        setDoc(
          doc(bd(t.env, 'intervenant'), 'dossiers/D1/messages/n'),
          nouveauMessage('interv-equipe', 'personnel'),
        ),
      );
    });

    it('priseRdv : lecture des créneaux libres bloquée pour le bénéficiaire', async () => {
      const db = bd(t.env, 'beneficiaire');
      await ok(getDoc(doc(db, 'creneaux/libre1')));
      await couper('priseRdv');
      await ko(getDoc(doc(db, 'creneaux/libre1')));
      await ko(getDocs(query(collection(db, 'creneaux'), where('statut', '==', 'libre'))));
      await ok(getDoc(doc(bd(t.env, 'accueil'), 'creneaux/libre1')));
    });

    it('depotPieces : dépôt bloqué ; consultation des pièces visibles maintenue', async () => {
      const db = bd(t.env, 'beneficiaire');
      const depot = nouveauDocument('benef', { origine: 'portail', visiblePortail: true, statut: 'depose' });
      await ok(setDoc(doc(db, 'dossiers/D1/documents/b1'), depot));
      await couper('depotPieces');
      await ko(setDoc(doc(db, 'dossiers/D1/documents/b2'), depot));
      await ok(getDoc(doc(db, 'dossiers/D1/documents/portail1')));
    });

    it('config/portail absent : modules considérés inactifs (valeur sûre)', async () => {
      await sansRegles(t.env, (s) => deleteDoc(doc(s, 'config/portail')));
      await ko(getDoc(doc(bd(t.env, 'beneficiaire'), 'dossiers/D1/messages/m1')));
      await ko(getDoc(doc(bd(t.env, 'beneficiaire'), 'dossiers/D1/objectifs/o1')));
    });

    it('réactivation : effet immédiat également', async () => {
      await couper('messagerie');
      await ko(getDoc(doc(bd(t.env, 'beneficiaire'), 'dossiers/D1/messages/m1')));
      await sansRegles(t.env, (s) => setDoc(doc(s, 'config/portail'), CONFIG_PORTAIL));
      await ok(getDoc(doc(bd(t.env, 'beneficiaire'), 'dossiers/D1/messages/m1')));
    });
  });
});
