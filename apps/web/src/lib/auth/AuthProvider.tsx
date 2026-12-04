'use client';

/**
 * Fournisseur d'authentification : session Firebase, profil `utilisateurs/{uid}` et configuration
 * (`config/portail`, `securite`, `organisme`, `ari`) suivis en temps réel, état de session explicite
 * et `peut()` contextualisé. Voir `useAuth()`.
 *
 * N-07 : aucune lecture Firestore de `config/*` avant que la session soit connue ET connectée (les règles
 * refusent la lecture anonyme). Sans session, `config.portail` et `config.organisme` viennent de
 * `GET /api/public/config` ; en cas d'échec (hors ligne), les valeurs par défaut restent en place sans
 * bloquer l'écran, et la lecture est relancée au retour du réseau.
 */
import {
  DEFAUT_CONFIG_ARI,
  DEFAUT_CONFIG_ORGANISME,
  DEFAUT_CONFIG_PORTAIL,
  DEFAUT_CONFIG_SECURITE,
  estCompteAutoInscrit,
  estPersonnel,
  peut as peutPartage,
  ROLES,
  type Acteur,
  type AvecId,
  type Capacite,
  type ConfigAri,
  type ConfigOrganisme,
  type ConfigPortail,
  type ConfigSecurite,
  type ContextePermission,
  type Role,
  type Utilisateur,
} from '@diane/shared';
import { onIdTokenChanged, type IdTokenResult, type User } from 'firebase/auth';
import { onSnapshot } from 'firebase/firestore';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import { definirActeurJournal } from '@/lib/audit';
import { nomCompletProfil } from '@/lib/auth/nom';
import { sessionBeneficiaireRefusee, statutProfilRefuse, type StatutAuth } from '@/lib/auth/redirections';
import {
  aUnFacteurTotp,
  consommerConnexionRecente,
  ecouterDeconnexionAutresOnglets,
  signalerConnexion,
  useSecondFacteurEnAttente,
} from '@/lib/auth/session';
import { fermerSessionAdresseDiscordante } from '@/lib/auth/signalement';
import { configDepuisPublique, lireConfigPublique, type EtatConfigPublique } from '@/lib/config-publique';
import { FIREBASE_CONFIGURE, obtenirAuth } from '@/lib/firebase';
import { refs } from '@/lib/firestore/refs';

/** Claims personnalisés lus dans le jeton d'identité. */
export interface ClaimsDiane {
  role: Role | null;
  /** `firebase.sign_in_second_factor` : `'totp'` si la session a été validée par le second facteur. */
  secondFacteur: string | null;
  /** Claims bruts. */
  bruts: IdTokenResult['claims'];
}

/** Configuration effective (valeurs par défaut du contrat tant que le document n'est pas lu). */
export interface ConfigEffective {
  portail: ConfigPortail;
  securite: ConfigSecurite;
  organisme: ConfigOrganisme;
  ari: ConfigAri;
}

export interface EtatAuth {
  statut: StatutAuth;
  utilisateurFirebase: User | null;
  /** Document `utilisateurs/{uid}` (temps réel). */
  profil: AvecId<Utilisateur> | null;
  claims: ClaimsDiane | null;
  /** Acteur pour le moteur de permissions (null tant que la session n'est pas prête). */
  acteur: Acteur | null;
  /** Configuration en vigueur (temps réel, valeurs par défaut sinon). */
  config: ConfigEffective;
  /**
   * `config.portail` / `config.organisme` : en cours de lecture, lus (API publique sans session, Firestore une
   * fois connecté), ou indisponibles (hors ligne : valeurs par défaut).
   */
  etatConfigPublique: EtatConfigPublique;
  /** Le 2FA est exigé pour ce compte (personnel et `config/securite.mfaObligatoire`). */
  mfaRequise: boolean;
  /** Message si la configuration Firebase est absente (développement). */
  erreurConfiguration: string | null;
  /**
   * `peut(capacite, contexte?)` : délègue au moteur partagé avec l'acteur et la configuration courants.
   * Faux si la session n'est pas prête. L'UI n'est pas une frontière de sécurité : les règles revérifient.
   */
  peut: (capacite: Capacite, contexte?: ContextePermission) => boolean;
  /** Force le rafraîchissement du jeton (claims) et la réévaluation de l'état. */
  rafraichir: () => Promise<void>;
}

