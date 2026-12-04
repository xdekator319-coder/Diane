/**
 * Outils communs aux tests des règles (émulateur Firestore).
 * Les tests ne s'exécutent que si FIRESTORE_EMULATOR_HOST est défini (via `npm run test:regles`).
 *
 * Contenu :
 * - `creerEnvironnement()` : environnement de test chargé avec firebase/firestore.rules ;
 * - `ACTEURS` / `bd(env, acteur)` : fabrique d'acteurs (document utilisateurs/{uid} + jeton simulé) ;
 * - `amorcer(env)` : jeu de données de référence, écrit SANS règles ;
 * - `ok()` / `ko()` : assertions (succès / refus) comptées ;
 * - constructeurs de documents valides pour les écritures client.
 *
 * Jeton simulé : `@firebase/rules-unit-testing` 6.x fusionne les options passées à `authenticatedContext`
 * dans la charge utile du JWT non signé (createMockUserToken de @firebase/util), APRÈS ses valeurs par défaut.
 * On remplace donc l'objet `firebase` entier : `{ sign_in_provider: 'password', sign_in_second_factor: 'totp' }`
 * produit `request.auth.token.firebase.sign_in_second_factor == 'totp'` dans les règles.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { doc, serverTimestamp, Timestamp, writeBatch, type Firestore } from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach } from 'vitest';

export const ID_PROJET_TEST = 'demo-diane';
export const SOUS_EMULATEUR = !!process.env.FIRESTORE_EMULATOR_HOST;

const cheminRegles = join(dirname(fileURLToPath(import.meta.url)), '..', 'firestore.rules');

export async function creerEnvironnement(): Promise<RulesTestEnvironment> {
  const [host, port] = (process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080').split(':');
  return initializeTestEnvironment({
    projectId: ID_PROJET_TEST,
    firestore: {
      rules: readFileSync(cheminRegles, 'utf8'),
      host: host ?? '127.0.0.1',
      port: Number(port ?? 8080),
    },
  });
}

// ---------------------------------------------------------------------------
// Assertions comptées
// ---------------------------------------------------------------------------

let compteur = 0;

/** L'opération doit réussir. */
export async function ok<T>(p: Promise<T>): Promise<T> {
  compteur++;
  return assertSucceeds(p);
}

/** L'opération doit être refusée par les règles. */
export async function ko(p: Promise<unknown>): Promise<void> {
  compteur++;
  await assertFails(p);
}

export function nombreAssertions(): number {
  return compteur;
}

// ---------------------------------------------------------------------------
// Fabrique d'acteurs
// ---------------------------------------------------------------------------

type NiveauxPermissions = {
  dossiers: number;
  notes: number;
  plans: number;
  assignations: number;
  statistiques: number;
  basculePortail: boolean;
};

export interface Acteur {
  uid: string;
  /** Rôle du document utilisateurs/{uid}. */
  role: string;
  /** Rôle porté par le claim (défaut : `role`). `null` : aucun claim. */
  claim?: string | null;
  actif?: boolean;
  /** Second facteur TOTP dans le jeton (défaut : vrai). */
  mfa?: boolean;
  permissions?: NiveauxPermissions;
  poles?: string[];
  dossierId?: string;
  /** Pas de document utilisateurs/{uid}. */
  sansDocument?: boolean;
  /**
   * Courriel porté par le jeton (`email`). Défaut : `${uid}@exemple.test`, celui du profil écrit par `amorcer`.
   * `null` : aucun courriel dans le jeton.
   */
  courrielJeton?: string | null;
  /**
   * Claim `email_verified` du jeton (défaut : vrai). T-02 : exigé par les règles pour un bénéficiaire lié à un
   * dossier ; le compte auto-inscrit sans dossier peut ne pas l'avoir.
   */
  courrielVerifie?: boolean;
  /** `utilisateurs/{uid}.origine` (écrit par l'API seule) : 'auto_inscription' pour un compte créé en ligne. */
  origine?: string;
}

