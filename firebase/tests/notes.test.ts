/**
 * dossiers/{id}/notes — notes d'équipe et notes confidentielles (cercle), fenêtre de modification de 24 h.
 */
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { describe, it } from 'vitest';

import {
  ACTEURS,
  auditMaj,
  bd,
  environnementDeTest,
  ilYA,
  ko,
  nouvelleNote,
  ok,
  sansRegles,
  SOUS_EMULATEUR,
  type CleActeur,
} from './outils';

const N = 'dossiers/D1/notes';
const uidDe = (a: CleActeur) => ACTEURS[a].uid;

describe.skipIf(!SOUS_EMULATEUR)('dossiers/{id}/notes', () => {
  const t = environnementDeTest('notes');

  describe('notes d’équipe', () => {
    it.each<CleActeur>([
      'superadmin',
      'adminEtendu',
      'adminNotes1',
      'adminNotes3',
      'intervenant',
      'intervenant2',
    ])('%s lit les notes d’équipe', async (a) => {
      await ok(getDoc(doc(bd(t.env, a), `${N}/equipe1`)));
      await ok(getDocs(query(collection(bd(t.env, a), N), where('confidentialite', '==', 'equipe'))));
    });

    it.each<CleActeur>([
      'adminRestreint',
      'adminZero',
      'accueil',
      'benevole',
      'beneficiaire',
      'intervenantHors',
    ])('%s ne lit aucune note (cloisonnement)', async (a) => {
      await ko(getDoc(doc(bd(t.env, a), `${N}/equipe1`)));
      await ko(getDocs(query(collection(bd(t.env, a), N), where('confidentialite', '==', 'equipe'))));
    });
  });

  describe('notes confidentielles', () => {
    it('cercle : l’auteur lit ; un intervenant de l’équipe hors cercle est refusé', async () => {
      await ok(getDoc(doc(bd(t.env, 'intervenant'), `${N}/conf1`)));
      await ko(getDoc(doc(bd(t.env, 'intervenant2'), `${N}/conf1`)));
    });

    it('admin notes == 3 et superadmin : accès complet', async () => {
      await ok(getDoc(doc(bd(t.env, 'adminNotes3'), `${N}/conf1`)));
      await ok(getDoc(doc(bd(t.env, 'superadmin'), `${N}/conf1`)));
      await ok(getDocs(collection(bd(t.env, 'adminNotes3'), N)));
      await ok(getDocs(collection(bd(t.env, 'superadmin'), N)));
    });

    it('admin notes == 2 (coordination) : pas de note confidentielle hors cercle', async () => {
      await ko(getDoc(doc(bd(t.env, 'adminEtendu'), `${N}/conf1`)));
    });

    it('membre du cercle sans habilitation (admin restreint, accueil) : refusé ; admin notes ≥ 1 dans le cercle : autorisé', async () => {
      await ko(getDoc(doc(bd(t.env, 'adminRestreint'), `${N}/confAdmin`)));
      await ko(getDoc(doc(bd(t.env, 'accueil'), `${N}/confAdmin`)));
      await ok(getDoc(doc(bd(t.env, 'adminNotes1'), `${N}/confAdmin`)));
    });

    // S-08 (test négatif de l'audit) : être dans le cercle ne suffit pas à un intervenant hors équipe.
    it('cercle : intervenant hors équipe refusé, même nommé dans le cercle ; l’auteur garde l’accès', async () => {
      await sansRegles(t.env, (db) =>
        setDoc(doc(db, `${N}/confHors`), {
          auteurId: 'interv-equipe',
          auteurNom: 'Test interv-equipe',
          date: ilYA(1),
          modalite: 'entretien',
          thematiques: ['social'],
          contenu: 'Contenu',
          confidentialite: 'confidentielle',
          cercle: ['interv-equipe', 'interv-hors'],
          creeLe: ilYA(1),
          creePar: 'interv-equipe',
          modifieLe: ilYA(1),
          modifiePar: 'interv-equipe',
        }),
      );
      await ko(getDoc(doc(bd(t.env, 'intervenantHors'), `${N}/confHors`)));
      await ko(
        getDocs(
          query(
            collection(bd(t.env, 'intervenantHors'), N),
            where('cercle', 'array-contains', 'interv-hors'),
          ),
        ),
      );
      // Avant son retrait, l'auteur lit sa note et la requête de liste 2 (REQUETES.md) aboutit.
      const requete2 = (a: CleActeur) =>
        getDocs(
          query(
            collection(bd(t.env, a), N),
            where('confidentialite', '==', 'confidentielle'),
            where('cercle', 'array-contains', ACTEURS[a].uid),
          ),
        );
      await ok(getDoc(doc(bd(t.env, 'intervenant'), `${N}/confHors`)));
      await ok(requete2('intervenant'));
      // S-08 : auteur retiré de l'équipe : il ne relit plus sa propre note confidentielle (lecture unitaire ou liste).
      await sansRegles(t.env, (db) =>
        updateDoc(doc(db, 'dossiers/D1'), { equipeIds: ['interv-equipe2'], referentId: 'interv-equipe2' }),
      );
      await ko(getDoc(doc(bd(t.env, 'intervenant'), `${N}/confHors`)));
      await ko(requete2('intervenant'));
      // Réintégré dans l'équipe : l'accès revient.
      await sansRegles(t.env, (db) =>
        updateDoc(doc(db, 'dossiers/D1'), { equipeIds: ['interv-equipe2', 'interv-equipe'] }),
      );
      await ok(getDoc(doc(bd(t.env, 'intervenant'), `${N}/confHors`)));
    });

    it('bénéficiaire, bénévole : jamais', async () => {
      await ko(getDoc(doc(bd(t.env, 'beneficiaire'), `${N}/conf1`)));
      await ko(getDoc(doc(bd(t.env, 'benevole'), `${N}/conf1`)));
    });

    it('requêtes de liste : filtres obligatoires', async () => {
      const db = bd(t.env, 'intervenant');
      // Liste non filtrée : refusée (elle pourrait contenir des notes confidentielles hors cercle).
      await ko(getDocs(collection(db, N)));
      await ko(getDocs(query(collection(db, N), where('confidentialite', '==', 'confidentielle'))));
      await ok(
        getDocs(
          query(
            collection(db, N),
            where('confidentialite', '==', 'confidentielle'),
            where('cercle', 'array-contains', 'interv-equipe'),
          ),
        ),
      );
      // Le filtre de cercle doit porter sur SOI-MÊME.
      await ko(
        getDocs(
          query(
            collection(bd(t.env, 'intervenant2'), N),
            where('confidentialite', '==', 'confidentielle'),
            where('cercle', 'array-contains', 'interv-equipe'),
          ),
        ),
      );
      await ok(
        getDocs(
          query(
            collection(bd(t.env, 'intervenant2'), N),
            where('confidentialite', '==', 'confidentielle'),
            where('cercle', 'array-contains', 'interv-equipe2'),
          ),
        ),
      );
      // Admin notes == 1 : notes d'équipe seulement sans filtre de cercle.
      await ko(getDocs(collection(bd(t.env, 'adminNotes1'), N)));
    });
  });

  describe('création', () => {
    it.each<CleActeur>(['superadmin', 'adminEtendu', 'intervenant'])(
      '%s crée une note d’équipe',
      async (a) => {
        await ok(setDoc(doc(bd(t.env, a), `${N}/nouvelle`), nouvelleNote(uidDe(a))));
      },
    );

    it.each<CleActeur>([
      'adminNotes1',
      'adminRestreint',
      'accueil',
      'intervenantHors',
      'benevole',
      'beneficiaire',
    ])('%s ne crée pas de note', async (a) => {
      await ko(setDoc(doc(bd(t.env, a), `${N}/nouvelle`), nouvelleNote(uidDe(a))));
    });

    it('auteurId = soi-même ; confidentielle ⇒ l’auteur est dans le cercle', async () => {
      const db = bd(t.env, 'intervenant');
      await ko(setDoc(doc(db, `${N}/x`), nouvelleNote('interv-equipe', { auteurId: 'interv-equipe2' })));
      await ko(
        setDoc(
          doc(db, `${N}/x`),
          nouvelleNote('interv-equipe', { confidentialite: 'confidentielle', cercle: ['interv-equipe2'] }),
        ),
      );
      await ok(
        setDoc(
          doc(db, `${N}/x`),
          nouvelleNote('interv-equipe', { confidentialite: 'confidentielle', cercle: ['interv-equipe'] }),
        ),
      );
    });

    // S-17 : auteurNom = « prénom nom » du profil de l'auteur (pas d'usurpation du nom affiché).
    it('auteurNom usurpé refusé ; dossier fermé : aucune note (Q-20)', async () => {
      const db = bd(t.env, 'intervenant');
      await ko(setDoc(doc(db, `${N}/x`), nouvelleNote('interv-equipe', { auteurNom: 'Directrice' })));
      await ko(
        setDoc(doc(db, `${N}/x`), nouvelleNote('interv-equipe', { auteurNom: 'Test interv-equipe2' })),
      );
      await sansRegles(t.env, (s) => updateDoc(doc(s, 'dossiers/D1'), { statut: 'clos' }));
      await ko(setDoc(doc(db, `${N}/x`), nouvelleNote('interv-equipe')));
    });

    it('validation : contenu vide ou trop long, modalité inconnue, champ inattendu, cercle trop grand', async () => {
      const db = bd(t.env, 'intervenant');
      await ko(setDoc(doc(db, `${N}/x`), nouvelleNote('interv-equipe', { contenu: '' })));
      await ko(setDoc(doc(db, `${N}/x`), nouvelleNote('interv-equipe', { contenu: 'a'.repeat(50001) })));
      await ko(setDoc(doc(db, `${N}/x`), nouvelleNote('interv-equipe', { modalite: 'telepathie' })));
      await ko(setDoc(doc(db, `${N}/x`), nouvelleNote('interv-equipe', { visiblePar: ['tous'] })));
      await ko(
        setDoc(
          doc(db, `${N}/x`),
          nouvelleNote('interv-equipe', { cercle: Array.from({ length: 51 }, (_, i) => `u${i}`) }),
        ),
      );
    });
  });

  describe('modification et suppression', () => {
    it('l’auteur modifie sa note dans les 24 h', async () => {
      await sansRegles(t.env, (db) => updateDoc(doc(db, `${N}/equipe1`), { creeLe: ilYA(23) }));
      await ok(
        updateDoc(doc(bd(t.env, 'intervenant'), `${N}/equipe1`), {
          contenu: 'Corrigé',
          ...auditMaj('interv-equipe'),
        }),
      );
    });

    it('après 24 h : refusé, même pour l’auteur', async () => {
      await sansRegles(t.env, (db) => updateDoc(doc(db, `${N}/equipe1`), { creeLe: ilYA(25) }));
      await ko(
        updateDoc(doc(bd(t.env, 'intervenant'), `${N}/equipe1`), {
          contenu: 'Trop tard',
          ...auditMaj('interv-equipe'),
        }),
      );
    });

    it('un autre que l’auteur ne modifie pas (même superadmin)', async () => {
      await sansRegles(t.env, (db) => updateDoc(doc(db, `${N}/equipe1`), { creeLe: ilYA(1) }));
      await ko(
        updateDoc(doc(bd(t.env, 'intervenant2'), `${N}/equipe1`), {
          contenu: 'X',
          ...auditMaj('interv-equipe2'),
        }),
      );
      await ko(
        updateDoc(doc(bd(t.env, 'superadmin'), `${N}/equipe1`), { contenu: 'X', ...auditMaj('superadmin') }),
      );
    });

    it('auteurId et creeLe immuables', async () => {
      await sansRegles(t.env, (db) => updateDoc(doc(db, `${N}/equipe1`), { creeLe: ilYA(1) }));
      const db = bd(t.env, 'intervenant');
      await ko(
        updateDoc(doc(db, `${N}/equipe1`), { auteurId: 'interv-equipe2', ...auditMaj('interv-equipe') }),
      );
      await ko(updateDoc(doc(db, `${N}/equipe1`), { creeLe: ilYA(0), ...auditMaj('interv-equipe') }));
    });

    it('l’auteur retiré de l’équipe ne modifie plus sa note', async () => {
      await sansRegles(t.env, async (db) => {
        await updateDoc(doc(db, `${N}/equipe1`), { creeLe: ilYA(1) });
        await updateDoc(doc(db, 'dossiers/D1'), {
          equipeIds: ['interv-equipe2'],
          referentId: 'interv-equipe2',
        });
      });
      await ko(
        updateDoc(doc(bd(t.env, 'intervenant'), `${N}/equipe1`), {
          contenu: 'X',
          ...auditMaj('interv-equipe'),
        }),
      );
    });

    it('pas de suppression', async () => {
      await ko(deleteDoc(doc(bd(t.env, 'intervenant'), `${N}/equipe1`)));
      await ko(deleteDoc(doc(bd(t.env, 'superadmin'), `${N}/conf1`)));
    });
  });
});
