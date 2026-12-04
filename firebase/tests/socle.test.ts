/**
 * Socle : conditions d'accès communes (2FA, compte actif, claim concordant), collections d'administration
 * (`utilisateurs`, `equipe`, `config`, `statistiques`) et collections réservées à l'API.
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
  amorcer,
  anonyme,
  bd,
  environnementDeTest,
  ko,
  nouveauDossier,
  ok,
  sansRegles,
  SOUS_EMULATEUR,
  type CleActeur,
} from './outils';

describe.skipIf(!SOUS_EMULATEUR)('socle', () => {
  const t = environnementDeTest('socle');

  describe('conditions communes : 2FA, compte actif, claim concordant', () => {
    // Pour chacun de ces acteurs, TOUT est refusé, même ce que son rôle permettrait.
    const refuses: CleActeur[] = [
      'sans2fa',
      'superadminSans2fa',
      'inactif',
      'superadminInactif',
      'claimDivergent',
      'sansClaim',
      'sansDocument',
    ];

    it.each(refuses)('%s : lecture des dossiers, des notes et de l’agenda refusée', async (a) => {
      const db = bd(t.env, a);
      await ko(getDoc(doc(db, 'dossiers/D1')));
      await ko(getDocs(collection(db, 'dossiers')));
      await ko(getDoc(doc(db, 'dossiers/D1/notes/equipe1')));
      await ko(getDoc(doc(db, 'rendezVous/rv1')));
      await ko(getDoc(doc(db, 'partenaires/p1')));
    });

    it.each(refuses)('%s : écritures refusées (dossier, note, tâche, audit)', async (a) => {
      const acteur = ACTEURS[a];
      const db = bd(t.env, a);
      await ko(setDoc(doc(db, 'dossiers/NOUVEAU'), nouveauDossier(acteur.uid)));
      await ko(updateDoc(doc(db, 'dossiers/D1'), { 'identite.nom': 'X' }));
      await ko(getDoc(doc(db, 'taches/tInsertion')));
      await ko(getDoc(doc(db, 'audit/a1')));
    });

    it('le bénéficiaire n’a pas besoin de 2FA, mais un bénéficiaire inactif est refusé', async () => {
      await ok(getDoc(doc(bd(t.env, 'beneficiaire'), 'dossiers/D1')));
      await ko(getDoc(doc(bd(t.env, 'beneficiaireInactif'), 'dossiers/D1')));
    });

    it('un bénéficiaire dont le claim diverge est refusé', async () => {
      const db = bd(t.env, { ...ACTEURS.beneficiaire, claim: 'intervenant' });
      await ko(getDoc(doc(db, 'dossiers/D1')));
    });

    it('un bénéficiaire qui se présente comme personnel (claim superadmin) est refusé', async () => {
      const db = bd(t.env, { ...ACTEURS.beneficiaire, claim: 'superadmin', mfa: true });
      await ko(getDoc(doc(db, 'dossiers/D2')));
      await ko(getDoc(doc(db, 'audit/a1')));
    });

    it('mfaObligatoire == false : le personnel est accepté sans second facteur', async () => {
      await amorcer(t.env, { securite: { mfaObligatoire: false } });
      await ok(getDoc(doc(bd(t.env, 'sans2fa'), 'dossiers/D1')));
      await ok(getDoc(doc(bd(t.env, 'superadminSans2fa'), 'audit/a1')));
      // Le compte inactif et le claim divergent restent refusés.
      await ko(getDoc(doc(bd(t.env, 'inactif'), 'dossiers/D1')));
      await ko(getDoc(doc(bd(t.env, 'claimDivergent'), 'dossiers/D1')));
    });

    it('config/securite absent : 2FA exigé (valeur sûre)', async () => {
      await sansRegles(t.env, (db) => deleteDoc(doc(db, 'config/securite')));
      await ko(getDoc(doc(bd(t.env, 'sans2fa'), 'dossiers/D1')));
      await ok(getDoc(doc(bd(t.env, 'accueil'), 'dossiers/D1')));
    });

    // Q-25 : installation non amorcée — config/securite absent ⇒ DEFAUT_CONFIG_SECURITE (partage d'équipe
    // actif) ; config/portail absent ⇒ modules du portail inactifs. Jamais d'erreur d'évaluation.
    it('config/securite absent : valeurs par défaut (partageEquipeBase = true)', async () => {
      await sansRegles(t.env, (db) => deleteDoc(doc(db, 'config/securite')));
      await ok(getDoc(doc(bd(t.env, 'intervenantHors'), 'dossiers/D1')));
      await ok(getDocs(collection(bd(t.env, 'intervenantHors'), 'dossiers')));
    });

    it('config/portail absent : portail sans module, le bénéficiaire lit toujours son dossier', async () => {
      await sansRegles(t.env, (db) => deleteDoc(doc(db, 'config/portail')));
      const db = bd(t.env, 'beneficiaire');
      await ok(getDoc(doc(db, 'dossiers/D1')));
      await ko(getDocs(collection(db, 'dossiers/D1/messages')));
      await ko(
        setDoc(doc(db, 'dossiers/D1/messages/m9'), {
          auteurId: 'benef',
          auteurRole: 'beneficiaire',
          auteurNom: 'Test benef',
          contenu: 'Bonjour',
          creeLe: serverTimestamp(),
          luPar: ['benef'],
        }),
      );
    });

    // S-10 : sessions révoquées par l'API (utilisateurs/{uid}.jetonsValidesApres).
    it('jeton authentifié avant jetonsValidesApres : refusé ; après : accepté', async () => {
      const maintenant = Math.floor(Date.now() / 1000);
      const jeton = (authTime: number) => {
        const charge: Record<string, unknown> = {
          role: 'intervenant',
          auth_time: authTime,
          firebase: { sign_in_provider: 'password', sign_in_second_factor: 'totp', identities: {} },
        };
        return t.env.authenticatedContext('interv-equipe', charge).firestore();
      };
      await ok(getDoc(doc(jeton(maintenant - 600), 'dossiers/D1')));
      await sansRegles(t.env, (db) =>
        updateDoc(doc(db, 'utilisateurs/interv-equipe'), {
          jetonsValidesApres: Timestamp.fromMillis(Date.now() - 60_000),
        }),
      );
      await ko(getDoc(doc(jeton(maintenant - 600), 'dossiers/D1')));
      await ok(getDoc(doc(jeton(maintenant), 'dossiers/D1')));
    });

    // R-02 / R-03 : le courriel du jeton d'un bénéficiaire doit être celui de son profil (casse ignorée).
    describe('bénéficiaire : courriel du jeton = courriel du profil', () => {
      const lectures = async (
        db: ReturnType<typeof bd>,
        attendu: (p: Promise<unknown>) => Promise<unknown>,
      ) => {
        await attendu(getDoc(doc(db, 'dossiers/D1')));
        await attendu(getDocs(collection(db, 'dossiers/D1/messages')));
        await attendu(getDoc(doc(db, 'dossiers/D1/documents/portail1')));
        await attendu(getDoc(doc(db, 'rendezVous/rv1')));
        await attendu(getDoc(doc(db, 'notifications/n2')));
        await attendu(getDoc(doc(db, 'equipe/interv-equipe')));
        await attendu(getDoc(doc(db, 'dossiers/D1/objectifs/o1')));
      };
      const ecrireMessage = (db: ReturnType<typeof bd>, id: string) =>
        setDoc(doc(db, `dossiers/D1/messages/${id}`), {
          auteurId: 'benef',
          auteurRole: 'beneficiaire',
          auteurNom: 'Test benef',
          contenu: 'Bonjour',
          creeLe: serverTimestamp(),
          luPar: ['benef'],
        });

      it('jeton portant une autre adresse : tout est refusé (lectures, message, pièce, audit)', async () => {
        const db = bd(t.env, { ...ACTEURS.beneficiaire, courrielJeton: 'tiers@exemple.test' });
        await lectures(db, ko);
        await ko(ecrireMessage(db, 'm9'));
        await ko(
          setDoc(doc(db, 'dossiers/D1/documents/b9'), {
            nom: 'Pièce',
            categorie: 'identite',
            sensibilite: 'administratif',
            statut: 'depose',
            origine: 'portail',
            visiblePortail: true,
            deposePar: 'benef',
            creeLe: serverTimestamp(),
            creePar: 'benef',
            modifieLe: serverTimestamp(),
            modifiePar: 'benef',
          }),
        );
        await ko(
          setDoc(doc(db, 'audit/b9'), {
            date: serverTimestamp(),
            acteurId: 'benef',
            acteurRole: 'beneficiaire',
            action: 'modification',
            cible: { type: 'utilisateur', id: 'benef' },
            source: 'client',
          }),
        );
        // Même titulaire, créneaux du pré-dossier : refusés aussi.
        await ko(
          getDoc(
            doc(
              bd(t.env, { ...ACTEURS.beneficiairePre, courrielJeton: 'x@exemple.test' }),
              'creneaux/libre1',
            ),
          ),
        );
      });

      it('jeton sans courriel, ou profil sans courriel : refusé', async () => {
        await lectures(bd(t.env, { ...ACTEURS.beneficiaire, courrielJeton: null }), ko);
        await sansRegles(t.env, (s) => updateDoc(doc(s, 'utilisateurs/benef'), { courriel: '' }));
        await lectures(bd(t.env, { ...ACTEURS.beneficiaire, courrielJeton: '' }), ko);
      });

      it('même adresse en casse différente (jeton ou profil) : permis', async () => {
        const db = bd(t.env, { ...ACTEURS.beneficiaire, courrielJeton: 'Benef@Exemple.TEST' });
        await lectures(db, ok);
        await ok(ecrireMessage(db, 'm9'));
        await sansRegles(t.env, (s) =>
          updateDoc(doc(s, 'utilisateurs/benef'), { courriel: 'BENEF@exemple.test' }),
        );
        await lectures(bd(t.env, 'beneficiaire'), ok);
      });

      it('profil modifié par l’API vers une autre adresse : l’ancien jeton perd tout droit', async () => {
        await sansRegles(t.env, (s) =>
          updateDoc(doc(s, 'utilisateurs/benef'), { courriel: 'nouvelle@exemple.test' }),
        );
        await lectures(bd(t.env, 'beneficiaire'), ko);
        await lectures(bd(t.env, { ...ACTEURS.beneficiaire, courrielJeton: 'nouvelle@exemple.test' }), ok);
      });

      it('personnel : aucun contrôle du courriel (jeton sans courriel ou autre adresse)', async () => {
        await ok(getDoc(doc(bd(t.env, { ...ACTEURS.intervenant, courrielJeton: null }), 'dossiers/D1')));
        await ok(
          getDoc(doc(bd(t.env, { ...ACTEURS.superadmin, courrielJeton: 'autre@exemple.test' }), 'audit/a1')),
        );
      });

      // T-02 : adresse concordante mais non vérifiée (remise sans vérification après un changement d'adresse).
      it('lié à un dossier, adresse concordante non vérifiée : tout est refusé', async () => {
        const db = bd(t.env, { ...ACTEURS.beneficiaire, courrielVerifie: false });
        await lectures(db, ko);
        await ko(getDoc(doc(db, 'dossiers/D1/foyer/f1')));
        await ko(getDoc(doc(db, 'dossiers/D1/etapes/s1')));
        await ko(ecrireMessage(db, 'm9'));
        // Pré-dossier lié (compte auto-inscrit qui a déposé une pré-demande) : même exigence.
        const pre = bd(t.env, { ...ACTEURS.beneficiairePre, courrielVerifie: false });
        await ko(getDoc(doc(pre, 'dossiers/P1')));
        await ko(getDoc(doc(pre, 'creneaux/libre1')));
        // Claim absent : traité comme non vérifié.
        const sansClaim = t.env
          .authenticatedContext('benef', {
            role: 'beneficiaire',
            email: 'benef@exemple.test',
            firebase: { sign_in_provider: 'password', identities: {} },
          })
          .firestore();
        await ko(getDoc(doc(sansClaim, 'dossiers/D1')));
      });

      it('lié à un dossier, adresse vérifiée : accepté', async () => {
        const db = bd(t.env, { ...ACTEURS.beneficiaire, courrielVerifie: true });
        await lectures(db, ok);
        await ok(getDoc(doc(db, 'dossiers/D1/foyer/f1')));
        await ok(ecrireMessage(db, 'm9'));
        await ok(
          getDoc(doc(bd(t.env, { ...ACTEURS.beneficiairePre, courrielVerifie: true }), 'dossiers/P1')),
        );
      });

      it('sans dossier lié, adresse non vérifiée : ce qu’il lisait reste lisible', async () => {
        await sansRegles(t.env, (s) =>
          setDoc(doc(s, 'notifications/nSans'), {
            destinataireId: 'benef-sans',
            type: 'systeme',
            titre: 'Bienvenue',
            lu: false,
            creeLe: Timestamp.now(),
          }),
        );
        const db = bd(t.env, 'beneficiaireSansDossier');
        await ok(getDoc(doc(db, 'notifications/nSans')));
        await ok(updateDoc(doc(db, 'notifications/nSans'), { lu: true }));
        await ok(getDoc(doc(db, 'utilisateurs/benef-sans')));
        await ok(getDoc(doc(db, 'config/portail')));
        // … mais toujours rien d'un dossier.
        await ko(getDoc(doc(db, 'dossiers/D1')));
        // Adresse discordante : refusé, vérifiée ou non.
        await ko(
          getDoc(
            doc(
              bd(t.env, { ...ACTEURS.beneficiaireSansDossier, courrielJeton: 'x@exemple.test' }),
              'notifications/nSans',
            ),
          ),
        );
      });
    });

    it('la désactivation prend effet immédiatement (document lu à chaque requête)', async () => {
      const db = bd(t.env, 'intervenant');
      await ok(getDoc(doc(db, 'dossiers/D1')));
      await sansRegles(t.env, (s) => updateDoc(doc(s, 'utilisateurs/interv-equipe'), { actif: false }));
      await ko(getDoc(doc(db, 'dossiers/D1')));
    });

    it('un changement de rôle dans le document sans claim à jour bloque l’accès', async () => {
      await sansRegles(t.env, (s) => updateDoc(doc(s, 'utilisateurs/accueil'), { role: 'intervenant' }));
      await ko(getDoc(doc(bd(t.env, 'accueil'), 'dossiers/D1')));
    });

    it('non connecté : tout est refusé, config/portail et config/organisme compris (N-07)', async () => {
      const db = anonyme(t.env);
      await ko(getDoc(doc(db, 'config/portail')));
      await ko(getDoc(doc(db, 'config/organisme')));
      await ko(getDoc(doc(db, 'config/securite')));
      await ko(getDoc(doc(db, 'config/ari')));
      await ko(getDoc(doc(db, 'dossiers/D1')));
      await ko(getDocs(collection(db, 'dossiers')));
      await ko(getDoc(doc(db, 'utilisateurs/superadmin')));
      await ko(getDoc(doc(db, 'equipe/interv-equipe')));
      await ko(setDoc(doc(db, 'audit/x'), { action: 'lecture' }));
      await ko(getDoc(doc(db, 'rendezVous/rv1')));
    });
  });

  describe('utilisateurs/{uid}', () => {
    it('lecture : soi-même (même sans 2FA, pour l’amorçage de session) et superadmin', async () => {
      await ok(getDoc(doc(bd(t.env, 'intervenant'), 'utilisateurs/interv-equipe')));
      await ok(getDoc(doc(bd(t.env, 'sans2fa'), 'utilisateurs/interv-equipe')));
      await ok(getDoc(doc(bd(t.env, 'beneficiaire'), 'utilisateurs/benef')));
      await ok(getDoc(doc(bd(t.env, 'superadmin'), 'utilisateurs/interv-equipe')));
      await ok(getDocs(collection(bd(t.env, 'superadmin'), 'utilisateurs')));
    });

    // T-02 : le profil d'un bénéficiaire n'est lisible par son titulaire qu'avec le courriel du profil.
    it('bénéficiaire : son profil exige le courriel du profil (pas l’adresse vérifiée)', async () => {
      await ko(
        getDoc(
          doc(
            bd(t.env, { ...ACTEURS.beneficiaire, courrielJeton: 'tiers@exemple.test' }),
            'utilisateurs/benef',
          ),
        ),
      );
      await ko(
        getDoc(doc(bd(t.env, { ...ACTEURS.beneficiaire, courrielJeton: null }), 'utilisateurs/benef')),
      );
      await ok(
        getDoc(
          doc(
            bd(t.env, { ...ACTEURS.beneficiaire, courrielJeton: 'BENEF@exemple.test' }),
            'utilisateurs/benef',
          ),
        ),
      );
      await ok(
        getDoc(doc(bd(t.env, { ...ACTEURS.beneficiaire, courrielVerifie: false }), 'utilisateurs/benef')),
      );
      await ok(getDoc(doc(bd(t.env, 'beneficiaireSansDossier'), 'utilisateurs/benef-sans')));
      // Profil sans courriel : refusé.
      await sansRegles(t.env, (s) => updateDoc(doc(s, 'utilisateurs/benef'), { courriel: '' }));
      await ko(getDoc(doc(bd(t.env, { ...ACTEURS.beneficiaire, courrielJeton: '' }), 'utilisateurs/benef')));
      // Le superadmin lit toujours ce profil.
      await ok(getDoc(doc(bd(t.env, 'superadmin'), 'utilisateurs/benef')));
    });

    it('personnel : son profil reste lisible sans autre condition ; document absent lisible comme inexistant', async () => {
      await ok(
        getDoc(doc(bd(t.env, { ...ACTEURS.intervenant, courrielJeton: null }), 'utilisateurs/interv-equipe')),
      );
      await ok(
        getDoc(
          doc(
            bd(t.env, { ...ACTEURS.sans2fa, courrielJeton: 'autre@exemple.test' }),
            'utilisateurs/interv-equipe',
          ),
        ),
      );
      const absent = await ok(
        getDoc(
          doc(
            bd(t.env, { uid: 'sans-profil', role: 'beneficiaire', mfa: false }),
            'utilisateurs/sans-profil',
          ),
        ),
      );
      if (absent.exists()) throw new Error('profil inattendu');
      await ok(getDoc(doc(bd(t.env, 'sansDocument'), 'utilisateurs/fantome')));
      await ko(
        getDoc(
          doc(bd(t.env, { uid: 'sans-profil', role: 'beneficiaire', mfa: false }), 'utilisateurs/autre'),
        ),
      );
    });

    it('lecture refusée pour les autres, admin compris', async () => {
      await ko(getDoc(doc(bd(t.env, 'adminEtendu'), 'utilisateurs/interv-equipe')));
      await ko(getDoc(doc(bd(t.env, 'intervenant'), 'utilisateurs/superadmin')));
      await ko(getDoc(doc(bd(t.env, 'beneficiaire'), 'utilisateurs/benef-autre')));
      await ko(getDocs(collection(bd(t.env, 'adminEtendu'), 'utilisateurs')));
      await ko(getDocs(collection(bd(t.env, 'intervenant'), 'utilisateurs')));
    });

    it('aucune écriture client, même sur soi-même et même superadmin (élévation de privilèges)', async () => {
      await ko(
        updateDoc(doc(bd(t.env, 'intervenant'), 'utilisateurs/interv-equipe'), { role: 'superadmin' }),
      );
      await ko(
        updateDoc(doc(bd(t.env, 'adminRestreint'), 'utilisateurs/admin-restreint'), {
          'permissions.notes': 3,
        }),
      );
      await ko(updateDoc(doc(bd(t.env, 'inactif'), 'utilisateurs/interv-inactif'), { actif: true }));
      await ko(
        updateDoc(doc(bd(t.env, 'superadmin'), 'utilisateurs/admin-zero'), { 'permissions.dossiers': 2 }),
      );
      await ko(
        setDoc(doc(bd(t.env, 'beneficiaire'), 'utilisateurs/nouveau'), { role: 'superadmin', actif: true }),
      );
      await ko(deleteDoc(doc(bd(t.env, 'superadmin'), 'utilisateurs/benef')));
    });
  });

  describe('equipe/{uid}', () => {
    it('lecture : tout le personnel', async () => {
      for (const a of ['superadmin', 'adminZero', 'intervenant', 'accueil', 'benevole'] as const) {
        await ok(getDoc(doc(bd(t.env, a), 'equipe/interv-equipe')));
      }
      await ok(getDocs(collection(bd(t.env, 'benevole'), 'equipe')));
    });

    it('bénéficiaire : son référent uniquement', async () => {
      const db = bd(t.env, 'beneficiaire');
      await ok(getDoc(doc(db, 'equipe/interv-equipe')));
      await ko(getDoc(doc(db, 'equipe/interv-equipe2')));
      await ko(getDoc(doc(db, 'equipe/interv-hors')));
      await ko(getDocs(collection(db, 'equipe')));
      await ok(getDoc(doc(bd(t.env, 'autreBeneficiaire'), 'equipe/interv-hors')));
    });

    it('aucune écriture client', async () => {
      await ko(
        setDoc(doc(bd(t.env, 'superadmin'), 'equipe/x'), {
          nom: 'X',
          prenom: 'Y',
          role: 'admin',
          actif: true,
        }),
      );
      await ko(updateDoc(doc(bd(t.env, 'intervenant'), 'equipe/interv-equipe'), { role: 'superadmin' }));
      await ko(deleteDoc(doc(bd(t.env, 'superadmin'), 'equipe/accueil')));
    });
  });

  describe('config/*', () => {
    it('portail, organisme, securite et ari : tout utilisateur connecté (N-07 : jamais anonyme)', async () => {
      for (const a of [
        'superadmin',
        'intervenant',
        'benevole',
        'beneficiaire',
        'beneficiaireSansDossier',
        'sans2fa',
      ] as const) {
        for (const nom of ['portail', 'organisme', 'securite', 'ari']) {
          await ok(getDoc(doc(bd(t.env, a), `config/${nom}`)));
        }
      }
      await ko(getDoc(doc(anonyme(t.env), 'config/organisme')));
    });

    it('les modules du portail restent évalués pour un bénéficiaire (get() interne, pas la règle de lecture)', async () => {
      await ok(getDocs(collection(bd(t.env, 'beneficiaire'), 'dossiers/D1/messages')));
    });

    it('document de configuration inconnu et liste : refusés', async () => {
      await ko(getDoc(doc(bd(t.env, 'superadmin'), 'config/secret')));
      await ko(getDocs(collection(bd(t.env, 'superadmin'), 'config')));
    });

    it('aucune écriture client (même superadmin, même admin basculePortail)', async () => {
      await ko(
        updateDoc(doc(bd(t.env, 'superadmin'), 'config/portail'), { 'modules.messagerie.actif': false }),
      );
      await ko(updateDoc(doc(bd(t.env, 'superadmin'), 'config/securite'), { mfaObligatoire: false }));
      await ko(updateDoc(doc(bd(t.env, 'intervenant'), 'config/securite'), { partageEquipeBase: true }));
      await ko(setDoc(doc(bd(t.env, 'beneficiaire'), 'config/portail'), { modules: {} }));
      await ko(deleteDoc(doc(bd(t.env, 'superadmin'), 'config/organisme')));
      await ko(setDoc(doc(anonyme(t.env), 'config/ari'), { actif: true }));
    });
  });

  describe('statistiques/*', () => {
    it('global : superadmin et admin statistiques ≥ 2', async () => {
      await ok(getDoc(doc(bd(t.env, 'superadmin'), 'statistiques/global')));
      await ok(getDoc(doc(bd(t.env, 'adminEtendu'), 'statistiques/global')));
      await ko(getDoc(doc(bd(t.env, 'adminRestreint'), 'statistiques/global')));
      await ko(getDoc(doc(bd(t.env, 'intervenant'), 'statistiques/global')));
      await ko(getDoc(doc(bd(t.env, 'accueil'), 'statistiques/global')));
    });

    it('pôle : admin statistiques ≥ 1 dont les pôles contiennent le domaine ; niveaux ≥ 2', async () => {
      await ok(getDoc(doc(bd(t.env, 'adminRestreint'), 'statistiques/pole_logement')));
      await ko(getDoc(doc(bd(t.env, 'adminRestreint'), 'statistiques/pole_insertion')));
      await ko(getDoc(doc(bd(t.env, 'adminRestreint'), 'statistiques/pole_aide_materielle')));
      await ok(getDoc(doc(bd(t.env, 'adminEtendu'), 'statistiques/pole_insertion')));
      await ko(getDoc(doc(bd(t.env, 'adminZero'), 'statistiques/pole_logement')));
      await ko(getDoc(doc(bd(t.env, 'intervenant'), 'statistiques/pole_logement')));
    });

    it('intervenant : ses propres statistiques uniquement', async () => {
      await ok(getDoc(doc(bd(t.env, 'intervenant'), 'statistiques/intervenant_interv-equipe')));
      await ko(getDoc(doc(bd(t.env, 'intervenant'), 'statistiques/intervenant_interv-hors')));
      await ok(getDoc(doc(bd(t.env, 'superadmin'), 'statistiques/intervenant_interv-hors')));
      await ok(getDoc(doc(bd(t.env, 'adminEtendu'), 'statistiques/intervenant_interv-hors')));
      await ko(getDoc(doc(bd(t.env, 'adminRestreint'), 'statistiques/intervenant_interv-equipe')));
    });

    it('liste : superadmin et admin ≥ 2 seulement ; aucune écriture client', async () => {
      await ok(getDocs(collection(bd(t.env, 'superadmin'), 'statistiques')));
      await ok(getDocs(collection(bd(t.env, 'adminEtendu'), 'statistiques')));
      await ko(getDocs(collection(bd(t.env, 'adminRestreint'), 'statistiques')));
      await ko(setDoc(doc(bd(t.env, 'superadmin'), 'statistiques/global'), { valeurs: {} }));
      await ko(updateDoc(doc(bd(t.env, 'adminEtendu'), 'statistiques/pole_logement'), { valeurs: { x: 1 } }));
      await ko(getDoc(doc(bd(t.env, 'beneficiaire'), 'statistiques/global')));
      await ko(getDoc(doc(bd(t.env, 'benevole'), 'statistiques/global')));
    });
  });

  describe('collections réservées à l’API et collections inconnues', () => {
    it.each(['courriels/c1', 'limites/l1', 'systeme/s1', 'mfaAide/x', 'inconnue/x'])(
      '%s : aucun accès client',
      async (chemin) => {
        await ko(getDoc(doc(bd(t.env, 'superadmin'), chemin)));
        await ko(setDoc(doc(bd(t.env, 'superadmin'), chemin), { a: 1 }));
      },
    );

    it('courriels et limites : liste refusée même au superadmin', async () => {
      await ko(getDocs(collection(bd(t.env, 'superadmin'), 'courriels')));
      await ko(getDocs(collection(bd(t.env, 'superadmin'), 'limites')));
    });

    it('sous-collection inconnue d’un dossier : refusée', async () => {
      await ko(getDoc(doc(bd(t.env, 'superadmin'), 'dossiers/D1/inconnue/x')));
      await ko(setDoc(doc(bd(t.env, 'superadmin'), 'dossiers/D1/inconnue/x'), { a: 1 }));
    });
  });
});
