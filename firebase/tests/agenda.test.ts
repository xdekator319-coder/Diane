/**
 * Collections racine de l'agenda et de l'annuaire : rendezVous, creneaux, salles, partenaires.
 */
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { describe, it } from 'vitest';

import {
  ACTEURS,
  auditCreation,
  auditMaj,
  bd,
  dans,
  environnementDeTest,
  ko,
  ok,
  SOUS_EMULATEUR,
  type CleActeur,
} from './outils';

const uidDe = (a: CleActeur) => ACTEURS[a].uid;

describe.skipIf(!SOUS_EMULATEUR)('agenda et annuaire', () => {
  const t = environnementDeTest('agenda');

  describe('rendezVous/{id}', () => {
    const rdv = (a: CleActeur, o: Record<string, unknown> = {}) => ({
      titre: 'Accueil',
      type: 'individuel',
      categorie: 'accueil',
      debut: dans(48),
      fin: dans(49),
      dossierId: 'D1',
      beneficiaireUid: 'benef',
      intervenantIds: ['interv-equipe'],
      lieu: { type: 'salle', salleId: 's1' },
      statut: 'planifie',
      visiblePortail: true,
      rappels: { envoyes: [] },
      ...auditCreation(uidDe(a)),
      ...o,
    });

    it.each<CleActeur>([
      'superadmin',
      'adminEtendu',
      'adminRestreint',
      'adminZero',
      'intervenant',
      'intervenantHors',
      'accueil',
    ])('%s lit l’agenda (liste sans filtre)', async (a) => {
      await ok(getDoc(doc(bd(t.env, a), 'rendezVous/rv2')));
      await ok(getDocs(collection(bd(t.env, a), 'rendezVous')));
    });

    it('bénévole : aucun accès à l’agenda', async () => {
      await ko(getDoc(doc(bd(t.env, 'benevole'), 'rendezVous/rv1')));
      await ko(getDocs(collection(bd(t.env, 'benevole'), 'rendezVous')));
    });

    it('bénéficiaire : ses rendez-vous visibles sur le portail (filtres obligatoires)', async () => {
      const db = bd(t.env, 'beneficiaire');
      await ok(getDoc(doc(db, 'rendezVous/rv1')));
      await ko(getDoc(doc(db, 'rendezVous/rv2')));
      await ko(getDoc(doc(db, 'rendezVous/rvInterne')));
      await ko(getDocs(collection(db, 'rendezVous')));
      await ko(getDocs(query(collection(db, 'rendezVous'), where('beneficiaireUid', '==', 'benef'))));
      await ok(
        getDocs(
          query(
            collection(db, 'rendezVous'),
            where('beneficiaireUid', '==', 'benef'),
            where('visiblePortail', '==', true),
          ),
        ),
      );
      await ko(
        getDocs(
          query(
            collection(db, 'rendezVous'),
            where('beneficiaireUid', '==', 'benef-autre'),
            where('visiblePortail', '==', true),
          ),
        ),
      );
    });

    it.each<CleActeur>(['superadmin', 'adminEtendu', 'adminRestreint', 'intervenant', 'accueil'])(
      '%s crée et modifie',
      async (a) => {
        const db = bd(t.env, a);
        await ok(setDoc(doc(db, 'rendezVous/n'), rdv(a)));
        await ok(updateDoc(doc(db, 'rendezVous/rv1'), { statut: 'confirme', ...auditMaj(uidDe(a)) }));
      },
    );

    it.each<CleActeur>(['adminZero', 'benevole', 'beneficiaire'])(
      '%s ne crée ni ne modifie (bénéficiaire : via l’API)',
      async (a) => {
        const db = bd(t.env, a);
        await ko(setDoc(doc(db, 'rendezVous/n'), rdv(a)));
        await ko(updateDoc(doc(db, 'rendezVous/rv1'), { statut: 'annule', ...auditMaj(uidDe(a)) }));
      },
    );

    it('beneficiaireUid doit correspondre au titulaire du dossier lié', async () => {
      const db = bd(t.env, 'accueil');
      await ko(setDoc(doc(db, 'rendezVous/x'), rdv('accueil', { beneficiaireUid: 'benef-autre' })));
      await ko(setDoc(doc(db, 'rendezVous/x'), rdv('accueil', { dossierId: null })));
      await ok(
        setDoc(doc(db, 'rendezVous/x'), rdv('accueil', { dossierId: 'D2', beneficiaireUid: 'benef-autre' })),
      );
      await ok(
        setDoc(
          doc(db, 'rendezVous/y'),
          rdv('accueil', { dossierId: null, beneficiaireUid: null, type: 'collectif' }),
        ),
      );
      await ko(
        updateDoc(doc(db, 'rendezVous/rv1'), { beneficiaireUid: 'benef-autre', ...auditMaj('accueil') }),
      );
    });

    it('validation : fin avant début, rappels, créneau, champ inattendu, statut inconnu', async () => {
      const db = bd(t.env, 'intervenant');
      await ko(setDoc(doc(db, 'rendezVous/x'), rdv('intervenant', { fin: Timestamp.fromMillis(0) })));
      await ko(setDoc(doc(db, 'rendezVous/x'), rdv('intervenant', { rappels: { envoyes: [48] } })));
      await ko(setDoc(doc(db, 'rendezVous/x'), rdv('intervenant', { creneauId: 'libre1' })));
      await ko(setDoc(doc(db, 'rendezVous/x'), rdv('intervenant', { couleur: 'rouge' })));
      await ko(setDoc(doc(db, 'rendezVous/x'), rdv('intervenant', { statut: 'reporte' })));
      await ko(
        updateDoc(doc(db, 'rendezVous/rv1'), { 'rappels.envoyes': [48, 24], ...auditMaj('interv-equipe') }),
      );
    });

    it('rendez-vous réservé en ligne : pointage permis, champs de réservation immuables', async () => {
      await t.env.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'rendezVous/enLigne'), {
          ...rdv('intervenant'),
          creneauId: 'libre1',
          reserveEnLigne: true,
          motifPortail: 'Motif fictif',
        });
      });
      const db = bd(t.env, 'intervenant');
      await ok(
        updateDoc(doc(db, 'rendezVous/enLigne'), { statut: 'realise', ...auditMaj(uidDe('intervenant')) }),
      );
      await ko(
        updateDoc(doc(db, 'rendezVous/enLigne'), { creneauId: 'autre', ...auditMaj(uidDe('intervenant')) }),
      );
      await ko(
        updateDoc(doc(db, 'rendezVous/enLigne'), {
          reserveEnLigne: false,
          ...auditMaj(uidDe('intervenant')),
        }),
      );
      await ko(
        updateDoc(doc(db, 'rendezVous/enLigne'), { motifPortail: 'x', ...auditMaj(uidDe('intervenant')) }),
      );
      await ko(setDoc(doc(db, 'rendezVous/z'), rdv('intervenant', { reserveEnLigne: true })));
    });

    it('pas de suppression (statut annulé)', async () => {
      await ko(deleteDoc(doc(bd(t.env, 'superadmin'), 'rendezVous/rv1')));
    });
  });

  describe('creneaux/{id}', () => {
    const creneau = (a: CleActeur, o: Record<string, unknown> = {}) => ({
      debut: dans(72),
      fin: dans(73),
      intervenantId: 'interv-equipe',
      intervenantNom: 'Intervenant',
      categorie: 'evaluation',
      lieu: { type: 'salle' },
      statut: 'libre',
      ...auditCreation(uidDe(a)),
      ...o,
    });

    it('lecture : personnel sauf bénévole ; bénéficiaire : créneaux libres seulement', async () => {
      for (const a of ['superadmin', 'adminZero', 'intervenant', 'accueil'] as const) {
        await ok(getDoc(doc(bd(t.env, a), 'creneaux/reserve1')));
      }
      await ko(getDoc(doc(bd(t.env, 'benevole'), 'creneaux/libre1')));
      await ok(getDoc(doc(bd(t.env, 'beneficiaire'), 'creneaux/libre1')));
      await ko(getDoc(doc(bd(t.env, 'beneficiaire'), 'creneaux/reserve1')));
      await ko(getDocs(collection(bd(t.env, 'beneficiaire'), 'creneaux')));
      await ok(
        getDocs(query(collection(bd(t.env, 'beneficiaire'), 'creneaux'), where('statut', '==', 'libre'))),
      );
    });

    it('écriture : personnel sauf bénévole ; la réservation passe par l’API', async () => {
      await ok(setDoc(doc(bd(t.env, 'accueil'), 'creneaux/n'), creneau('accueil')));
      await ok(
        updateDoc(doc(bd(t.env, 'intervenant'), 'creneaux/libre1'), {
          statut: 'annule',
          ...auditMaj('interv-equipe'),
        }),
      );
      await ko(setDoc(doc(bd(t.env, 'benevole'), 'creneaux/n2'), creneau('benevole')));
      await ko(setDoc(doc(bd(t.env, 'beneficiaire'), 'creneaux/n2'), creneau('beneficiaire')));
      await ko(setDoc(doc(bd(t.env, 'accueil'), 'creneaux/n3'), creneau('accueil', { statut: 'reserve' })));
      await ko(setDoc(doc(bd(t.env, 'accueil'), 'creneaux/n3'), creneau('accueil', { rendezVousId: 'rv1' })));
      await ko(
        updateDoc(doc(bd(t.env, 'beneficiaire'), 'creneaux/libre1'), {
          statut: 'reserve',
          ...auditMaj('benef'),
        }),
      );
      await ko(
        updateDoc(doc(bd(t.env, 'accueil'), 'creneaux/reserve1'), {
          statut: 'libre',
          ...auditMaj('accueil'),
        }),
      );
    });

    it('suppression : créneau non réservé seulement', async () => {
      await ok(deleteDoc(doc(bd(t.env, 'accueil'), 'creneaux/libre1')));
      await ko(deleteDoc(doc(bd(t.env, 'superadmin'), 'creneaux/reserve1')));
    });
  });

  describe('salles/{id}', () => {
    const salle = (a: CleActeur) => ({
      nom: 'Salle B',
      capacite: 8,
      actif: true,
      ...auditCreation(uidDe(a)),
    });

    it('lecture : personnel sauf bénévole', async () => {
      await ok(getDocs(collection(bd(t.env, 'intervenant'), 'salles')));
      await ok(getDoc(doc(bd(t.env, 'accueil'), 'salles/s1')));
      await ko(getDoc(doc(bd(t.env, 'benevole'), 'salles/s1')));
      await ko(getDoc(doc(bd(t.env, 'beneficiaire'), 'salles/s1')));
    });

    it('écriture : superadmin, admin, accueil', async () => {
      for (const a of ['superadmin', 'adminZero', 'accueil'] as const) {
        await ok(setDoc(doc(bd(t.env, a), `salles/${a}`), salle(a)));
      }
      await ko(setDoc(doc(bd(t.env, 'intervenant'), 'salles/x'), salle('intervenant')));
      await ko(updateDoc(doc(bd(t.env, 'benevole'), 'salles/s1'), { actif: false, ...auditMaj('benevole') }));
      await ko(setDoc(doc(bd(t.env, 'accueil'), 'salles/x'), { ...salle('accueil'), capacite: -1 }));
      await ko(deleteDoc(doc(bd(t.env, 'superadmin'), 'salles/s1')));
    });
  });

  describe('partenaires/{id}', () => {
    const partenaire = (a: CleActeur, o: Record<string, unknown> = {}) => ({
      nom: 'Banque alimentaire',
      categories: ['banque_alimentaire'],
      domaines: ['aide_materielle'],
      contacts: [],
      actif: true,
      recherche: ['banque'],
      siteWeb: 'https://exemple.test',
      ...auditCreation(uidDe(a)),
      ...o,
    });

    it('lecture : personnel sauf bénévole', async () => {
      for (const a of ['superadmin', 'adminZero', 'intervenant', 'accueil'] as const) {
        await ok(getDoc(doc(bd(t.env, a), 'partenaires/p1')));
      }
      await ko(getDocs(collection(bd(t.env, 'benevole'), 'partenaires')));
      await ko(getDoc(doc(bd(t.env, 'beneficiaire'), 'partenaires/p1')));
    });

    it('écriture : superadmin, admin assignations ≥ 2, intervenant', async () => {
      for (const a of ['superadmin', 'adminEtendu', 'adminAssign2', 'intervenant'] as const) {
        await ok(setDoc(doc(bd(t.env, a), `partenaires/${a}`), partenaire(a)));
      }
      for (const a of ['adminRestreint', 'accueil', 'benevole'] as const) {
        await ko(setDoc(doc(bd(t.env, a), `partenaires/${a}`), partenaire(a)));
      }
      await ok(
        updateDoc(doc(bd(t.env, 'intervenantHors'), 'partenaires/p1'), {
          actif: false,
          ...auditMaj('interv-hors'),
        }),
      );
      await ko(
        setDoc(
          doc(bd(t.env, 'intervenant'), 'partenaires/x'),
          partenaire('intervenant', { siteWeb: 'javascript:alert(1)' }),
        ),
      );
      await ko(deleteDoc(doc(bd(t.env, 'superadmin'), 'partenaires/p1')));
    });
  });
});
