/**
 * Initialisation du SDK Firebase côté navigateur (docs/ARCHITECTURE.md §6, §7).
 *
 * - Initialisation PARESSEUSE : rien n'est créé au chargement du module. L'export statique pré-rend
 *   les pages dans Node : toucher Firebase (ou `window`) à ce moment-là casserait le build. Appelez
 *   `obtenirAuth()` / `obtenirFirestore()` uniquement dans un effet, un gestionnaire d'événement, ou
 *   le rendu d'un composant monté derrière un garde d'authentification (jamais rendu au pré-rendu).
 * - Firestore : cache persistant IndexedDB partagé entre onglets (`persistentMultipleTabManager`),
 *   `ignoreUndefinedProperties` (les champs facultatifs `undefined` des formulaires sont ignorés).
 * - Auth : persistance locale (IndexedDB puis localStorage), messages du serveur en français.
 * - Émulateurs si `NEXT_PUBLIC_UTILISER_EMULATEURS` vaut `1` ou `true` (auth 9099, firestore 8080).
 */
import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  browserLocalPersistence,
  connectAuthEmulator,
  getAuth,
  indexedDBLocalPersistence,
  initializeAuth,
  type Auth,
} from 'firebase/auth';
import {
  connectFirestoreEmulator,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from 'firebase/firestore';

// Les variables NEXT_PUBLIC_* doivent être lues par nom littéral pour être injectées au build.
const configuration = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY ?? '',
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN ?? '',
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ?? '',
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID ?? '',
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID ?? '',
};

const valeurEmulateurs = (process.env.NEXT_PUBLIC_UTILISER_EMULATEURS ?? '').trim().toLowerCase();

/** Vrai si l'application doit se connecter aux émulateurs locaux. */
export const UTILISER_EMULATEURS = valeurEmulateurs === '1' || valeurEmulateurs === 'true';

/** Vrai si la configuration publique Firebase est complète (sinon : message explicite à l'écran). */
export const FIREBASE_CONFIGURE =
  configuration.apiKey !== '' && configuration.projectId !== '' && configuration.authDomain !== '';

let app: FirebaseApp | undefined;
let auth: Auth | undefined;
let firestore: Firestore | undefined;

function exigerNavigateur(): void {
  if (typeof window === 'undefined') {
    throw new Error(
      'Firebase n’est utilisable que dans le navigateur (export statique) : appelez-le dans un effet, ' +
        'un gestionnaire d’événement ou un composant protégé par un garde.',
    );
  }
  if (!FIREBASE_CONFIGURE) {
    throw new Error(
      'Configuration Firebase absente : renseignez les variables NEXT_PUBLIC_FIREBASE_* (voir apps/web/.env.example).',
    );
  }
}

/** Application Firebase (créée au premier appel). */
export function obtenirApp(): FirebaseApp {
  exigerNavigateur();
  if (!app) app = getApps().length > 0 ? getApp() : initializeApp(configuration);
  return app;
}

/** Instance Auth (persistance locale, langue `fr`). */
export function obtenirAuth(): Auth {
  if (auth) return auth;
  let a: Auth;
  try {
    a = initializeAuth(obtenirApp(), {
      persistence: [indexedDBLocalPersistence, browserLocalPersistence],
    });
    if (UTILISER_EMULATEURS) {
      connectAuthEmulator(a, 'http://127.0.0.1:9099', { disableWarnings: true });
    }
  } catch {
    // Déjà initialisée (rechargement à chaud en développement) : on réutilise l'instance existante.
    a = getAuth(obtenirApp());
  }
  a.languageCode = 'fr';
  auth = a;
  return a;
}

/** Instance Firestore (cache persistant multi-onglets). */
export function obtenirFirestore(): Firestore {
  if (firestore) return firestore;
  let db: Firestore;
  try {
    db = initializeFirestore(obtenirApp(), {
      localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
      ignoreUndefinedProperties: true,
    });
    if (UTILISER_EMULATEURS) connectFirestoreEmulator(db, '127.0.0.1', 8080);
  } catch {
    // Déjà initialisée (rechargement à chaud en développement).
    db = getFirestore(obtenirApp());
  }
  firestore = db;
  return db;
}

/**
 * Oublie l'instance Firestore (après `terminate()` lors de la déconnexion).
 * Toute nouvelle utilisation recrée une instance — la déconnexion recharge de toute façon la page.
 */
export function oublierFirestore(): void {
  firestore = undefined;
}
