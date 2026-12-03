/**
 * Construction des clients Google (Firestore, Identity Toolkit) à partir de l'environnement du Worker.
 * Les émulateurs ne sont pris en compte que si `ENVIRONMENT === 'dev'` (jamais en production).
 */
import type { Env } from '../env';
import { Firestore } from './firestore';
import { analyserCompteService, jetonAccesGoogle, type CompteService } from './google';
import { Identite } from './identite';

/** Vrai uniquement en développement local. */
export function estDev(env: Pick<Env, 'ENVIRONMENT'>): boolean {
  return env.ENVIRONMENT === 'dev';
}

/** Hôte de l'émulateur Firestore (dev uniquement), sinon `null`. */
export function hoteEmulateurFirestore(env: Env): string | null {
  return estDev(env) && env.FIRESTORE_EMULATOR_HOST ? env.FIRESTORE_EMULATOR_HOST : null;
}

/** Hôte de l'émulateur Auth (dev uniquement), sinon `null`. */
export function hoteEmulateurAuth(env: Env): string | null {
  return estDev(env) && env.FIREBASE_AUTH_EMULATOR_HOST ? env.FIREBASE_AUTH_EMULATOR_HOST : null;
}

let compteCache: { json: string; compte: CompteService } | null = null;

export function compteService(env: Env): CompteService {
  const json = env.FIREBASE_SERVICE_ACCOUNT ?? '';
  if (compteCache?.json === json) return compteCache.compte;
  const compte = analyserCompteService(json);
  compteCache = { json, compte };
  return compte;
}

function fournisseurJetonServeur(env: Env, emulateur: boolean): () => Promise<string> | string {
  if (emulateur) return () => 'owner';
  return () => jetonAccesGoogle(compteService(env));
}

/** Client Firestore authentifié par le compte de service (contourne les règles : à n'utiliser qu'après contrôle). */
export function firestoreServeur(env: Env): Firestore {
  const hote = hoteEmulateurFirestore(env);
  return new Firestore({
    projectId: env.FIREBASE_PROJECT_ID,
    jeton: fournisseurJetonServeur(env, !!hote),
    ...(hote ? { urlBase: `http://${hote}/v1` } : {}),
  });
}

/** Client Identity Toolkit (administration des comptes). */
export function identiteServeur(env: Env): Identite {
  const hote = hoteEmulateurAuth(env);
  return new Identite({
    projectId: env.FIREBASE_PROJECT_ID,
    jeton: fournisseurJetonServeur(env, !!hote),
    ...(hote ? { urlBase: `http://${hote}/identitytoolkit.googleapis.com` } : {}),
  });
}

/** URL de l'application (liens), sans barre oblique finale. */
export function urlApplication(env: Env): string | undefined {
  return env.APP_URL?.replace(/\/+$/, '') || undefined;
}
