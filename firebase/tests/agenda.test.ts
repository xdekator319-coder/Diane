/**
 * Collections racine de l'agenda et de l'annuaire : rendezVous, creneaux, salles, partenaires.
 */
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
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
  CONFIG_PORTAIL,
  dans,
  environnementDeTest,
  ko,
  ok,
  sansRegles,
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
      'intervenant',
      'intervenantHors',
      'accueil',
    ])('%s lit l’agenda (liste sans filtre)', async (a) => {
      await ok(getDoc(doc(bd(t.env, a), 'rendezVous/rv2')));
      await ok(getDocs(collection(bd(t.env, a), 'rendezVous')));
    });

    // S-07 (test négatif de l'audit) : un admin sans droit « dossiers » ne lit que ses propres rendez-vous.
    it('admin dossiers = 0 : pas d’agenda complet, seulement les rendez-vous où il intervient', async () => {
      const db = bd(t.env, 'adminZero');
      await ko(getDoc(doc(db, 'rendezVous/rv2')));
      await ko(getDocs(collection(db, 'rendezVous')));
      await ok(
        getDocs(query(collection(db, 'rendezVous'), where('intervenantIds', 'array-contains', 'admin-zero'))),
      );
      await t.env.withSecurityRulesDisabled(async (ctx) => {
        await updateDoc(doc(ctx.firestore(), 'rendezVous/rv2'), { intervenantIds: ['admin-zero'] });
      });
      await ok(getDoc(doc(db, 'rendezVous/rv2')));
    });

    // S-07 (test négatif de l'audit) : partageEquipeBase = false.
    it('partageEquipeBase = false : l’intervenant ne lit que ses rendez-vous et ceux de ses dossiers', async () => {
      await amorcer(t.env, { securite: { partageEquipeBase: false } });
      const hors = bd(t.env, 'intervenantHors');
      await ko(getDoc(doc(hors, 'rendezVous/rv1')));
      await ok(getDoc(doc(hors, 'rendezVous/rv2')));
      await ko(getDocs(collection(hors, 'rendezVous')));
      await ok(
        getDocs(
          query(collection(hors, 'rendezVous'), where('intervenantIds', 'array-contains', 'interv-hors')),
        ),
      );
      await ok(getDocs(query(collection(hors, 'rendezVous'), where('dossierId', '==', 'D2'))));
      await ko(getDocs(query(collection(hors, 'rendezVous'), where('dossierId', '==', 'D1'))));
      // Membre de l'équipe de D1 sans y intervenir : lit le rendez-vous du dossier.
      await ok(getDoc(doc(bd(t.env, 'intervenant2'), 'rendezVous/rv1')));
      await ok(getDocs(collection(bd(t.env, 'accueil'), 'rendezVous')));
      // Écriture à l'aveugle refusée : pas de modification d'un rendez-vous illisible.
      await ko(updateDoc(doc(hors, 'rendezVous/rv1'), { statut: 'annule', ...auditMaj('interv-hors') }));
    });

    // S-25 : même refus que le bénéficiaire corresponde ou non (pas d'oracle sur les dossiers illisibles).
    it('dossier lié illisible ou fermé : même refus, sans oracle', async () => {
      await amorcer(t.env, { securite: { partageEquipeBase: false } });
      const hors = bd(t.env, 'intervenantHors');
      await ko(setDoc(doc(hors, 'rendezVous/o1'), rdv('intervenantHors', { beneficiaireUid: 'benef' })));
      await ko(
        setDoc(doc(hors, 'rendezVous/o2'), rdv('intervenantHors', { beneficiaireUid: 'benef-autre' })),
      );
      await ko(setDoc(doc(hors, 'rendezVous/o3'), rdv('intervenantHors', { dossierId: 'INEXISTANT' })));
      await ok(
        setDoc(
          doc(hors, 'rendezVous/o4'),
          rdv('intervenantHors', { dossierId: 'D2', beneficiaireUid: 'benef-autre' }),
        ),
      );
      await t.env.withSecurityRulesDisabled(async (ctx) => {
        await updateDoc(doc(ctx.firestore(), 'dossiers/D2'), { statut: 'clos' });
      });
      await ko(
        setDoc(
          doc(hors, 'rendezVous/o5'),
          rdv('intervenantHors', { dossierId: 'D2', beneficiaireUid: 'benef-autre' }),
        ),
      );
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

    // S-16 : `lieu` fermé (lieuRendezVousSchema) à la création comme en mise à jour.
    it('lieu : clés fermées, type connu, longueurs bornées', async () => {
      const db = bd(t.env, 'intervenant');
      const avec = (lieu: unknown) => rdv('intervenant', { lieu });
      await ok(
        setDoc(
          doc(db, 'rendezVous/l1'),
          avec({ type: 'exterieur', adresse: 'a'.repeat(2000), details: 'd'.repeat(2000) }),
        ),
      );
      await ok(setDoc(doc(db, 'rendezVous/l2'), avec({ type: 'salle', salleId: 's1', salleNom: 'Salle A' })));
      await ko(setDoc(doc(db, 'rendezVous/x'), avec({ type: 'lune' })));
      await ko(setDoc(doc(db, 'rendezVous/x'), avec({})));
      await ko(setDoc(doc(db, 'rendezVous/x'), avec('Salle A')));
      await ko(setDoc(doc(db, 'rendezVous/x'), avec({ type: 'salle', notesPrivees: 'x' })));
      await ko(setDoc(doc(db, 'rendezVous/x'), avec({ type: 'exterieur', adresse: 'a'.repeat(2001) })));
      await ko(setDoc(doc(db, 'rendezVous/x'), avec({ type: 'visio', details: 'd'.repeat(2001) })));
      await ko(setDoc(doc(db, 'rendezVous/x'), avec({ type: 'salle', salleNom: 'n'.repeat(201) })));
      await ko(setDoc(doc(db, 'rendezVous/x'), avec({ type: 'salle', salleId: 'a/b' })));
      await ko(setDoc(doc(db, 'rendezVous/x'), avec({ type: 'salle', salleId: '' })));
      await ko(
        updateDoc(doc(db, 'rendezVous/rv1'), {
          'lieu.adresse': 'a'.repeat(2001),
          ...auditMaj('interv-equipe'),
        }),
      );
      await ok(
        updateDoc(doc(db, 'rendezVous/rv1'), { 'lieu.adresse': '1 rue X', ...auditMaj('interv-equipe') }),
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

    // N-12 : créneaux libres réservés au bénéficiaire titulaire d'un dossier `actif` ou `pre_dossier`
    // (module priseRdv actif).
    it('bénéficiaire sans dossier ou dossier ni actif ni pré-dossier : aucun créneau', async () => {
      const libres = (a: CleActeur) =>
        getDocs(
          query(
            collection(bd(t.env, a), 'creneaux'),
            where('statut', '==', 'libre'),
            where('debut', '>=', dans(1)),
            orderBy('debut', 'asc'),
          ),
        );
      // Requête du portail (useCreneauxLibres) : évaluable pour le titulaire d'un dossier actif ou d'un
      // pré-dossier (premier rendez-vous dès la pré-demande).
      await ok(libres('beneficiaire'));
      await ok(getDoc(doc(bd(t.env, 'beneficiairePre'), 'creneaux/libre1')));
      await ok(libres('beneficiairePre'));
      await ko(getDoc(doc(bd(t.env, 'beneficiairePre'), 'creneaux/reserve1')));
      await ko(getDoc(doc(bd(t.env, 'beneficiaireSansDossier'), 'creneaux/libre1')));
      await ko(libres('beneficiaireSansDossier'));
      // Pré-dossier refusé (ou validé puis clos) : refusé.
      for (const statut of ['refuse', 'clos']) {
        await sansRegles(t.env, (s) => updateDoc(doc(s, 'dossiers/P1'), { statut }));
        await ko(getDoc(doc(bd(t.env, 'beneficiairePre'), 'creneaux/libre1')));
        await ko(libres('beneficiairePre'));
      }
      for (const statut of ['en_attente', 'clos', 'archive', 'refuse']) {
        await sansRegles(t.env, (s) => updateDoc(doc(s, 'dossiers/D1'), { statut }));
        await ko(getDoc(doc(bd(t.env, 'beneficiaire'), 'creneaux/libre1')));
        await ko(libres('beneficiaire'));
      }
      // Compte détaché du dossier (dossierId resté sur le profil) : refusé.
      await sansRegles(t.env, (s) =>
        updateDoc(doc(s, 'dossiers/D1'), { statut: 'actif', beneficiaireUid: null }),
      );
      await ko(getDoc(doc(bd(t.env, 'beneficiaire'), 'creneaux/libre1')));
      // Module désactivé : refusé même pour un dossier actif.
      await amorcer(t.env, {
        portail: { modules: { ...CONFIG_PORTAIL.modules, priseRdv: { actif: false } } },
      });
      await ko(getDoc(doc(bd(t.env, 'beneficiaire'), 'creneaux/libre1')));
    });

    it('lieu du créneau : même schéma fermé que le rendez-vous (S-16)', async () => {
      const db = bd(t.env, 'accueil');
      await ok(
        setDoc(doc(db, 'creneaux/l1'), creneau('accueil', { lieu: { type: 'telephone', details: 'x' } })),
      );
      await ko(setDoc(doc(db, 'creneaux/x'), creneau('accueil', { lieu: { type: 'salle', etage: 3 } })));
      await ko(
        setDoc(
          doc(db, 'creneaux/x'),
          creneau('accueil', { lieu: { type: 'salle', adresse: 'a'.repeat(2001) } }),
        ),
      );
      await ko(setDoc(doc(db, 'creneaux/x'), creneau('accueil', { lieu: { type: 'autre' } })));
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

    // Q-21 : l'annulation par le personnel d'un rendez-vous réservé en ligne libère le créneau (même lot).
    it('libération d’un créneau réservé : seulement avec l’annulation du rendez-vous lié', async () => {
      const db = bd(t.env, 'accueil');
      const liberer = { statut: 'libre', rendezVousId: deleteField(), ...auditMaj('accueil') };
      // Rendez-vous encore planifié : refus.
      await ko(updateDoc(doc(db, 'creneaux/reserve1'), liberer));
      // Champ supplémentaire ou rendezVousId conservé : refus.
      const lot1 = writeBatch(db);
      lot1.update(doc(db, 'rendezVous/rv1'), { statut: 'annule', ...auditMaj('accueil') });
      lot1.update(doc(db, 'creneaux/reserve1'), { statut: 'libre', ...auditMaj('accueil') });
      await ko(lot1.commit());
      // Bénévole : refus.
      const b = bd(t.env, 'benevole');
      const lot2 = writeBatch(b);
      lot2.update(doc(b, 'rendezVous/rv1'), { statut: 'annule', ...auditMaj('benevole') });
      lot2.update(doc(b, 'creneaux/reserve1'), { ...liberer, ...auditMaj('benevole') });
      await ko(lot2.commit());
      // Annulation et libération dans le même lot : acceptées.
      const lot = writeBatch(db);
      lot.update(doc(db, 'rendezVous/rv1'), { statut: 'annule', ...auditMaj('accueil') });
      lot.update(doc(db, 'creneaux/reserve1'), liberer);
      await ok(lot.commit());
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
