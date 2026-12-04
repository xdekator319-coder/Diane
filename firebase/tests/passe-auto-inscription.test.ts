/**
 * N-07 (passe avant l'activation de l'auto-inscription) : un compte auto-inscrit (`utilisateurs/{uid}.origine ==
 * 'auto_inscription'`, écrit par l'API seule) ne crée directement ni message, ni entrée d'audit, ni notification,
 * même titulaire d'un pré-dossier ; il lit les messages et les marque « lu ». Un bénéficiaire dont le compte a été
 * créé par le personnel (sans `origine`) garde exactement ses droits. `origine` n'est modifiable par aucun client.
 */
import {
  arrayUnion,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
} from 'firebase/firestore';
import { describe, it } from 'vitest';

import {
  ACTEURS,
  auditMaj,
  bd,
  environnementDeTest,
  ilYA,
  ko,
  nouveauMessage,
  nouvelAudit,
  ok,
  sansRegles,
  SOUS_EMULATEUR,
  type CleActeur,
} from './outils';

/** Couples action / cible qu'admet `actionBeneficiaire` (cible sur le dossier lié, ou le compte lui-même). */
function couplesAudit(uid: string, dossierId: string): [string, Record<string, unknown>][] {
  return [
    ['creation', { type: 'document', id: 'x', dossierId }],
    ['creation', { type: 'message', id: 'x', dossierId }],
    ['modification', { type: 'utilisateur', id: uid }],
    ['modification', { type: 'droits', dossierId }],
    ['modification', { type: 'consentement', id: 'c', dossierId }],
    ['export', { type: 'droits', dossierId }],
  ];
}