const perms = (
  dossiers: number,
  notes: number,
  plans: number,
  assignations: number,
  statistiques: number,
): NiveauxPermissions => ({ dossiers, notes, plans, assignations, statistiques, basculePortail: false });

export const ACTEURS = {
  superadmin: { uid: 'superadmin', role: 'superadmin' },
  /** Préréglage « Coordination (droits étendus) » {2,2,2,2,3}. */
  adminEtendu: { uid: 'admin-etendu', role: 'admin', permissions: perms(2, 2, 2, 2, 3) },
  /** Préréglage « Logistique / pôle (droits restreints) » {1,0,1,1,1}, pôle logement. */
  adminRestreint: {
    uid: 'admin-restreint',
    role: 'admin',
    permissions: perms(1, 0, 1, 1, 1),
    poles: ['logement'],
  },
  /** Admin à accès complet aux notes (notes == 3). */
  adminNotes3: { uid: 'admin-notes3', role: 'admin', permissions: perms(2, 3, 3, 2, 3) },
  /** Admin lecture seule des notes d'équipe (notes == 1), aucun accès dossier. */
  adminNotes1: { uid: 'admin-notes1', role: 'admin', permissions: perms(0, 1, 0, 0, 0) },
  /** Admin sans accès dossier mais pilotage des assignations (assignations == 2). */
  adminAssign2: { uid: 'admin-assign2', role: 'admin', permissions: perms(0, 0, 0, 2, 0) },
  /**
   * Admin `dossiers == 1` + `assignations == 2` : création d'un dossier avec équipe initiale (profil de création
   * le plus coûteux pour le budget de 1000 expressions, voir tests/budget.test.ts).
   */
  adminD1Assign2: { uid: 'admin-d1a2', role: 'admin', permissions: perms(1, 0, 0, 2, 0) },
  /** Admin sans aucune permission. */
  adminZero: { uid: 'admin-zero', role: 'admin', permissions: perms(0, 0, 0, 0, 0) },
  intervenant: { uid: 'interv-equipe', role: 'intervenant' },
  /** Second intervenant de l'équipe de D1, hors du cercle des notes confidentielles. */
  intervenant2: { uid: 'interv-equipe2', role: 'intervenant' },
  intervenantHors: { uid: 'interv-hors', role: 'intervenant' },
  accueil: { uid: 'accueil', role: 'accueil' },
  benevole: { uid: 'benevole', role: 'benevole' },
  beneficiaire: { uid: 'benef', role: 'beneficiaire', mfa: false, dossierId: 'D1' },
  autreBeneficiaire: { uid: 'benef-autre', role: 'beneficiaire', mfa: false, dossierId: 'D2' },
  /**
   * Compte auto-inscrit (`origine: 'auto_inscription'`) lié au pré-dossier P1 qu'il a déposé (courriel du profil =
   * `coordonnees.courriel` de P1). Les bénéficiaires `benef` et `benef-autre` ont un compte créé par le personnel.
   */
  beneficiairePre: {
    uid: 'benef-pre',
    role: 'beneficiaire',
    mfa: false,
    dossierId: 'P1',
    origine: 'auto_inscription',
  },
  /** Compte du portail auto-inscrit, sans dossier lié (`dossierId` absent), adresse non encore confirmée. */
  beneficiaireSansDossier: {
    uid: 'benef-sans',
    role: 'beneficiaire',
    mfa: false,
    courrielVerifie: false,
    origine: 'auto_inscription',
  },
  /** Intervenant de l'équipe de D1 connecté SANS second facteur. */
  sans2fa: { uid: 'interv-equipe', role: 'intervenant', mfa: false },
  superadminSans2fa: { uid: 'superadmin', role: 'superadmin', mfa: false },
  /** Compte désactivé (intervenant de l'équipe de D1). */
  inactif: { uid: 'interv-inactif', role: 'intervenant', actif: false },
  superadminInactif: { uid: 'super-inactif', role: 'superadmin', actif: false },
  beneficiaireInactif: { uid: 'benef-inactif', role: 'beneficiaire', actif: false, mfa: false },
  /** Claim « superadmin » mais document « accueil » (claim ≠ document). */
  claimDivergent: { uid: 'claim-divergent', role: 'accueil', claim: 'superadmin' },
  /** Sans claim de rôle. */
  sansClaim: { uid: 'sans-claim', role: 'superadmin', claim: null },
  /** Claim superadmin sans document utilisateurs/{uid}. */
  sansDocument: { uid: 'fantome', role: 'superadmin', sansDocument: true },
} satisfies Record<string, Acteur>;