const CONFIG_DEFAUT: ConfigEffective = {
  portail: DEFAUT_CONFIG_PORTAIL,
  securite: DEFAUT_CONFIG_SECURITE,
  organisme: DEFAUT_CONFIG_ORGANISME,
  ari: DEFAUT_CONFIG_ARI,
};

const ContexteAuth = createContext<EtatAuth | null>(null);

function estRole(v: unknown): v is Role {
  return typeof v === 'string' && (ROLES as readonly string[]).includes(v);
}

type EtatProfil =
  | { uid: string; statut: 'chargement' }
  | { uid: string; statut: 'ok'; profil: AvecId<Utilisateur> }
  | { uid: string; statut: 'absent' }
  /** Lecture refusée par les règles (`permission-denied`) : voir `statutProfilRefuse` (T-02). */
  | { uid: string; statut: 'refuse' };

type EtatConfigSession = {
  uid: string;
  securite: ConfigSecurite | null;
  ari: ConfigAri | null;
  securiteLue: boolean;
};

/** `config/portail` et `config/organisme` lus dans Firestore par un utilisateur connecté. */
type EtatConfigConnectee = {
  uid: string;
  portail: ConfigPortail | null;
  organisme: ConfigOrganisme | null;
  etat: 'chargement' | 'ok' | 'erreur';
};

type EtatConfigApi =
  { etat: 'ok'; portail: ConfigPortail; organisme: ConfigOrganisme } | { etat: 'erreur' } | null;

/** Intervalle entre deux rafraîchissements forcés du jeton quand les claims divergent. */
const DELAI_SYNCHRO_DROITS_MS = 10_000;
const MAX_SYNCHRO_DROITS = 6;

