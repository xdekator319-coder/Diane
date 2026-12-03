/**
 * Sous-collections du dossier : contacts, foyer, consentements, évaluations, historique, orientations, interne.
 * Matrice : docs/ARCHITECTURE.md §3.2.
 */
import {
  collection,
  deleteDoc,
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
  auditCreation,
  auditMaj,
  bd,
  environnementDeTest,
  ko,
  ok,
  sansRegles,
  SOUS_EMULATEUR,
  type CleActeur,
} from './outils';

const uidDe = (a: CleActeur) => ACTEURS[a].uid;

describe.skipIf(!SOUS_EMULATEUR)('sous-collections du dossier', () => {
  const t = environnementDeTest('sous-collections');

  describe('contacts et foyer', () => {
    const contact = (a: CleActeur) => ({
      nom: 'Voisin',
      lien: 'voisin',
      role: 'urgence',
      ...auditCreation(uidDe(a)),
    });
    const membre = (a: CleActeur) => ({
      prenom: 'Léa',
      lien: 'enfant',
      aCharge: true,
      ...auditCreation(uidDe(a)),
    });

    it.each<CleActeur>([
      'superadmin',
      'adminRestreint',
      'accueil',
      'intervenant',
      'intervenantHors',
      'beneficiaire',
    ])('%s lit contacts et foyer de D1', async (a) => {
      const db = bd(t.env, a);
      await ok(getDoc(doc(db, 'dossiers/D1/contacts/c1')));
      await ok(getDocs(collection(db, 'dossiers/D1/foyer')));
    });

    it.each<CleActeur>(['benevole', 'adminZero', 'autreBeneficiaire'])(
      '%s ne lit ni contacts ni foyer de D1',
      async (a) => {
        const db = bd(t.env, a);
        await ko(getDoc(doc(db, 'dossiers/D1/contacts/c1')));
        await ko(getDocs(collection(db, 'dossiers/D1/foyer')));
      },
    );

    it.each<CleActeur>(['superadmin', 'adminRestreint', 'accueil', 'intervenant'])(
      '%s (rédacteur de la fiche) crée, modifie et supprime',
      async (a) => {
        const db = bd(t.env, a);
        await ok(setDoc(doc(db, 'dossiers/D1/contacts/nouveau'), contact(a)));
        await ok(setDoc(doc(db, 'dossiers/D1/foyer/nouveau'), membre(a)));
        await ok(updateDoc(doc(db, 'dossiers/D1/contacts/c1'), { lien: 'frère', ...auditMaj(uidDe(a)) }));
        await ok(deleteDoc(doc(db, 'dossiers/D1/foyer/f1')));
      },
    );

    it.each<CleActeur>(['intervenantHors', 'beneficiaire', 'benevole', 'adminZero'])(
      '%s n’écrit pas',
      async (a) => {
        const db = bd(t.env, a);
        await ko(setDoc(doc(db, 'dossiers/D1/contacts/nouveau'), contact(a)));
        await ko(updateDoc(doc(db, 'dossiers/D1/foyer/f1'), { prenom: 'X', ...auditMaj(uidDe(a)) }));
        await ko(deleteDoc(doc(db, 'dossiers/D1/contacts/c1')));
      },
    );

    it('validation : rôle de contact inconnu, champ inattendu, creePar usurpé', async () => {
      const db = bd(t.env, 'accueil');
      await ko(setDoc(doc(db, 'dossiers/D1/contacts/x'), { ...contact('accueil'), role: 'inconnu' }));
      await ko(setDoc(doc(db, 'dossiers/D1/contacts/x'), { ...contact('accueil'), nas: '123' }));
      await ko(setDoc(doc(db, 'dossiers/D1/foyer/x'), { ...membre('accueil'), creePar: 'superadmin' }));
    });
  });

  describe('consentements', () => {
    const consentement = (a: CleActeur, o: Record<string, unknown> = {}) => ({
      versionTexte: '1.0',
      finalites: 'Accompagnement',
      partageEquipe: true,
      partagePartenaires: false,
      mode: 'signature_electronique',
      signatureDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
      signataire: 'Alex Tremblay',
      recueilliPar: uidDe(a),
      date: Timestamp.now(),
      creeLe: serverTimestamp(),
      creePar: uidDe(a),
      ...o,
    });
    const revocation = (a: CleActeur) => ({
      revocation: { date: serverTimestamp(), motif: 'Demande de la personne', par: uidDe(a) },
    });

    it('lecture : base (personnel) et bénéficiaire propriétaire', async () => {
      await ok(getDoc(doc(bd(t.env, 'accueil'), 'dossiers/D1/consentements/k1')));
      await ok(getDoc(doc(bd(t.env, 'beneficiaire'), 'dossiers/D1/consentements/k1')));
      await ko(getDoc(doc(bd(t.env, 'autreBeneficiaire'), 'dossiers/D1/consentements/k1')));
      await ko(getDoc(doc(bd(t.env, 'benevole'), 'dossiers/D1/consentements/k1')));
    });

    it('création par les rédacteurs de la fiche', async () => {
      await ok(setDoc(doc(bd(t.env, 'accueil'), 'dossiers/D1/consentements/n1'), consentement('accueil')));
      await ok(
        setDoc(doc(bd(t.env, 'intervenant'), 'dossiers/D1/consentements/n2'), consentement('intervenant')),
      );
      await ko(
        setDoc(
          doc(bd(t.env, 'intervenantHors'), 'dossiers/D1/consentements/n3'),
          consentement('intervenantHors'),
        ),
      );
      await ko(
        setDoc(doc(bd(t.env, 'beneficiaire'), 'dossiers/D1/consentements/n4'), consentement('beneficiaire')),
      );
    });

    it('création : signature non PNG, recueilliPar usurpé ou révocation d’emblée refusés', async () => {
      const db = bd(t.env, 'accueil');
      await ko(
        setDoc(
          doc(db, 'dossiers/D1/consentements/x'),
          consentement('accueil', { signatureDataUrl: 'data:image/svg+xml;base64,PHN2Zz4=' }),
        ),
      );
      await ko(
        setDoc(
          doc(db, 'dossiers/D1/consentements/x'),
          consentement('accueil', { recueilliPar: 'superadmin' }),
        ),
      );
      await ko(
        setDoc(doc(db, 'dossiers/D1/consentements/x'), consentement('accueil', revocation('accueil'))),
      );
      await ko(
        setDoc(
          doc(db, 'dossiers/D1/consentements/x'),
          consentement('accueil', { signatureDataUrl: 'data:image/png;base64,' + 'A'.repeat(210000) }),
        ),
      );
    });

    it('seule la révocation (une fois) est modifiable ; pas de suppression', async () => {
      const db = bd(t.env, 'intervenant');
      await ko(updateDoc(doc(db, 'dossiers/D1/consentements/k1'), { partagePartenaires: true }));
      await ko(
        updateDoc(doc(db, 'dossiers/D1/consentements/k1'), {
          ...revocation('intervenant'),
          partagePartenaires: true,
        }),
      );
      await ko(
        updateDoc(doc(db, 'dossiers/D1/consentements/k1'), {
          revocation: { date: serverTimestamp(), par: 'accueil' },
        }),
      );
      await ok(updateDoc(doc(db, 'dossiers/D1/consentements/k1'), revocation('intervenant')));
      await ko(updateDoc(doc(db, 'dossiers/D1/consentements/k1'), revocation('intervenant')));
      await ko(deleteDoc(doc(bd(t.env, 'superadmin'), 'dossiers/D1/consentements/k1')));
    });

    it('le bénéficiaire ne révoque pas lui-même via Firestore (matrice : rédacteurs de la fiche)', async () => {
      await ko(
        updateDoc(doc(bd(t.env, 'beneficiaire'), 'dossiers/D1/consentements/k1'), revocation('beneficiaire')),
      );
    });
  });

  describe('évaluations et historique (sensibles)', () => {
    const evaluation = (a: CleActeur, o: Record<string, unknown> = {}) => ({
      type: 'bilan',
      date: Timestamp.now(),
      domaines: { logement: { niveau: 'modere', besoins: [] } },
      urgenceGlobale: 'modere',
      synthese: 'Bilan',
      ...auditCreation(uidDe(a)),
      ...o,
    });
    const historique = (a: CleActeur) => ({
      type: 'accompagnement',
      organisme: 'CLSC',
      nature: 'Suivi',
      statut: 'termine',
      ...auditCreation(uidDe(a)),
    });

    it.each<CleActeur>(['superadmin', 'adminEtendu', 'intervenant'])('%s lit et écrit', async (a) => {
      const db = bd(t.env, a);
      await ok(getDoc(doc(db, 'dossiers/D1/evaluations/e1')));
      await ok(getDocs(collection(db, 'dossiers/D1/historique')));
      await ok(setDoc(doc(db, 'dossiers/D1/evaluations/n'), evaluation(a)));
      await ok(setDoc(doc(db, 'dossiers/D1/historique/n'), historique(a)));
      await ok(updateDoc(doc(db, 'dossiers/D1/historique/h1'), { statut: 'termine', ...auditMaj(uidDe(a)) }));
    });

    it.each<CleActeur>([
      'adminRestreint',
      'accueil',
      'intervenantHors',
      'benevole',
      'beneficiaire',
      'adminAssign2',
    ])('%s : aucune lecture ni écriture (cloisonnement)', async (a) => {
      const db = bd(t.env, a);
      await ko(getDoc(doc(db, 'dossiers/D1/evaluations/e1')));
      await ko(getDocs(collection(db, 'dossiers/D1/evaluations')));
      await ko(getDoc(doc(db, 'dossiers/D1/historique/h1')));
      await ko(setDoc(doc(db, 'dossiers/D1/evaluations/n'), evaluation(a)));
    });

    it('validation d’un bilan : admin plans ≥ 3 avec dossiers ≥ 2, ou intervenant de l’équipe', async () => {
      const valide = (a: CleActeur) => ({
        valide: { par: uidDe(a), le: serverTimestamp() },
        ...auditMaj(uidDe(a)),
      });
      await ko(updateDoc(doc(bd(t.env, 'adminEtendu'), 'dossiers/D1/evaluations/e1'), valide('adminEtendu')));
      await ok(updateDoc(doc(bd(t.env, 'adminNotes3'), 'dossiers/D1/evaluations/e1'), valide('adminNotes3')));
      // Une évaluation validée est figée.
      await ko(
        updateDoc(doc(bd(t.env, 'intervenant'), 'dossiers/D1/evaluations/e1'), {
          synthese: 'X',
          ...auditMaj('interv-equipe'),
        }),
      );
      await ok(
        setDoc(
          doc(bd(t.env, 'intervenant'), 'dossiers/D1/evaluations/v'),
          evaluation('intervenant', { valide: { par: 'interv-equipe', le: serverTimestamp() } }),
        ),
      );
      await ko(
        setDoc(
          doc(bd(t.env, 'intervenant'), 'dossiers/D1/evaluations/w'),
          evaluation('intervenant', { valide: { par: 'superadmin', le: serverTimestamp() } }),
        ),
      );
    });

    it('pas de suppression ; validation des champs', async () => {
      await ko(deleteDoc(doc(bd(t.env, 'superadmin'), 'dossiers/D1/evaluations/e1')));
      await ko(deleteDoc(doc(bd(t.env, 'intervenant'), 'dossiers/D1/historique/h1')));
      await ko(
        setDoc(
          doc(bd(t.env, 'intervenant'), 'dossiers/D1/evaluations/x'),
          evaluation('intervenant', { urgenceGlobale: 'extreme' }),
        ),
      );
      await ko(
        setDoc(
          doc(bd(t.env, 'intervenant'), 'dossiers/D1/evaluations/x'),
          evaluation('intervenant', { domaines: { inconnu: {} } }),
        ),
      );
    });
  });

  // Q-05 : documents fusionnés depuis un pré-dossier (champs posés par l'API) : l'équipe les corrige et
  // les valide, sans jamais poser ni modifier ces champs.
  describe('documents issus de la fusion (Q-05)', () => {
    const marquer = (chemin: string, o: Record<string, unknown>) =>
      sansRegles(t.env, (s) => updateDoc(doc(s, chemin), o));

    it('auto-évaluation fusionnée : corrigée puis validée par l’intervenant de l’équipe', async () => {
      await marquer('dossiers/D1/evaluations/e1', { autoEvaluation: true, fusionDepuis: 'P1' });
      const db = bd(t.env, 'intervenant');
      await ok(
        updateDoc(doc(db, 'dossiers/D1/evaluations/e1'), {
          synthese: 'Corrigée',
          ...auditMaj('interv-equipe'),
        }),
      );
      await ko(
        updateDoc(doc(db, 'dossiers/D1/evaluations/e1'), {
          autoEvaluation: false,
          ...auditMaj('interv-equipe'),
        }),
      );
      await ko(
        updateDoc(doc(db, 'dossiers/D1/evaluations/e1'), {
          fusionDepuis: 'D2',
          ...auditMaj('interv-equipe'),
        }),
      );
      await ok(
        updateDoc(doc(db, 'dossiers/D1/evaluations/e1'), {
          valide: { par: 'interv-equipe', le: serverTimestamp() },
          ...auditMaj('interv-equipe'),
        }),
      );
      await ko(
        setDoc(doc(db, 'dossiers/D1/evaluations/n'), {
          type: 'bilan',
          date: Timestamp.now(),
          domaines: {},
          urgenceGlobale: 'modere',
          synthese: 'x',
          autoEvaluation: true,
          ...auditCreation('interv-equipe'),
        }),
      );
    });

    it('pièce fusionnée (fusionDepuis, alertesPour) : modifiable, champs de l’API immuables', async () => {
      await marquer('dossiers/D1/documents/admin1', { fusionDepuis: 'P1', alertesPour: '2027-01-01' });
      const db = bd(t.env, 'accueil');
      await ok(
        updateDoc(doc(db, 'dossiers/D1/documents/admin1'), { nom: 'Renommée', ...auditMaj('accueil') }),
      );
      await ko(
        updateDoc(doc(db, 'dossiers/D1/documents/admin1'), { fusionDepuis: 'X', ...auditMaj('accueil') }),
      );
      await ko(
        updateDoc(doc(db, 'dossiers/D1/documents/admin1'), {
          alertesPour: '2030-01-01',
          ...auditMaj('accueil'),
        }),
      );
    });

    it('membre du foyer fusionné : modifiable, fusionDepuis immuable et jamais posé par un client', async () => {
      await marquer('dossiers/D1/foyer/f1', { fusionDepuis: 'P1' });
      const db = bd(t.env, 'accueil');
      await ok(updateDoc(doc(db, 'dossiers/D1/foyer/f1'), { prenom: 'Léa', ...auditMaj('accueil') }));
      await ko(updateDoc(doc(db, 'dossiers/D1/foyer/f1'), { fusionDepuis: 'X', ...auditMaj('accueil') }));
      await ko(
        setDoc(doc(db, 'dossiers/D1/foyer/n'), {
          prenom: 'X',
          lien: 'enfant',
          aCharge: false,
          fusionDepuis: 'P1',
          ...auditCreation('accueil'),
        }),
      );
    });
  });

  describe('orientations', () => {
    const orientation = (a: CleActeur) => ({
      partenaireId: 'p1',
      partenaireNom: 'Refuge',
      motif: 'Hébergement',
      domaine: 'logement',
      statut: 'envoyee',
      consentementVerifie: true,
      dateEnvoi: Timestamp.now(),
      historiqueStatuts: [],
      ...auditCreation(uidDe(a)),
    });

    it.each<CleActeur>(['superadmin', 'adminEtendu', 'adminAssign2', 'intervenant'])(
      '%s lit et écrit',
      async (a) => {
        const db = bd(t.env, a);
        await ok(getDoc(doc(db, 'dossiers/D1/orientations/or1')));
        await ok(setDoc(doc(db, 'dossiers/D1/orientations/n'), orientation(a)));
        await ok(
          updateDoc(doc(db, 'dossiers/D1/orientations/or1'), { statut: 'acceptee', ...auditMaj(uidDe(a)) }),
        );
      },
    );

    it.each<CleActeur>(['adminRestreint', 'accueil', 'intervenantHors', 'benevole', 'beneficiaire'])(
      '%s : aucun accès',
      async (a) => {
        const db = bd(t.env, a);
        await ko(getDoc(doc(db, 'dossiers/D1/orientations/or1')));
        await ko(setDoc(doc(db, 'dossiers/D1/orientations/n'), orientation(a)));
      },
    );

    it('pas de suppression', async () => {
      await ko(deleteDoc(doc(bd(t.env, 'intervenant'), 'dossiers/D1/orientations/or1')));
    });
  });

  describe('interne/{doc}', () => {
    it('lecture : rédacteurs de la fiche', async () => {
      for (const a of ['superadmin', 'adminRestreint', 'accueil', 'intervenant'] as const) {
        await ok(getDoc(doc(bd(t.env, a), 'dossiers/D1/interne/controle')));
      }
    });

    it('refusé : intervenant hors équipe, bénévole, bénéficiaire (même propriétaire)', async () => {
      for (const a of ['intervenantHors', 'benevole', 'beneficiaire', 'adminZero'] as const) {
        await ko(getDoc(doc(bd(t.env, a), 'dossiers/D1/interne/controle')));
      }
    });

    it('aucune écriture client, même superadmin', async () => {
      await ko(
        setDoc(doc(bd(t.env, 'superadmin'), 'dossiers/D1/interne/controle'), { doublonsPotentiels: [] }),
      );
      await ko(deleteDoc(doc(bd(t.env, 'intervenant'), 'dossiers/D1/interne/controle')));
    });
  });
});