export type CleActeur = keyof typeof ACTEURS;

/** Instance Firestore authentifiée comme `acteur`. */
export function bd(env: RulesTestEnvironment, acteur: Acteur | CleActeur): Firestore {
  const a: Acteur = typeof acteur === 'string' ? ACTEURS[acteur] : acteur;
  const claim = a.claim === undefined ? a.role : a.claim;
  const jeton: Record<string, unknown> = {
    firebase:
      a.mfa === false
        ? { sign_in_provider: 'password', identities: {} }
        : { sign_in_provider: 'password', sign_in_second_factor: 'totp', identities: {} },
  };
  if (claim !== null) jeton.role = claim;
  const courriel = a.courrielJeton === undefined ? `${a.uid}@exemple.test` : a.courrielJeton;
  if (courriel !== null) jeton.email = courriel;
  jeton.email_verified = a.courrielVerifie ?? true;
  return env.authenticatedContext(a.uid, jeton).firestore() as unknown as Firestore;
}

export function anonyme(env: RulesTestEnvironment): Firestore {
  return env.unauthenticatedContext().firestore() as unknown as Firestore;
}

// ---------------------------------------------------------------------------
// Données de référence
// ---------------------------------------------------------------------------

export const maintenant = (): Timestamp => Timestamp.now();
export const ilYA = (heures: number): Timestamp => Timestamp.fromMillis(Date.now() - heures * 3600 * 1000);
export const dans = (heures: number): Timestamp => Timestamp.fromMillis(Date.now() + heures * 3600 * 1000);

const audit = (par: string) => ({ creeLe: ilYA(48), creePar: par, modifieLe: ilYA(48), modifiePar: par });

export const CONFIG_SECURITE = {
  mfaObligatoire: true,
  partageEquipeBase: true,
  verrouillageInactiviteMin: 30,
  inactiviteAlerteJours: 30,
  rappelsHeures: [48, 24],
  alerteExpirationJours: [30, 7],
  conservationAnnees: 5,
};

export const CONFIG_PORTAIL = {
  modules: {
    autoInscription: { actif: false, domaines: [], quotaMensuel: null },
    priseRdv: { actif: true },
    depotPieces: { actif: true },
    planPartage: { actif: true },
    messagerie: { actif: true },
    ari: { actif: true },
  },
};

export function dossierStocke(o: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    numero: 'D-250101-ABCD',
    statut: 'actif',
    canal: 'accueil',
    identite: { nom: 'Tremblay', prenom: 'Alex', langues: ['fr'], interpretariat: false },
    coordonnees: { telephones: [], sansDomicileFixe: false },
    recherche: ['tremblay', 'alex'],
    cleDoublon: 'tremblay|alex|',
    referentId: null,
    equipeIds: [],
    beneficiaireUid: null,
    domaines: ['social'],
    urgenceGlobale: null,
    urgences: {},
    consentement: { statut: 'absent', partageEquipe: false, partagePartenaires: false },
    ...audit('accueil'),
    ...o,
  };
}

