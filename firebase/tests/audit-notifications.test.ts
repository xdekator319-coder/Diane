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
  nomProfil,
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

    it.each<CleActeur>(['superadmin', 'adminZero', 'intervenant', 'accueil', 'benevole'])(
      '%s crée une entrée valide',
      async (a) => {
        await ok(journaliser(a));
      },
    );

    // S-05 : le bénéficiaire ne journalise que ses propres actions de portail (dépôt, message, profil).
    it('bénéficiaire : actions de portail sur SON dossier ou SON compte seulement', async () => {
      const benef = (o: Record<string, unknown>, id: string) =>
        setDoc(doc(bd(t.env, 'beneficiaire'), `audit/${id}`), nouvelAudit('benef', 'beneficiaire', o));
      await ok(benef({ action: 'creation', cible: { type: 'document', id: 'x', dossierId: 'D1' } }, 'b1'));
      await ok(benef({ action: 'creation', cible: { type: 'message', id: 'x', dossierId: 'D1' } }, 'b2'));
      await ok(benef({ action: 'modification', cible: { type: 'utilisateur', id: 'benef' } }, 'b3'));
      await ok(
        benef({ action: 'modification', cible: { type: 'consentement', id: 'c', dossierId: 'D1' } }, 'b4'),
      );
      await ko(benef({ action: 'lecture' }, 'b5'));
      // S-29 : export de SES données (droit d'accès), jamais pour un autre dossier.
      await ok(benef({ action: 'export', cible: { type: 'droits', dossierId: 'D1' } }, 'b9'));
      await ko(benef({ action: 'export', cible: { type: 'droits', dossierId: 'D2' } }, 'b10'));
      await ko(benef({ action: 'export', cible: { type: 'dossier', id: 'D1', dossierId: 'D1' } }, 'b11'));
      await ko(benef({ action: 'creation', cible: { type: 'document', id: 'x', dossierId: 'D2' } }, 'b6'));
      await ko(benef({ action: 'modification', cible: { type: 'utilisateur', id: 'superadmin' } }, 'b7'));
      await ko(benef({ action: 'effacement', cible: { type: 'utilisateur', id: 'benef' } }, 'b8'));
    });

    // N-07 : un compte du portail sans dossier lié ne crée aucune entrée (écritures sans plafond).
    it('bénéficiaire sans dossier lié : aucune entrée, pas même sur son propre compte', async () => {
      const sans = (o: Record<string, unknown>, id: string) =>
        setDoc(
          doc(bd(t.env, 'beneficiaireSansDossier'), `audit/${id}`),
          nouvelAudit('benef-sans', 'beneficiaire', o),
        );
      await ko(sans({ action: 'modification', cible: { type: 'utilisateur', id: 'benef-sans' } }, 's1'));
      await ko(sans({ action: 'modification', cible: { type: 'droits', dossierId: 'D1' } }, 's2'));
      await ko(sans({ action: 'creation', cible: { type: 'message', id: 'x' } }, 's3'));
      // Titulaire auto-inscrit d'un pré-dossier (`origine: 'auto_inscription'`) : refusé aussi (N-07, passe
      // auto-inscription ; détail dans passe-auto-inscription.test.ts).
      await ko(
        setDoc(
          doc(bd(t.env, 'beneficiairePre'), 'audit/s4'),
          nouvelAudit('benef-pre', 'beneficiaire', {
            action: 'modification',
            cible: { type: 'utilisateur', id: 'benef-pre' },
          }),
        ),
      );
    });

    // S-05 : entrée forgée (action réservée au serveur, cible hors liste, nom d'acteur usurpé).
    it('entrée forgée refusée : actions serveur, cible inconnue, acteurNom usurpé', async () => {
      for (const action of ['connexion', 'permission', 'configuration', 'ari', 'effacement']) {
        await ko(journaliser('superadmin', { action }, `f-${action}`));
      }
      await ko(journaliser('intervenant', { cible: { type: 'export' } }, 'f1'));
      await ko(journaliser('intervenant', { acteurNom: 'Superadmin' }, 'f2'));
      await ko(journaliser('benevole', { action: 'export', cible: { type: 'dossier' } }, 'f3'));
    });

    it('création minimale et complète (acteurNom, details) acceptées', async () => {
      await ok(journaliser('intervenant', { cible: { type: 'statistiques' } }, 'min'));
      await ok(
        journaliser(
          'intervenant',
          { acteurNom: nomProfil('interv-equipe'), details: 'Export PDF', action: 'export' },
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
      // S-06 (test négatif de l'audit) : le bénévole ne notifie personne.
      await ko(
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

    // S-06 (test négatif de l'audit) : lien avec barre oblique inverse, espaces ou contrôles.
    it('lien : chemin interne strict (ni barre oblique inverse, ni espace, ni caractère de contrôle)', async () => {
      const db = bd(t.env, 'intervenant');
      for (const lien of ['/\\hameconnage.test', '/a\\b', '/a b', '/a\u0007', '/a\u0085', 'taches', '//x']) {
        await ko(setDoc(doc(db, 'notifications/l'), notification({ lien })));
      }
      await ok(
        setDoc(doc(db, 'notifications/l1'), notification({ lien: '/dossiers/fiche?id=D1&onglet=notes' })),
      );
      await ok(setDoc(doc(db, 'notifications/l2'), notification({ lien: '/' })));
    });

    // S-06 : le destinataire doit être lié à l'émetteur selon le type.
    it('destinataire hors périmètre ou type réservé à l’API : refusés', async () => {
      const db = bd(t.env, 'intervenant');
      // Tâche : destinataire membre actif du personnel seulement.
      await ko(setDoc(doc(db, 'notifications/p1'), notification({ destinataireId: 'benef' })));
      await ko(setDoc(doc(db, 'notifications/p2'), notification({ destinataireId: 'interv-inactif' })));
      await ko(setDoc(doc(db, 'notifications/p3'), notification({ destinataireId: 'inconnu' })));
      await ko(setDoc(doc(db, 'notifications/p4'), notification({ dossierId: 'D1' })));
      // Types réservés à l'API.
      for (const type of ['inactivite', 'rappel_rdv', 'consentement', 'systeme']) {
        await ko(setDoc(doc(db, 'notifications/p5'), notification({ type })));
      }
      // Liés à un dossier : destinataire dans l'équipe (rdv_manque, pre_dossier) ou titulaire (message).
      const lie = (o: Record<string, unknown>) =>
        notification({ type: 'rdv_manque', dossierId: 'D1', destinataireId: 'interv-equipe2', ...o });
      await ok(setDoc(doc(db, 'notifications/q1'), lie({})));
      await ko(setDoc(doc(db, 'notifications/q2'), lie({ destinataireId: 'interv-hors' })));
      await ko(setDoc(doc(db, 'notifications/q3'), lie({ dossierId: 'D2' })));
      await ko(setDoc(doc(db, 'notifications/q4'), lie({ type: 'message', destinataireId: 'benef-autre' })));
      await ko(
        setDoc(
          doc(db, 'notifications/q5'),
          lie({ type: 'echeance_document', destinataireId: 'interv-equipe2' }),
        ),
      );
      await ok(
        setDoc(doc(db, 'notifications/q6'), lie({ type: 'echeance_document', destinataireId: 'benef' })),
      );
      // Intervenant hors équipe : pas de message au titulaire d'un dossier qui n'est pas le sien.
      await ko(
        setDoc(
          doc(bd(t.env, 'intervenantHors'), 'notifications/q7'),
          lie({ type: 'message', destinataireId: 'benef', emetteurId: 'interv-hors' }),
        ),
      );
      // Accueil : pré-dossier vers le référent ; pas de tâche.
      const acc = bd(t.env, 'accueil');
      await ok(setDoc(doc(acc, 'notifications/q8'), lie({ type: 'pre_dossier', emetteurId: 'accueil' })));
      await ko(setDoc(doc(acc, 'notifications/q9'), notification({ emetteurId: 'accueil' })));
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