export function AuthProvider({ children }: { children: ReactNode }) {
  const [initialise, setInitialise] = useState(false);
  const [session, setSession] = useState<{ utilisateur: User; jeton: IdTokenResult; version: number } | null>(
    null,
  );
  const [etatProfil, setEtatProfil] = useState<EtatProfil | null>(null);
  const [configApi, setConfigApi] = useState<EtatConfigApi>(null);
  const [relanceConfigApi, setRelanceConfigApi] = useState(0);
  const [configConnectee, setConfigConnectee] = useState<EtatConfigConnectee | null>(null);
  const [configSession, setConfigSession] = useState<EtatConfigSession | null>(null);
  const [synchro, setSynchro] = useState<{ cle: string; tentatives: number }>({ cle: '', tentatives: 0 });
  const secondFacteurEnAttente = useSecondFacteurEnAttente();

  // --- Session Firebase (jeton : claims à jour à chaque rafraîchissement) ---
  useEffect(() => {
    if (!FIREBASE_CONFIGURE) return;
    let version = 0;
    const desabonner = onIdTokenChanged(obtenirAuth(), (utilisateur) => {
      if (!utilisateur) {
        setSession(null);
        setInitialise(true);
        return;
      }
      utilisateur
        .getIdTokenResult()
        .then((jeton) => {
          version += 1;
          setSession({ utilisateur, jeton, version });
        })
        .catch(() => setSession(null))
        .finally(() => setInitialise(true));
    });
    const arreterCanal = ecouterDeconnexionAutresOnglets();
    return () => {
      desabonner();
      arreterCanal();
    };
  }, []);

  const uid = session?.utilisateur.uid ?? null;

  // --- Configuration publique sans session : API (N-07), jamais Firestore ---
  useEffect(() => {
    if (!FIREBASE_CONFIGURE || !initialise || uid) return;
    const controleur = new AbortController();
    lireConfigPublique(controleur.signal).then(
      (r) => setConfigApi({ etat: 'ok', ...configDepuisPublique(r) }),
      () => {
        if (controleur.signal.aborted) return;
        // Hors ligne ou panne : on garde une lecture antérieure réussie, sinon les valeurs par défaut.
        setConfigApi((c) => (c?.etat === 'ok' ? c : { etat: 'erreur' }));
      },
    );
    return () => controleur.abort();
  }, [initialise, uid, relanceConfigApi]);

  // Échec de la lecture publique : nouvelle tentative au retour du réseau.
  const configApiEnErreur = configApi?.etat === 'erreur';
  useEffect(() => {
    if (!configApiEnErreur || uid) return;
    const relancer = () => setRelanceConfigApi((n) => n + 1);
    window.addEventListener('online', relancer);
    return () => window.removeEventListener('online', relancer);
  }, [configApiEnErreur, uid]);

  // --- Profil et configuration réservée aux utilisateurs connectés ---
  useEffect(() => {
    if (!uid) return;
    const dProfil = onSnapshot(
      refs.utilisateur(uid),
      (s) => setEtatProfil(s.exists() ? { uid, statut: 'ok', profil: s.data() } : { uid, statut: 'absent' }),
      (e) =>
        setEtatProfil({
          uid,
          // Un refus pendant une déconnexion (session déjà fermée) ne vaut pas discordance.
          statut:
            e.code === 'permission-denied' && obtenirAuth().currentUser?.uid === uid ? 'refuse' : 'absent',
        }),
    );
    const dSecurite = onSnapshot(
      refs.config('securite'),
      (s) =>
        setConfigSession((c) => ({
          uid,
          ari: c?.uid === uid ? c.ari : null,
          securite: s.exists() ? s.data() : null,
          securiteLue: true,
        })),
      () =>
        setConfigSession((c) => ({
          uid,
          ari: c?.uid === uid ? c.ari : null,
          securite: null,
          securiteLue: true,
        })),
    );
    // `config/portail` et `config/organisme` : lus seulement une fois connecté (N-07).
    const majConnectee = (m: Partial<Omit<EtatConfigConnectee, 'uid'>>) =>
      setConfigConnectee((c) => ({
        uid,
        portail: c?.uid === uid ? c.portail : null,
        organisme: c?.uid === uid ? c.organisme : null,
        etat: c?.uid === uid ? c.etat : 'chargement',
        ...m,
      }));
    const dPortail = onSnapshot(
      refs.config('portail'),
      (s) => majConnectee({ portail: s.exists() ? s.data() : null, etat: 'ok' }),
      () => majConnectee({ etat: 'erreur' }),
    );
    const dOrganisme = onSnapshot(
      refs.config('organisme'),
      (s) => majConnectee({ organisme: s.exists() ? s.data() : null }),
      () => undefined,
    );
    const dAri = onSnapshot(
      refs.config('ari'),
      (s) =>
        setConfigSession((c) => ({
          uid,
          securite: c?.uid === uid ? c.securite : null,
          securiteLue: c?.uid === uid ? c.securiteLue : false,
          ari: s.exists() ? s.data() : null,
        })),
      () => undefined,
    );
    return () => {
      dProfil();
      dSecurite();
      dPortail();
      dOrganisme();
      dAri();
    };
  }, [uid]);

  // --- Dérivation de l'état ---
  const cc = uid && configConnectee?.uid === uid ? configConnectee : null;
  const config = useMemo<ConfigEffective>(() => {
    const cs = configSession && configSession.uid === uid ? configSession : null;
    const api = configApi?.etat === 'ok' ? configApi : null;
    return {
      portail: cc?.portail ?? api?.portail ?? CONFIG_DEFAUT.portail,
      organisme: cc?.organisme ?? api?.organisme ?? CONFIG_DEFAUT.organisme,
      securite: cs?.securite ?? CONFIG_DEFAUT.securite,
      ari: cs?.ari ?? CONFIG_DEFAUT.ari,
    };
  }, [cc, configApi, configSession, uid]);

  const etatConfigPublique: EtatConfigPublique = (() => {
    if (!FIREBASE_CONFIGURE) return 'erreur';
    if (!initialise) return 'chargement';
    if (uid) {
      if (!cc || cc.etat === 'chargement') return 'chargement';
      return cc.etat === 'ok' || configApi?.etat === 'ok' ? 'ok' : 'erreur';
    }
    return configApi === null ? 'chargement' : configApi.etat;
  })();

  const securiteLue = !!configSession && configSession.uid === uid && configSession.securiteLue;
  const profilCourant = etatProfil && etatProfil.uid === uid ? etatProfil : null;
  const profil = profilCourant?.statut === 'ok' ? profilCourant.profil : null;

  const claims = useMemo<ClaimsDiane | null>(() => {
    if (!session) return null;
    const bruts = session.jeton.claims;
    return {
      role: estRole(bruts.role) ? bruts.role : null,
      secondFacteur: bruts.firebase?.sign_in_second_factor ?? null,
      bruts,
    };
  }, [session]);

  const roleReference = profil?.role ?? claims?.role ?? null;
  const mfaRequise =
    roleReference !== null && estPersonnel(roleReference) && config.securite.mfaObligatoire !== false;

  const statut: StatutAuth = (() => {
    if (!FIREBASE_CONFIGURE) return 'deconnecte';
    if (!initialise) return 'chargement';
    if (!session) return secondFacteurEnAttente ? 'second_facteur_requis' : 'deconnecte';
    // Le second facteur se décide d'abord (le profil peut être illisible tant que la session n'est pas validée).
    if (roleReference && estPersonnel(roleReference)) {
      if (!securiteLue) return 'chargement';
      if (mfaRequise) {
        if (!aUnFacteurTotp(session.utilisateur)) return 'inscription_2fa_requise';
        if (claims?.secondFacteur !== 'totp') return 'second_facteur_requis';
      }
    }
    if (!profilCourant || profilCourant.statut === 'chargement') return 'chargement';
    // T-02 : les règles refusent la lecture de son profil à un bénéficiaire dont l'adresse du jeton diffère de
    // celle du profil. Seul cas connu de refus (la règle exige sinon d'être connecté et de lire son document) ;
    // un jeton du personnel garde `profil_absent`. Après la déconnexion, la page est rechargée : pas de boucle.
    if (profilCourant.statut === 'refuse') return statutProfilRefuse(claims?.role ?? null);
    if (profilCourant.statut === 'absent' || !profil) return 'profil_absent';
    if (!profil.actif) return 'compte_inactif';
    // R-02, T-02 : adresse du compte changée hors de Diane, ou non vérifiée sur un compte lié à un dossier →
    // plus aucun accès ; la session est fermée ci-dessous.
    if (
      sessionBeneficiaireRefusee({
        role: profil.role,
        courrielCompte: session.utilisateur.email,
        courrielProfil: profil.courriel,
        courrielVerifie: session.utilisateur.emailVerified || session.jeton.claims.email_verified === true,
        dossierId: profil.dossierId ?? null,
      })
    ) {
      return 'adresse_discordante';
    }
    if (claims?.role !== profil.role) return 'synchronisation_droits';
    return 'pret';
  })();

  // R-02 : déconnexion (une seule fois) avec un motif explicite sur l'écran de connexion. Après la
  // déconnexion, la session est vide : l'état ne peut plus redevenir `adresse_discordante` sans reconnexion.
  // T-02 : juste avant, `GET /api/moi` avec le jeton courant (au mieux, délai court) : l'API constate
  // l'anomalie, désactive le compte et prévient le référent sans attendre le contrôle quotidien.
  const deconnexionDiscordance = useRef(false);
  useEffect(() => {
    if (statut !== 'adresse_discordante' || deconnexionDiscordance.current) return;
    deconnexionDiscordance.current = true;
    void fermerSessionAdresseDiscordante();
  }, [statut]);

  // Claims divergents : rafraîchissement forcé du jeton, puis nouvelles tentatives espacées.
  // Le compteur est propre à chaque divergence (uid, rôle du profil, rôle du jeton).
  const cleSynchro = `${uid ?? ''}|${profil?.role ?? ''}|${claims?.role ?? ''}`;
  const tentativesSynchro = synchro.cle === cleSynchro ? synchro.tentatives : 0;
  useEffect(() => {
    if (statut !== 'synchronisation_droits' || !session) return;
    if (tentativesSynchro >= MAX_SYNCHRO_DROITS) return;
    const minuterie = setTimeout(
      () => {
        void session.utilisateur
          .getIdToken(true)
          .catch(() => undefined)
          .finally(() => setSynchro({ cle: cleSynchro, tentatives: tentativesSynchro + 1 }));
      },
      tentativesSynchro === 0 ? 0 : DELAI_SYNCHRO_DROITS_MS,
    );
    return () => clearTimeout(minuterie);
  }, [statut, session, tentativesSynchro, cleSynchro]);

  const acteur = useMemo<Acteur | null>(
    () =>
      statut === 'pret' && profil
        ? {
            uid: profil.id,
            role: profil.role,
            actif: profil.actif,
            permissions: profil.permissions ?? null,
            poles: profil.poles ?? null,
          }
        : null,
    [statut, profil],
  );

  // Acteur du journal d'audit et journalisation de la connexion (une fois par connexion réelle).
  useEffect(() => {
    if (!acteur || !profil) {
      definirActeurJournal(null);
      return;
    }
    definirActeurJournal({
      uid: acteur.uid,
      role: acteur.role,
      nom: nomCompletProfil(profil),
      dossierId: profil.dossierId ?? null,
      autoInscrit: estCompteAutoInscrit(profil),
    });
    if (consommerConnexionRecente()) signalerConnexion();
  }, [acteur, profil]);

  const peut = useCallback<EtatAuth['peut']>(
    (capacite, contexte) =>
      acteur
        ? peutPartage(acteur, capacite, {
            ...contexte,
            config: {
              securite: config.securite,
              portail: config.portail,
              ari: config.ari,
              ...contexte?.config,
            },
          })
        : false,
    [acteur, config],
  );

  const rafraichir = useCallback(async () => {
    const utilisateur = FIREBASE_CONFIGURE ? obtenirAuth().currentUser : null;
    if (!utilisateur) return;
    setSynchro({ cle: '', tentatives: 0 });
    await utilisateur.reload();
    const jeton = await utilisateur.getIdTokenResult(true);
    setSession((s) => ({ utilisateur, jeton, version: (s?.version ?? 0) + 1 }));
  }, []);

  const valeur = useMemo<EtatAuth>(
    () => ({
      statut,
      utilisateurFirebase: session?.utilisateur ?? null,
      profil,
      claims,
      acteur,
      config,
      etatConfigPublique,
      mfaRequise,
      erreurConfiguration: FIREBASE_CONFIGURE
        ? null
        : 'La configuration Firebase est absente (variables NEXT_PUBLIC_FIREBASE_*). La connexion est impossible.',
      peut,
      rafraichir,
    }),
    [statut, session, profil, claims, acteur, config, etatConfigPublique, mfaRequise, peut, rafraichir],
  );

  return <ContexteAuth.Provider value={valeur}>{children}</ContexteAuth.Provider>;
}

/**
 * État d'authentification courant.
 * ```tsx
 * const { statut, profil, acteur, config, peut } = useAuth();
 * if (peut('note.ecrire', { dossier })) …
 * ```
 */
export function useAuth(): EtatAuth {
  const valeur = useContext(ContexteAuth);
  if (!valeur) throw new Error('useAuth() doit être utilisé sous <AuthProvider>.');
  return valeur;
}

/** Variante pour les composants qui n'ont de sens qu'une fois la session prête (garde de route). */
export function useActeur(): Acteur {
  const { acteur } = useAuth();
  if (!acteur) throw new Error('useActeur() exige une session prête (à utiliser sous un garde de route).');
  return acteur;
}