/** Écrit le jeu de données de référence (règles désactivées). */
export async function amorcer(
  env: RulesTestEnvironment,
  surcharges: { securite?: Record<string, unknown>; portail?: Record<string, unknown> } = {},
): Promise<void> {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore() as unknown as Firestore;
    // Un seul lot d'écriture (rapide) : `ecrire` ne fait qu'empiler.
    const lot = writeBatch(db);
    const ecrire = async (chemin: string, donnees: Record<string, unknown>) => {
      lot.set(doc(db, chemin), donnees);
    };

    // Utilisateurs
    const tous: Acteur[] = Object.values(ACTEURS);
    const vus = new Set<string>();
    for (const a of tous) {
      if (a.sansDocument || vus.has(a.uid)) continue;
      vus.add(a.uid);
      await ecrire(`utilisateurs/${a.uid}`, {
        courriel: `${a.uid}@exemple.test`,
        nom: a.uid,
        prenom: 'Test',
        role: a.role,
        actif: a.actif ?? true,
        ...(a.permissions ? { permissions: a.permissions } : {}),
        ...(a.poles ? { poles: a.poles } : {}),
        ...(a.dossierId ? { dossierId: a.dossierId } : {}),
        ...(a.origine ? { origine: a.origine } : {}),
        creeLe: maintenant(),
        creePar: 'superadmin',
        modifieLe: maintenant(),
      });
      if (a.role !== 'beneficiaire') {
        await ecrire(`equipe/${a.uid}`, { nom: a.uid, prenom: 'Test', role: a.role, actif: a.actif ?? true });
      }
    }

    // Configuration
    await ecrire('config/securite', { ...CONFIG_SECURITE, ...surcharges.securite });
    await ecrire('config/portail', { ...CONFIG_PORTAIL, ...surcharges.portail });
    await ecrire('config/organisme', {
      nom: 'Organisme test',
      fuseauHoraire: 'America/Toronto',
      mentionsConsentement: 'x',
      versionConsentement: '1.0',
    });
    await ecrire('config/ari', {
      actif: false,
      fournisseur: 'aucun',
      audiences: {},
      contexteDossier: false,
      quotaJournalierParUtilisateur: 0,
    });
    await ecrire('config/secret', { cle: 'ne doit jamais être lue' });

    // Dossiers
    await ecrire(
      'dossiers/D1',
      dossierStocke({
        referentId: 'interv-equipe',
        equipeIds: ['interv-equipe', 'interv-equipe2', 'interv-inactif'],
        beneficiaireUid: 'benef',
      }),
    );
    await ecrire(
      'dossiers/D2',
      dossierStocke({
        numero: 'D-250101-EFGH',
        referentId: 'interv-hors',
        equipeIds: ['interv-hors'],
        beneficiaireUid: 'benef-autre',
      }),
    );
    await ecrire(
      'dossiers/P1',
      dossierStocke({
        numero: 'D-250101-PRED',
        statut: 'pre_dossier',
        canal: 'portail',
        beneficiaireUid: 'benef-pre',
        coordonnees: { telephones: [], sansDomicileFixe: false, courriel: 'benef-pre@exemple.test' },
      }),
    );

    for (const d of ['D1', 'D2']) {
      const p = `dossiers/${d}`;
      await ecrire(`${p}/contacts/c1`, { nom: 'Proche', lien: 'sœur', role: 'proche', ...audit('accueil') });
      await ecrire(`${p}/foyer/f1`, { prenom: 'Enfant', lien: 'enfant', aCharge: true, ...audit('accueil') });
      await ecrire(`${p}/consentements/k1`, {
        versionTexte: '1.0',
        finalites: 'Accompagnement',
        partageEquipe: true,
        partagePartenaires: false,
        mode: 'verbal_consigne',
        signataire: 'Alex Tremblay',
        recueilliPar: 'accueil',
        date: ilYA(48),
        creeLe: ilYA(48),
        creePar: 'accueil',
      });
      await ecrire(`${p}/evaluations/e1`, {
        type: 'initiale',
        date: ilYA(48),
        domaines: { logement: { niveau: 'eleve', besoins: ['hébergement'] } },
        urgenceGlobale: 'eleve',
        synthese: 'Situation psychosociale détaillée',
        ...audit('interv-equipe'),
      });
      await ecrire(`${p}/historique/h1`, {
        type: 'demarche',
        organisme: 'CLSC',
        nature: 'Suivi',
        statut: 'en_cours',
        ...audit('interv-equipe'),
      });
      const piece = (o: Record<string, unknown>) => ({
        nom: 'Pièce',
        statut: 'depose',
        origine: 'equipe',
        fichier: {
          taille: 10,
          mime: 'application/pdf',
          nomOriginal: 'a.pdf',
          sha256: 'a'.repeat(64),
          televerseLe: ilYA(48),
        },
        ...audit('interv-equipe'),
        ...o,
      });
      await ecrire(
        `${p}/documents/admin1`,
        piece({ categorie: 'identite', sensibilite: 'administratif', visiblePortail: false }),
      );
      await ecrire(
        `${p}/documents/sens1`,
        piece({ categorie: 'sante', sensibilite: 'sensible', visiblePortail: false }),
      );
      await ecrire(
        `${p}/documents/portail1`,
        piece({ categorie: 'domicile', sensibilite: 'administratif', visiblePortail: true }),
      );
      await ecrire(
        `${p}/documents/sensPortail`,
        piece({ categorie: 'ressources', sensibilite: 'sensible', visiblePortail: true }),
      );
      const note = (o: Record<string, unknown>) => ({
        auteurId: 'interv-equipe',
        auteurNom: 'Intervenant',
        date: ilYA(48),
        modalite: 'entretien',
        thematiques: ['social'],
        contenu: 'Contenu de la note',
        confidentialite: 'equipe',
        cercle: [],
        ...audit('interv-equipe'),
        ...o,
      });
      await ecrire(`${p}/notes/equipe1`, note({}));
      await ecrire(
        `${p}/notes/conf1`,
        note({ confidentialite: 'confidentielle', cercle: ['interv-equipe'] }),
      );
      // Note confidentielle dont le cercle inclut l'admin restreint et l'accueil (ne doit pas suffire).
      await ecrire(
        `${p}/notes/confAdmin`,
        note({
          confidentialite: 'confidentielle',
          cercle: ['interv-equipe', 'admin-restreint', 'accueil', 'admin-notes1'],
        }),
      );
      const plan = {
        domaine: 'logement',
        horizon: 'court',
        statut: 'actif',
        ordre: 1,
        ...audit('interv-equipe'),
      };
      await ecrire(`${p}/objectifs/o1`, { titre: 'Logement', partageBeneficiaire: true, ...plan });
      await ecrire(`${p}/objectifs/o2`, { titre: 'Interne', partageBeneficiaire: false, ...plan });
      const etape = {
        objectifId: 'o1',
        responsableType: 'intervenant',
        statut: 'en_cours',
        ordre: 1,
        ...audit('interv-equipe'),
      };
      await ecrire(`${p}/etapes/s1`, { titre: 'Visite', partageBeneficiaire: true, ...etape });
      await ecrire(`${p}/etapes/s2`, { titre: 'Interne', partageBeneficiaire: false, ...etape });
      await ecrire(`${p}/planRevisions/r1`, {
        date: ilYA(48),
        commentaire: 'Révision',
        instantane: { objectifs: [], etapes: [] },
        par: 'interv-equipe',
        parNom: 'Intervenant',
      });
      await ecrire(`${p}/orientations/or1`, {
        partenaireId: 'p1',
        partenaireNom: 'Refuge',
        motif: 'Hébergement',
        domaine: 'logement',
        statut: 'envoyee',
        consentementVerifie: true,
        dateEnvoi: ilYA(48),
        historiqueStatuts: [],
        ...audit('interv-equipe'),
      });
      await ecrire(`${p}/messages/m1`, {
        auteurId: 'interv-equipe',
        auteurRole: 'personnel',
        auteurNom: 'Intervenant',
        contenu: 'Bonjour',
        creeLe: ilYA(48),
        luPar: ['interv-equipe'],
      });
      await ecrire(`${p}/interne/controle`, { doublonsPotentiels: [], verifieLe: ilYA(48) });
    }

    // Agenda
    const rdv = (o: Record<string, unknown>) => ({
      titre: 'Suivi',
      type: 'individuel',
      categorie: 'suivi',
      debut: dans(24),
      fin: dans(25),
      dossierId: 'D1',
      beneficiaireUid: 'benef',
      intervenantIds: ['interv-equipe'],
      lieu: { type: 'salle' },
      statut: 'planifie',
      visiblePortail: true,
      rappels: { envoyes: [] },
      ...audit('accueil'),
      ...o,
    });
    await ecrire('rendezVous/rv1', rdv({}));
    await ecrire('rendezVous/rv2', rdv({ dossierId: 'D2', beneficiaireUid: 'benef-autre' }));
    await ecrire('rendezVous/rvInterne', rdv({ visiblePortail: false }));
    const creneau = (statut: string) => ({
      debut: dans(24),
      fin: dans(25),
      intervenantId: 'interv-equipe',
      intervenantNom: 'Intervenant',
      categorie: 'accueil',
      lieu: { type: 'salle' },
      statut,
      ...audit('accueil'),
    });
    await ecrire('creneaux/libre1', creneau('libre'));
    await ecrire('creneaux/reserve1', { ...creneau('reserve'), rendezVousId: 'rv1' });
    await ecrire('salles/s1', { nom: 'Salle A', actif: true, ...audit('accueil') });
    await ecrire('partenaires/p1', {
      nom: 'Refuge',
      categories: ['hebergement'],
      domaines: ['logement'],
      contacts: [],
      actif: true,
      recherche: ['refuge'],
      ...audit('interv-equipe'),
    });

    // Tâches
    const tache = (o: Record<string, unknown>) => ({
      titre: 'Distribution',
      type: 'mission_benevole',
      assigneIds: ['benevole'],
      assigneNoms: ['Bénévole'],
      statut: 'a_faire',
      ...audit('admin-etendu'),
      ...o,
    });
    await ecrire('taches/tLogement', tache({ pole: 'logement' }));
    await ecrire(
      'taches/tInsertion',
      tache({ pole: 'insertion', assigneIds: ['interv-equipe'], ...audit('superadmin') }),
    );
    await ecrire(
      'taches/tRestreint',
      tache({ pole: 'insertion', assigneIds: [], ...audit('admin-restreint') }),
    );
    await ecrire(
      'taches/tInterv',
      tache({ type: 'tache', assigneIds: ['interv-equipe2'], dossierId: 'D1', ...audit('interv-equipe') }),
    );

    // Notifications, statistiques, audit, journaux API
    await ecrire('notifications/n1', {
      destinataireId: 'interv-equipe',
      type: 'message',
      titre: 'Nouveau',
      lu: false,
      creeLe: ilYA(1),
    });
    await ecrire('notifications/n2', {
      destinataireId: 'benef',
      type: 'rappel_rdv',
      titre: 'Rappel',
      lu: false,
      creeLe: ilYA(1),
    });
    for (const id of [
      'global',
      'pole_logement',
      'pole_insertion',
      'pole_aide_materielle',
      'intervenant_interv-equipe',
      'intervenant_interv-hors',
    ]) {
      await ecrire(`statistiques/${id}`, { calculeLe: ilYA(1), valeurs: {} });
    }
    await ecrire('audit/a1', {
      date: ilYA(1),
      acteurId: 'interv-equipe',
      acteurRole: 'intervenant',
      action: 'lecture',
      cible: { type: 'dossier', id: 'D1', dossierId: 'D1' },
      source: 'client',
    });
    await ecrire('courriels/c1', {
      a: 'x@exemple.test',
      gabarit: 'rappel',
      sujet: 'Rappel',
      statut: 'envoye',
      creeLe: ilYA(1),
    });
    await ecrire('limites/l1', { compte: 1 });
    await ecrire('mfaAide/x', { a: 1 });
    await lot.commit();
  });
}

