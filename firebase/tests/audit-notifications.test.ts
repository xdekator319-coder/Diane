/**
 * audit/{id} (journal inaltérable) et notifications/{id}.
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
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { describe, it } from 'vitest';

import {
  ACTEURS,
  bd,
  environnementDeTest,
  ko,
  nouvelAudit,
  ok,
  sansRegles,
  SOUS_EMULATEUR,
  type CleActeur,
} from './outils';

describe.skipIf(!SOUS_EMULATEUR)('audit et notifications', () => {
  const t = environnementDeTest('audit-notifications');

  describe('audit/{id}', () => {
    const journaliser = (a: CleActeur, o: Record<string, unknown> = {}, id = 'n') =>
      setDoc(doc(bd(t.env, a), `audit/${id}`), nouvelAudit(ACTEURS[a].uid, ACTEURS[a].role, o));

    it.each<CleActeur>(['superadmin', 'adminZero', 'intervenant', 'accueil', 'benevole', 'beneficiaire'])(
      '%s crée une entrée valide',
      async (a) => {
        await ok(journaliser(a));
      },
    );

    it('création minimale et complète (acteurNom, details) acceptées', async () => {
      await ok(journaliser('intervenant', { cible: { type: 'export' } }, 'min'));
      await ok(
        journaliser(
          'intervenant',
          { acteurNom: 'Intervenant', details: 'Export PDF', action: 'export' },
          'max',
        ),
      );
    });

    it('usurpation de l’acteur ou du rôle refusée', async () => {
      await ko(journaliser('intervenant', { acteurId: 'superadmin' }));
      await ko(journaliser('intervenant', { acteurRole: 'superadmin' }));
    });

    it('date antidatée ou postdatée refusée (doit être l’heure serveur)', async () => {
      await ko(journaliser('intervenant', { date: Timestamp.fromMillis(Date.now() - 3600_000) }));
      await ko(journaliser('intervenant', { date: Timestamp.fromMillis(Date.now() + 3600_000) }));
    });

    it('source serveur, action inconnue, cible invalide refusées', async () => {
      await ko(journaliser('intervenant', { source: 'serveur' }));
      await ko(journaliser('intervenant', { action: 'piratage' }));
      await ko(journaliser('intervenant', { cible: 'D1' }));
      await ko(journaliser('intervenant', { cible: { type: '' } }));
      await ko(journaliser('intervenant', { cible: { type: 'dossier', autre: 'x' } }));
      await ko(journaliser('intervenant', { cible: { type: 'x'.repeat(61) } }));
    });

    it('champ supplémentaire ou trop long refusé', async () => {
      await ko(journaliser('intervenant', { ip: '127.0.0.1' }));
      await ko(journaliser('intervenant', { details: 'x'.repeat(2001) }));
      await ko(journaliser('intervenant', { acteurNom: 'x'.repeat(201) }));
    });

    it('champ obligatoire manquant refusé', async () => {
      const sansSource = nouvelAudit('interv-equipe', 'intervenant') as Record<string, unknown>;
      delete sansSource.source;
      await ko(setDoc(doc(bd(t.env, 'intervenant'), 'audit/x'), sansSource));
    });

    it('jamais de modification ni de suppression, même par le superadmin ou l’auteur', async () => {
      await ko(updateDoc(doc(bd(t.env, 'superadmin'), 'audit/a1'), { details: 'falsifié' }));
      await ko(updateDoc(doc(bd(t.env, 'intervenant'), 'audit/a1'), { action: 'connexion' }));
      await ko(deleteDoc(doc(bd(t.env, 'superadmin'), 'audit/a1')));
      await ko(deleteDoc(doc(bd(t.env, 'intervenant'), 'audit/a1')));
      // Réécriture d'une entrée existante par setDoc = mise à jour : refusée.
      await ko(
        setDoc(doc(bd(t.env, 'intervenant'), 'audit/a1'), nouvelAudit('interv-equipe', 'intervenant')),
      );
    });

    it('lecture : superadmin seulement', async () => {
      await ok(getDoc(doc(bd(t.env, 'superadmin'), 'audit/a1')));
      await ok(
        getDocs(query(collection(bd(t.env, 'superadmin'), 'audit'), where('action', '==', 'lecture'))),
      );
      await ko(getDoc(doc(bd(t.env, 'adminEtendu'), 'audit/a1')));
      await ko(getDoc(doc(bd(t.env, 'intervenant'), 'audit/a1')));
      await ko(
        getDocs(
          query(collection(bd(t.env, 'intervenant'), 'audit'), where('acteurId', '==', 'interv-equipe')),
        ),
      );
    });

    it('2FA manquant, compte inactif, claim divergent : journalisation refusée', async () => {
      await ko(journaliser('sans2fa'));
      await ko(journaliser('inactif'));
      await ko(journaliser('claimDivergent'));
      await ko(
        setDoc(doc(bd(t.env, 'claimDivergent'), 'audit/y'), nouvelAudit('claim-divergent', 'superadmin')),
      );
    });
  });

  describe('notifications/{id}', () => {
    const notification = (o: Record<string, unknown> = {}) => ({
      destinataireId: 'interv-equipe2',
      emetteurId: 'interv-equipe',
      type: 'tache',
      titre: 'Nouvelle tâche',
      lien: '/taches',
      lu: false,
      creeLe: serverTimestamp(),
      ...o,
    });

    it('lecture : le destinataire seulement (requête destinataireId == uid obligatoire)', async () => {
      await ok(getDoc(doc(bd(t.env, 'intervenant'), 'notifications/n1')));
      await ok(getDoc(doc(bd(t.env, 'beneficiaire'), 'notifications/n2')));
      await ko(getDoc(doc(bd(t.env, 'intervenant2'), 'notifications/n1')));
      await ko(getDoc(doc(bd(t.env, 'superadmin'), 'notifications/n1')));
      await ok(
        getDocs(
          query(
            collection(bd(t.env, 'intervenant'), 'notifications'),
            where('destinataireId', '==', 'interv-equipe'),
          ),
        ),
      );
      await ko(getDocs(collection(bd(t.env, 'intervenant'), 'notifications')));
    });

    it('création : personnel, champs stricts', async () => {
      await ok(setDoc(doc(bd(t.env, 'intervenant'), 'notifications/a'), notification()));
      await ok(
        setDoc(
          doc(bd(t.env, 'benevole'), 'notifications/b'),
          notification({ destinataireId: 'admin-etendu', emetteurId: 'benevole' }),
        ),
      );
      await ko(setDoc(doc(bd(t.env, 'beneficiaire'), 'notifications/c'), notification()));
      await ko(setDoc(doc(bd(t.env, 'intervenant'), 'notifications/d'), notification({ lu: true })));
      await ko(setDoc(doc(bd(t.env, 'intervenant'), 'notifications/d'), notification({ type: 'systeme' })));
      await ko(
        setDoc(
          doc(bd(t.env, 'intervenant'), 'notifications/d'),
          notification({ lien: 'https://hameconnage.test' }),
        ),
      );
      await ko(
        setDoc(
          doc(bd(t.env, 'intervenant'), 'notifications/d'),
          notification({ lien: '//hameconnage.test' }),
        ),
      );
      await ko(setDoc(doc(bd(t.env, 'intervenant'), 'notifications/d'), notification({ priorite: 'haute' })));
      await ko(
        setDoc(
          doc(bd(t.env, 'intervenant'), 'notifications/d'),
          notification({ creeLe: Timestamp.fromMillis(0) }),
        ),
      );
    });

    it('emetteurId obligatoire et égal à l’appelant', async () => {
      const db = bd(t.env, 'intervenant');
      const sansEmetteur: Record<string, unknown> = notification();
      delete sansEmetteur.emetteurId;
      await ko(setDoc(doc(db, 'notifications/e1'), sansEmetteur));
      await ko(setDoc(doc(db, 'notifications/e2'), notification({ emetteurId: 'superadmin' })));
      await ko(setDoc(doc(db, 'notifications/e3'), notification({ emetteurId: null })));
    });

    it('personnel de l’équipe → bénéficiaire titulaire (nouveau message)', async () => {
      await ok(
        setDoc(
          doc(bd(t.env, 'intervenant'), 'notifications/vb'),
          notification({
            destinataireId: 'benef',
            type: 'message',
            titre: 'Nouveau message',
            lien: '/portail/messages',
            dossierId: 'D1',
          }),
        ),
      );
    });

    describe('bénéficiaire → équipe (nouveau message)', () => {
      const versEquipe = (o: Record<string, unknown> = {}) =>
        notification({
          destinataireId: 'interv-equipe',
          emetteurId: 'benef',
          type: 'message',
          titre: 'Nouveau message',
          corps: 'Vous avez reçu un message.',
          lien: '/dossiers/fiche?id=D1&onglet=messages',
          dossierId: 'D1',
          ...o,
        });
      const creer = (
        o: Record<string, unknown> = {},
        a: 'beneficiaire' | 'autreBeneficiaire' = 'beneficiaire',
      ) => setDoc(doc(bd(t.env, a), 'notifications/b'), versEquipe(o));

      it('autorisé vers un membre de l’équipe de SON dossier', async () => {
        await ok(creer());
        await ok(
          setDoc(
            doc(bd(t.env, 'beneficiaire'), 'notifications/b2'),
            versEquipe({ destinataireId: 'interv-equipe2' }),
          ),
        );
      });

      it('type autre que message, émetteur usurpé, dossier d’un autre, destinataire hors équipe : refusés', async () => {
        await ko(creer({ type: 'tache' }));
        await ko(creer({ emetteurId: 'interv-equipe' }));
        await ko(creer({ dossierId: 'D2', destinataireId: 'interv-hors' }));
        await ko(creer({ destinataireId: 'interv-hors' }));
        await ko(creer({ destinataireId: 'superadmin' }));
        await ko(creer({ destinataireId: 'benef-autre' }));
        await ko(creer({ dossierId: 'D1' }, 'autreBeneficiaire'));
        const sansDossier: Record<string, unknown> = versEquipe();
        delete sansDossier.dossierId;
        await ko(setDoc(doc(bd(t.env, 'beneficiaire'), 'notifications/b'), sansDossier));
      });

      it('textes courts, lien interne, non lue, champs fermés', async () => {
        await ko(creer({ corps: 'x'.repeat(121) }));
        await ko(creer({ titre: 'x'.repeat(121) }));
        await ko(creer({ lien: 'https://hameconnage.test' }));
        await ko(creer({ lu: true }));
        await ko(creer({ contenu: 'Le texte du message' }));
      });

      it('module messagerie désactivé : refusé immédiatement', async () => {
        await sansRegles(t.env, (s) =>
          updateDoc(doc(s, 'config/portail'), { 'modules.messagerie.actif': false }),
        );
        await ko(creer());
      });
    });

    it('le destinataire ne modifie que `lu` et peut supprimer', async () => {
      const db = bd(t.env, 'intervenant');
      await ok(updateDoc(doc(db, 'notifications/n1'), { lu: true }));
      await ko(updateDoc(doc(db, 'notifications/n1'), { titre: 'Modifié' }));
      await ko(updateDoc(doc(db, 'notifications/n1'), { destinataireId: 'interv-hors' }));
      await ko(updateDoc(doc(bd(t.env, 'intervenant2'), 'notifications/n1'), { lu: true }));
      await ko(deleteDoc(doc(bd(t.env, 'superadmin'), 'notifications/n1')));
      await ok(deleteDoc(doc(db, 'notifications/n1')));
    });
  });
});
