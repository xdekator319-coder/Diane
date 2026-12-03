'use client';

/**
 * Fournisseur d'authentification : session Firebase, profil `utilisateurs/{uid}` et configuration
 * (`config/portail`, `securite`, `organisme`, `ari`) suivis en temps réel, état de session explicite
 * et `peut()` contextualisé. Voir `useAuth()`.
 */
import {
  DEFAUT_CONFIG_ARI,
  DEFAUT_CONFIG_ORGANISME,
  DEFAUT_CONFIG_PORTAIL,
  DEFAUT_CONFIG_SECURITE,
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
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { definirActeurJournal } from '@/lib/audit';
import type { StatutAuth } from '@/lib/auth/redirections';
import {
  aUnFacteurTotp,
  consommerConnexionRecente,
  ecouterDeconnexionAutresOnglets,
  signalerConnexion,
  useSecondFacteurEnAttente,
} from '@/lib/auth/session';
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
  | { uid: string; statut: 'absent' };

type EtatConfigSession = {
  uid: string;
  securite: ConfigSecurite | null;
  ari: ConfigAri | null;
  securiteLue: boolean;
};

/** Intervalle entre deux rafraîchissements forcés du jeton quand les claims divergent. */
const DELAI_SYNCHRO_DROITS_MS = 10_000;
const MAX_SYNCHRO_DROITS = 6;

export function AuthProvider({ children }: { children: ReactNode }) {
  const [initialise, setInitialise] = useState(false);
  const [session, setSession] = useState<{ utilisateur: User; jeton: IdTokenResult; version: number } | null>(
    null,
  );
  const [etatProfil, setEtatProfil] = useState<EtatProfil | null>(null);
  const [configPublique, setConfigPublique] = useState<{
    portail: ConfigPortail | null;
    organisme: ConfigOrganisme | null;
  }>({ portail: null, organisme: null });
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

  // --- Configuration publique (lisible sans session) ---
  useEffect(() => {
    if (!FIREBASE_CONFIGURE) return;
    const d1 = onSnapshot(
      refs.config('portail'),
      (s) => setConfigPublique((c) => ({ ...c, portail: s.exists() ? s.data() : null })),
      () => undefined,
    );
    const d2 = onSnapshot(
      refs.config('organisme'),
      (s) => setConfigPublique((c) => ({ ...c, organisme: s.exists() ? s.data() : null })),
      () => undefined,
    );
    return () => {
      d1();
      d2();
    };
  }, []);

  // --- Profil et configuration réservée aux utilisateurs connectés ---
  useEffect(() => {
    if (!uid) return;
    const dProfil = onSnapshot(
      refs.utilisateur(uid),
      (s) => setEtatProfil(s.exists() ? { uid, statut: 'ok', profil: s.data() } : { uid, statut: 'absent' }),
      () => setEtatProfil({ uid, statut: 'absent' }),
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
      dAri();
    };
  }, [uid]);

  // --- Dérivation de l'état ---
  const config = useMemo<ConfigEffective>(() => {
    const cs = configSession && configSession.uid === uid ? configSession : null;
    return {
      portail: configPublique.portail ?? CONFIG_DEFAUT.portail,
      organisme: configPublique.organisme ?? CONFIG_DEFAUT.organisme,
      securite: cs?.securite ?? CONFIG_DEFAUT.securite,
      ari: cs?.ari ?? CONFIG_DEFAUT.ari,
    };
  }, [configPublique, configSession, uid]);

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
    if (profilCourant.statut === 'absent' || !profil) return 'profil_absent';
    if (!profil.actif) return 'compte_inactif';
    if (claims?.role !== profil.role) return 'synchronisation_droits';
    return 'pret';
  })();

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
      nom: `${profil.prenom} ${profil.nom}`.trim(),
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
      mfaRequise,
      erreurConfiguration: FIREBASE_CONFIGURE
        ? null
        : 'La configuration Firebase est absente (variables NEXT_PUBLIC_FIREBASE_*). La connexion est impossible.',
      peut,
      rafraichir,
    }),
    [statut, session, profil, claims, acteur, config, mfaRequise, peut, rafraichir],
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