/** Modifie un document sans règles (préparation d'un cas de test). */
export async function sansRegles(
  env: RulesTestEnvironment,
  action: (db: Firestore) => Promise<unknown>,
): Promise<void> {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await action(ctx.firestore() as unknown as Firestore);
  });
}

// ---------------------------------------------------------------------------
// Documents valides pour les écritures client
// ---------------------------------------------------------------------------

export const auditCreation = (uid: string) => ({
  creeLe: serverTimestamp(),
  creePar: uid,
  modifieLe: serverTimestamp(),
  modifiePar: uid,
});

export const auditMaj = (uid: string) => ({ modifieLe: serverTimestamp(), modifiePar: uid });

/** Nouveau dossier tel que le client doit l'écrire. */
export function nouveauDossier(uid: string, o: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    numero: 'D-251203-WXYZ',
    statut: 'actif',
    canal: 'accueil',
    identite: { nom: 'Gagnon', prenom: 'Sam', langues: ['fr'], interpretariat: false },
    coordonnees: { telephones: [], sansDomicileFixe: true },
    recherche: ['gagnon', 'sam'],
    cleDoublon: 'gagnon|sam|',
    referentId: null,
    equipeIds: [],
    beneficiaireUid: null,
    domaines: ['logement'],
    urgenceGlobale: null,
    urgences: {},
    consentement: { statut: 'absent', partageEquipe: false, partagePartenaires: false },
    ...auditCreation(uid),
    ...o,
  };
}