describe.skipIf(!SOUS_EMULATEUR)(
  'compte auto-inscrit : aucune écriture directe de message, audit ou notification',
  () => {
    const t = environnementDeTest('passe-auto-inscription');

    /** Retire `origine` du profil de `benef-pre` (témoin : même compte, créé par le personnel). */
    const sansOrigine = () =>
      sansRegles(t.env, (s) => updateDoc(doc(s, 'utilisateurs/benef-pre'), { origine: deleteField() }));

    const messageP1 = async () =>
      sansRegles(t.env, (s) =>
        setDoc(doc(s, 'dossiers/P1/messages/m1'), {
          auteurId: 'accueil',
          auteurRole: 'personnel',
          auteurNom: 'Accueil',
          contenu: 'Bonjour',
          creeLe: ilYA(1),
          luPar: ['accueil'],
        }),
      );

    const notificationVers = (emetteur: string, dossierId: string, destinataireId: string) => ({
      destinataireId,
      emetteurId: emetteur,
      type: 'message',
      titre: 'Nouveau message',
      corps: 'Vous avez reçu un message.',
      lien: `/dossiers/fiche?id=${dossierId}&onglet=messages`,
      dossierId,
      lu: false,
      creeLe: serverTimestamp(),
    });

    describe('titulaire auto-inscrit d’un pré-dossier (P1)', () => {
      const pre = () => bd(t.env, 'beneficiairePre');

      it('création de message refusée (permise au même compte sans `origine`)', async () => {
        await ko(setDoc(doc(pre(), 'dossiers/P1/messages/n'), nouveauMessage('benef-pre', 'beneficiaire')));
        await sansOrigine();
        await ok(setDoc(doc(pre(), 'dossiers/P1/messages/n'), nouveauMessage('benef-pre', 'beneficiaire')));
      });

      it('entrée d’audit refusée pour chaque couple action / cible du portail', async () => {
        let i = 0;
        for (const [action, cible] of couplesAudit('benef-pre', 'P1')) {
          await ko(
            setDoc(
              doc(pre(), `audit/pre${i++}`),
              nouvelAudit('benef-pre', 'beneficiaire', { action, cible }),
            ),
          );
        }
        // Témoin : sans `origine`, les mêmes entrées sont permises (la règle refuse bien à cause d'`origine`).
        await sansOrigine();
        for (const [action, cible] of couplesAudit('benef-pre', 'P1')) {
          await ok(
            setDoc(
              doc(pre(), `audit/pre${i++}`),
              nouvelAudit('benef-pre', 'beneficiaire', { action, cible }),
            ),
          );
        }
      });

      it('notification refusée : équipe vide (pré-dossier) et aussi après l’affectation d’une équipe', async () => {
        await ko(setDoc(doc(pre(), 'notifications/n'), notificationVers('benef-pre', 'P1', 'interv-hors')));
        // L'accueil peut affecter un référent à un pré-dossier sans le valider : l'équipe vide ne suffit pas.
        await ok(
          updateDoc(doc(bd(t.env, 'accueil'), 'dossiers/P1'), {
            referentId: 'interv-hors',
            equipeIds: arrayUnion('interv-hors'),
            ...auditMaj('accueil'),
          }),
        );
        await ko(setDoc(doc(pre(), 'notifications/n'), notificationVers('benef-pre', 'P1', 'interv-hors')));
        await sansOrigine();
        await ok(setDoc(doc(pre(), 'notifications/n'), notificationVers('benef-pre', 'P1', 'interv-hors')));
      });

      it('lecture des messages et marquage « lu » (`luPar`) permis', async () => {
        await messageP1();
        await ok(getDoc(doc(pre(), 'dossiers/P1/messages/m1')));
        await ok(getDocs(collection(pre(), 'dossiers/P1/messages')));
        await ok(updateDoc(doc(pre(), 'dossiers/P1/messages/m1'), { luPar: arrayUnion('benef-pre') }));
        // Toujours seulement l'ajout de soi-même.
        await ko(updateDoc(doc(pre(), 'dossiers/P1/messages/m1'), { contenu: 'Modifié' }));
      });

      it('notification reçue : marquée « lu » une seule fois, jamais réécrite ni remise à « non lu »', async () => {
        await sansRegles(t.env, (s) =>
          setDoc(doc(s, 'notifications/recue'), {
            ...notificationVers('accueil', 'P1', 'benef-pre'),
            creeLe: ilYA(1),
          }),
        );
        await ok(updateDoc(doc(pre(), 'notifications/recue'), { lu: true }));
        await ko(updateDoc(doc(pre(), 'notifications/recue'), { lu: true }));
        await ko(updateDoc(doc(pre(), 'notifications/recue'), { lu: false }));
        // Témoin : le même compte sans `origine` bascule `lu` librement, comme tout autre destinataire.
        await sansOrigine();
        await ok(updateDoc(doc(pre(), 'notifications/recue'), { lu: false }));
        await ok(updateDoc(doc(pre(), 'notifications/recue'), { lu: false }));
      });

      it('sans dossier lié (compte auto-inscrit seul) : ni message, ni audit, ni notification', async () => {
        const sans = bd(t.env, 'beneficiaireSansDossier');
        await ko(setDoc(doc(sans, 'dossiers/P1/messages/n'), nouveauMessage('benef-sans', 'beneficiaire')));
        await ko(
          setDoc(
            doc(sans, 'audit/s'),
            nouvelAudit('benef-sans', 'beneficiaire', {
              action: 'modification',
              cible: { type: 'utilisateur', id: 'benef-sans' },
            }),
          ),
        );
        await ko(setDoc(doc(sans, 'notifications/n'), notificationVers('benef-sans', 'P1', 'interv-hors')));
      });
    });

    describe('bénéficiaire dont le compte a été créé par le personnel (D1, sans `origine`) : droits inchangés', () => {
      const benef = () => bd(t.env, 'beneficiaire');

      it('message, audit (chaque couple), notification vers l’équipe', async () => {
        await ok(setDoc(doc(benef(), 'dossiers/D1/messages/n'), nouveauMessage('benef', 'beneficiaire')));
        let i = 0;
        for (const [action, cible] of couplesAudit('benef', 'D1')) {
          await ok(
            setDoc(doc(benef(), `audit/b${i++}`), nouvelAudit('benef', 'beneficiaire', { action, cible })),
          );
        }
        await ok(setDoc(doc(benef(), 'notifications/n'), notificationVers('benef', 'D1', 'interv-equipe')));
      });

      it('lecture des messages et `luPar`', async () => {
        await ok(getDoc(doc(benef(), 'dossiers/D1/messages/m1')));
        await ok(updateDoc(doc(benef(), 'dossiers/D1/messages/m1'), { luPar: arrayUnion('benef') }));
      });

      it('personnel : message, audit et notification inchangés', async () => {
        const db = bd(t.env, 'intervenant');
        await ok(setDoc(doc(db, 'dossiers/D1/messages/p'), nouveauMessage('interv-equipe', 'personnel')));
        await ok(setDoc(doc(db, 'audit/p'), nouvelAudit('interv-equipe', 'intervenant')));
        await ok(
          setDoc(doc(db, 'notifications/p'), {
            ...notificationVers('interv-equipe', 'D1', 'benef'),
            lien: '/portail/messages',
          }),
        );
      });
    });

    describe('`origine` : jamais écrit, modifié ni retiré par un client', () => {
      const profil = (a: CleActeur) => doc(bd(t.env, a), `utilisateurs/${ACTEURS[a].uid}`);
      const contenuProfil = (uid: string) => ({
        courriel: `${uid}@exemple.test`,
        nom: uid,
        prenom: 'Test',
        role: 'beneficiaire',
        actif: true,
        creeLe: Timestamp.now(),
        creePar: 'superadmin',
        modifieLe: Timestamp.now(),
      });

      it('le titulaire auto-inscrit ne retire ni ne modifie `origine`', async () => {
        for (const a of ['beneficiairePre', 'beneficiaireSansDossier'] as const) {
          await ok(getDoc(profil(a)));
          await ko(updateDoc(profil(a), { origine: deleteField() }));
          await ko(updateDoc(profil(a), { origine: 'personnel' }));
          await ko(updateDoc(profil(a), { origine: null }));
          // Réécriture complète sans le champ, avec ou sans fusion.
          await ko(setDoc(profil(a), contenuProfil(ACTEURS[a].uid)));
          await ko(setDoc(profil(a), { origine: '' }, { merge: true }));
          await ko(deleteDoc(profil(a)));
        }
        const p = await getDoc(doc(bd(t.env, 'beneficiairePre'), 'utilisateurs/benef-pre'));
        if (p.get('origine') !== 'auto_inscription') throw new Error('origine altérée');
      });

      it('un autre compte ne l’ajoute pas, ni à lui-même ni à un tiers ; le superadmin non plus', async () => {
        await ko(updateDoc(profil('beneficiaire'), { origine: 'auto_inscription' }));
        await ko(setDoc(profil('beneficiaire'), { origine: 'x' }, { merge: true }));
        await ko(
          updateDoc(doc(bd(t.env, 'superadmin'), 'utilisateurs/benef-pre'), { origine: deleteField() }),
        );
        await ko(updateDoc(doc(bd(t.env, 'superadmin'), 'utilisateurs/benef'), { origine: 'x' }));
        // Création d'un profil neuf par le client : refusée (avec ou sans `origine`).
        await ko(
          setDoc(doc(bd(t.env, 'beneficiaireSansDossier'), 'utilisateurs/nouveau'), contenuProfil('nouveau')),
        );
      });
    });
  },
);
