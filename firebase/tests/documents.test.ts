/**
 * dossiers/{id}/documents — métadonnées des pièces (le fichier lui-même passe par l'API).
 * Lecture par sensibilité ; `fichier`/`sha256` jamais modifiables par un client ; dépôt du bénéficiaire.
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
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { describe, it } from 'vitest';

import {
  ACTEURS,
  amorcer,
  auditMaj,
  bd,
  CONFIG_PORTAIL,
  environnementDeTest,
  ko,
  nouveauDocument,
  ok,
  sansRegles,
  SOUS_EMULATEUR,
  type CleActeur,
} from './outils';

const uidDe = (a: CleActeur) => ACTEURS[a].uid;
const D1 = 'dossiers/D1/documents';

describe.skipIf(!SOUS_EMULATEUR)('dossiers/{id}/documents', () => {
  const t = environnementDeTest('documents');

  describe('lecture', () => {
    it.each<CleActeur>(['superadmin', 'adminEtendu', 'intervenant'])(
      '%s lit toutes les pièces (liste sans filtre)',
      async (a) => {
        const db = bd(t.env, a);
        await ok(getDoc(doc(db, `${D1}/admin1`)));
        await ok(getDoc(doc(db, `${D1}/sens1`)));
        await ok(getDocs(collection(db, D1)));
      },
    );

    it.each<CleActeur>(['adminRestreint', 'accueil', 'intervenantHors'])(
      '%s : pièces administratives seulement',
      async (a) => {
        const db = bd(t.env, a);
        await ok(getDoc(doc(db, `${D1}/admin1`)));
        await ko(getDoc(doc(db, `${D1}/sens1`)));
        await ko(getDoc(doc(db, `${D1}/sensPortail`)));
      },
    );

    it('accueil / admin restreint : la liste exige le filtre sensibilite == administratif', async () => {
      for (const a of ['accueil', 'adminRestreint'] as const) {
        const db = bd(t.env, a);
        await ko(getDocs(collection(db, D1)));
        await ok(getDocs(query(collection(db, D1), where('sensibilite', '==', 'administratif'))));
        await ko(getDocs(query(collection(db, D1), where('sensibilite', '==', 'sensible'))));
      }
    });

    it('bénéficiaire propriétaire : uniquement visiblePortail == true (filtre obligatoire en liste)', async () => {
      const db = bd(t.env, 'beneficiaire');
      await ok(getDoc(doc(db, `${D1}/portail1`)));
      await ok(getDoc(doc(db, `${D1}/sensPortail`)));
      await ko(getDoc(doc(db, `${D1}/admin1`)));
      await ko(getDoc(doc(db, `${D1}/sens1`)));
      await ko(getDocs(collection(db, D1)));
      await ok(getDocs(query(collection(db, D1), where('visiblePortail', '==', true))));
    });

    it('autre bénéficiaire, bénévole, admin sans accès : rien', async () => {
      await ko(getDoc(doc(bd(t.env, 'autreBeneficiaire'), `${D1}/portail1`)));
      await ko(
        getDocs(query(collection(bd(t.env, 'autreBeneficiaire'), D1), where('visiblePortail', '==', true))),
      );
      await ko(getDoc(doc(bd(t.env, 'benevole'), `${D1}/admin1`)));
      await ko(getDoc(doc(bd(t.env, 'adminZero'), `${D1}/admin1`)));
    });
  });

  describe('écriture par le personnel', () => {
    it('pièce administrative : rédacteurs de la fiche (accueil compris)', async () => {
      for (const a of ['accueil', 'adminRestreint', 'intervenant', 'superadmin'] as const) {
        await ok(
          updateDoc(doc(bd(t.env, a), 'dossiers/D1/documents/admin1'), {
            description: 'ok',
            ...auditMaj(uidDe(a)),
          }),
        );
      }
      await ok(updateDoc(doc(bd(t.env, 'accueil'), `${D1}/admin1`), { nom: 'CNI', ...auditMaj('accueil') }));
      await ko(
        updateDoc(doc(bd(t.env, 'intervenantHors'), `${D1}/admin1`), {
          nom: 'X',
          ...auditMaj('interv-hors'),
        }),
      );
    });

    it('création : chaque classe par son personnel', async () => {
      const piece = (a: CleActeur, id: string, o: Record<string, unknown> = {}) =>
        creer(a, id, nouveauDocument(uidDe(a), o));
      await ok(piece('accueil', 'a1'));
      await ko(piece('accueil', 'a2', { categorie: 'sante', sensibilite: 'sensible' }));
      await ko(piece('adminRestreint', 'a3', { categorie: 'ressources', sensibilite: 'sensible' }));
      await ok(piece('intervenant', 'a4', { categorie: 'sante', sensibilite: 'sensible' }));
      await ok(piece('adminEtendu', 'a5', { categorie: 'decision_administrative', sensibilite: 'sensible' }));
      await ko(piece('benevole', 'a6'));
      await ko(piece('intervenantHors', 'a7'));
    });

    it('la sensibilité est dérivée de la catégorie (pas de déclassement)', async () => {
      await ko(
        creer(
          'accueil',
          'x',
          nouveauDocument('accueil', { categorie: 'sante', sensibilite: 'administratif' }),
        ),
      );
      await ko(
        updateDoc(doc(bd(t.env, 'intervenant'), `${D1}/sens1`), {
          sensibilite: 'administratif',
          ...auditMaj('interv-equipe'),
        }),
      );
      await ko(
        updateDoc(doc(bd(t.env, 'accueil'), `${D1}/sens1`), { description: 'x', ...auditMaj('accueil') }),
      );
      // Recatégorisation cohérente par quelqu'un qui a les droits sur les DEUX classes : autorisée.
      await ok(
        updateDoc(doc(bd(t.env, 'intervenant'), `${D1}/sens1`), {
          categorie: 'identite',
          sensibilite: 'administratif',
          ...auditMaj('interv-equipe'),
        }),
      );
      await ko(
        updateDoc(doc(bd(t.env, 'adminRestreint'), `${D1}/admin1`), {
          categorie: 'sante',
          sensibilite: 'sensible',
          ...auditMaj('admin-restreint'),
        }),
      );
      await ko(
        updateDoc(doc(bd(t.env, 'accueil'), `${D1}/admin1`), {
          categorie: 'sante',
          sensibilite: 'sensible',
          ...auditMaj('accueil'),
        }),
      );
    });

    it('fichier, sha256, origine, alertesEnvoyees : jamais écrits par un client (même superadmin)', async () => {
      const db = bd(t.env, 'superadmin');
      const fichier = {
        taille: 1,
        mime: 'application/pdf',
        nomOriginal: 'faux.pdf',
        sha256: 'b'.repeat(64),
        televerseLe: new Date(),
      };
      await ko(updateDoc(doc(db, `${D1}/admin1`), { fichier, ...auditMaj('superadmin') }));
      await ko(
        updateDoc(doc(db, `${D1}/admin1`), { 'fichier.sha256': 'c'.repeat(64), ...auditMaj('superadmin') }),
      );
      await ko(updateDoc(doc(db, `${D1}/admin1`), { sha256: 'c'.repeat(64), ...auditMaj('superadmin') }));
      await ko(updateDoc(doc(db, `${D1}/admin1`), { origine: 'portail', ...auditMaj('superadmin') }));
      await ko(updateDoc(doc(db, `${D1}/admin1`), { alertesEnvoyees: [30], ...auditMaj('superadmin') }));
      await ko(creer('superadmin', 'x', nouveauDocument('superadmin', { fichier })));
      await ko(creer('superadmin', 'y', nouveauDocument('superadmin', { origine: 'portail' })));
    });

    it('pas de suppression côté client (l’API efface fichier et métadonnées)', async () => {
      await ko(deleteDoc(doc(bd(t.env, 'superadmin'), `${D1}/admin1`)));
      await ko(deleteDoc(doc(bd(t.env, 'intervenant'), `${D1}/sens1`)));
    });
  });

  describe('motif de refus (motifRefus)', () => {
    const refuser = (a: CleActeur, id: string, motif: unknown) =>
      updateDoc(doc(bd(t.env, a), `${D1}/${id}`), {
        statut: 'refuse',
        motifRefus: motif,
        ...auditMaj(uidDe(a)),
      });

    it('posé par le personnel habilité sur la classe de la pièce, avec le refus', async () => {
      await ok(refuser('intervenant', 'sens1', 'Document illisible'));
      await ok(refuser('accueil', 'admin1', 'Date dépassée'));
      await ko(refuser('accueil', 'sens1', 'Illisible'));
      await ko(refuser('intervenantHors', 'sens1', 'Illisible'));
      await ko(refuser('benevole', 'admin1', 'Illisible'));
    });

    it('texte de 500 caractères au plus', async () => {
      await ok(refuser('intervenant', 'admin1', 'x'.repeat(500)));
      await ko(refuser('intervenant', 'sens1', 'x'.repeat(501)));
      await ko(refuser('intervenant', 'sens1', 42));
    });

    it('seulement sur une pièce refusée : effacé quand elle repasse à « déposé » ou « validé »', async () => {
      const db = bd(t.env, 'intervenant');
      await ko(updateDoc(doc(db, `${D1}/admin1`), { motifRefus: 'Illisible', ...auditMaj('interv-equipe') }));
      await ok(refuser('intervenant', 'admin1', 'Illisible'));
      await ko(updateDoc(doc(db, `${D1}/admin1`), { statut: 'valide', ...auditMaj('interv-equipe') }));
      await ko(updateDoc(doc(db, `${D1}/admin1`), { statut: 'depose', ...auditMaj('interv-equipe') }));
      await ok(
        updateDoc(doc(db, `${D1}/admin1`), {
          statut: 'valide',
          motifRefus: deleteField(),
          ...auditMaj('interv-equipe'),
        }),
      );
      await ko(creer('intervenant', 'r1', nouveauDocument('interv-equipe', { motifRefus: 'Illisible' })));
      await ok(
        creer(
          'intervenant',
          'r2',
          nouveauDocument('interv-equipe', { statut: 'refuse', motifRefus: 'Illisible' }),
        ),
      );
    });

    it('le bénéficiaire ne peut ni le poser ni le modifier', async () => {
      await ok(refuser('intervenant', 'portail1', 'Photo floue'));
      const db = bd(t.env, 'beneficiaire');
      await ok(getDoc(doc(db, `${D1}/portail1`)));
      await ko(updateDoc(doc(db, `${D1}/portail1`), { motifRefus: 'Autre motif', ...auditMaj('benef') }));
      await ko(
        updateDoc(doc(db, `${D1}/portail1`), {
          statut: 'depose',
          motifRefus: deleteField(),
          ...auditMaj('benef'),
        }),
      );
      await ko(
        creer(
          'beneficiaire',
          'b-motif',
          nouveauDocument('benef', {
            origine: 'portail',
            visiblePortail: true,
            statut: 'depose',
            motifRefus: 'x',
          }),
        ),
      );
    });
  });

  describe('demande de pièce + notification à la personne (même lot)', () => {
    it.each<CleActeur>(['intervenant', 'accueil'])(
      '%s : pièce demandée et notification générique au bénéficiaire titulaire',
      async (a) => {
        const db = bd(t.env, a);
        const lot = writeBatch(db);
        lot.set(
          doc(db, `${D1}/demande-notif`),
          nouveauDocument(uidDe(a), { statut: 'demande', visiblePortail: true, demandePar: uidDe(a) }),
        );
        lot.set(doc(db, 'notifications/demande-notif'), {
          destinataireId: 'benef',
          emetteurId: uidDe(a),
          type: 'echeance_document',
          titre: 'Un document vous est demandé',
          corps: 'Votre équipe vous demande un document. Consultez « Mes documents » sur votre espace.',
          lien: '/portail/documents/',
          dossierId: 'D1',
          lu: false,
          creeLe: serverTimestamp(),
        });
        await ok(lot.commit());
        await ok(getDoc(doc(bd(t.env, 'beneficiaire'), 'notifications/demande-notif')));
      },
    );
  });

  describe('dépôt par le bénéficiaire (module depotPieces)', () => {
    const depot = (o: Record<string, unknown> = {}) =>
      nouveauDocument('benef', {
        origine: 'portail',
        visiblePortail: true,
        statut: 'depose',
        deposePar: 'benef',
        ...o,
      });

    it('création origine portail, visible, statut déposé', async () => {
      await ok(creer('beneficiaire', 'b1', depot()));
      await ok(creer('beneficiaire', 'b2', depot({ categorie: 'ressources', sensibilite: 'sensible' })));
    });

    it('création non conforme refusée', async () => {
      await ko(creer('beneficiaire', 'b', depot({ origine: 'equipe' })));
      await ko(creer('beneficiaire', 'b', depot({ visiblePortail: false })));
      await ko(creer('beneficiaire', 'b', depot({ statut: 'valide' })));
      await ko(creer('beneficiaire', 'b', depot({ deposePar: 'interv-equipe' })));
      await ko(creer('beneficiaire', 'b', depot({ fichier: { taille: 1 } })));
      await ko(creer('beneficiaire', 'b', depot({ demandePar: 'interv-equipe' })));
    });

    it('jamais dans le dossier d’un autre ; aucune modification ni suppression', async () => {
      await ko(setDocAutre());
      await ko(
        updateDoc(doc(bd(t.env, 'beneficiaire'), `${D1}/portail1`), {
          statut: 'valide',
          ...auditMaj('benef'),
        }),
      );
      await ko(
        updateDoc(doc(bd(t.env, 'beneficiaire'), `${D1}/portail1`), {
          'fichier.sha256': 'd'.repeat(64),
          ...auditMaj('benef'),
        }),
      );
      await ko(deleteDoc(doc(bd(t.env, 'beneficiaire'), `${D1}/portail1`)));
    });

    // R-06 : sur un pré-dossier, la fiche d'une nouvelle pièce est créée par l'API (nombre plafonné).
    it('pré-dossier : aucune création de fiche par le titulaire ; dossier en attente : permise', async () => {
      const dbPre = bd(t.env, 'beneficiairePre');
      const depotPre = (id: string) =>
        setDoc(
          doc(dbPre, `dossiers/P1/documents/${id}`),
          nouveauDocument('benef-pre', {
            origine: 'portail',
            visiblePortail: true,
            statut: 'demande',
            deposePar: 'benef-pre',
          }),
        );
      await ko(depotPre('b1'));
      await ko(depotPre('b2'));
      // Le personnel peut toujours demander une pièce sur le pré-dossier.
      await ok(
        setDoc(
          doc(bd(t.env, 'accueil'), 'dossiers/P1/documents/demande1'),
          nouveauDocument('accueil', { visiblePortail: true }),
        ),
      );
      // Le titulaire ne modifie pas non plus une fiche existante (le fichier passe par l'API).
      await ko(
        updateDoc(doc(dbPre, 'dossiers/P1/documents/demande1'), {
          statut: 'depose',
          ...auditMaj('benef-pre'),
        }),
      );
      // Pré-dossier validé en attente : création permise au titulaire.
      await sansRegles(t.env, (s) => updateDoc(doc(s, 'dossiers/P1'), { statut: 'en_attente' }));
      await ok(depotPre('b3'));
      await sansRegles(t.env, (s) => updateDoc(doc(s, 'dossiers/D1'), { statut: 'en_attente' }));
      await ok(creer('beneficiaire', 'b4', depot()));
    });

    it('module depotPieces désactivé : dépôt bloqué immédiatement', async () => {
      await amorcer(t.env, {
        portail: { modules: { ...CONFIG_PORTAIL.modules, depotPieces: { actif: false } } },
      });
      await ko(creer('beneficiaire', 'b1', depot()));
      // Le personnel n'est pas concerné par le module.
      await ok(creer('intervenant', 'p1', nouveauDocument('interv-equipe')));
    });
  });

  const creer = (a: CleActeur, id: string, donnees: Record<string, unknown>) =>
    setDoc(doc(bd(t.env, a), `${D1}/${id}`), donnees);

  const setDocAutre = () =>
    setDoc(
      doc(bd(t.env, 'beneficiaire'), 'dossiers/D2/documents/intrus'),
      nouveauDocument('benef', { origine: 'portail', visiblePortail: true, statut: 'depose' }),
    );
});