/** Nom complet du profil de test (`prenom nom` de utilisateurs/{uid}, cf. `amorcer`). */
export const nomProfil = (uid: string): string => `Test ${uid}`;

export function nouvelleNote(uid: string, o: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    auteurId: uid,
    auteurNom: nomProfil(uid),
    date: Timestamp.now(),
    modalite: 'appel',
    thematiques: ['social'],
    contenu: 'Appel de suivi',
    confidentialite: 'equipe',
    cercle: [],
    ...auditCreation(uid),
    ...o,
  };
}

export function nouveauDocument(uid: string, o: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    nom: 'Pièce',
    categorie: 'identite',
    sensibilite: 'administratif',
    statut: 'demande',
    origine: 'equipe',
    visiblePortail: false,
    ...auditCreation(uid),
    ...o,
  };
}

export function nouveauMessage(
  uid: string,
  role: 'personnel' | 'beneficiaire',
  o: Record<string, unknown> = {},
) {
  return {
    auteurId: uid,
    auteurRole: role,
    auteurNom: nomProfil(uid),
    contenu: 'Bonjour',
    creeLe: serverTimestamp(),
    luPar: [uid],
    ...o,
  };
}

export function nouvelAudit(uid: string, role: string, o: Record<string, unknown> = {}) {
  return {
    date: serverTimestamp(),
    acteurId: uid,
    acteurRole: role,
    action: 'lecture',
    cible: { type: 'dossier', id: 'D1', dossierId: 'D1' },
    source: 'client',
    ...o,
  };
}

// ---------------------------------------------------------------------------
// Cycle de vie commun d'un fichier de tests
// ---------------------------------------------------------------------------

/**
 * Crée l'environnement une fois par fichier et réamorce le jeu de données avant chaque test
 * (chaque test part donc d'un état connu, quelles que soient les écritures précédentes).
 */
export function environnementDeTest(nomFichier: string): { readonly env: RulesTestEnvironment } {
  const etat = { env: undefined as unknown as RulesTestEnvironment };
  beforeAll(async () => {
    etat.env = await creerEnvironnement();
  });
  beforeEach(async () => {
    await amorcer(etat.env);
  });
  afterAll(async () => {
    await etat.env?.cleanup();
    console.log(`[assertions] ${nomFichier} : ${nombreAssertions()}`);
  });
  return etat;
}
