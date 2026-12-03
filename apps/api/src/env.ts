/**
 * Liaisons, variables et secrets du Worker (docs/ARCHITECTURE.md §5).
 */
import type { ConfigSecuriteSaisie } from '@diane/shared';

import type { ActeurApi } from './lib/acteur';
import type { JetonFirebaseVerifie } from './lib/jetons';

/** Liaison « Rate Limiting » de Workers (facultative, voir lib/limites.ts). */
export interface LiaisonLimiteDebit {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

export interface Env {
  // --- Liaisons ---------------------------------------------------------------
  /** Pièces justificatives (bucket R2 `diane-documents`). */
  DOCUMENTS: R2Bucket;
  /** Export statique de la PWA (apps/web/out). */
  ASSETS: Fetcher;
  /** Workers AI (fournisseur Ari par défaut). */
  AI: Ai;
  /** Limitation de débit en rafale (facultative : absente → compteurs Firestore seulement). */
  LIMITE_RAFALE?: LiaisonLimiteDebit;

  // --- Variables ----------------------------------------------------------------
  FIREBASE_PROJECT_ID: string;
  ENVIRONMENT: 'production' | 'dev';
  /** URL publique de l'application (liens dans les courriels, `continueUrl`). */
  APP_URL?: string;
  /** Expéditeur des courriels (ex. « Diane <notifications@exemple.org> »). */
  COURRIEL_EXPEDITEUR?: string;
  /** Émulateurs Firebase — pris en compte UNIQUEMENT si `ENVIRONMENT === 'dev'`. */
  FIRESTORE_EMULATOR_HOST?: string;
  FIREBASE_AUTH_EMULATOR_HOST?: string;

  // --- Secrets (wrangler secret put …) ---------------------------------------------
  /** JSON du compte de service Firebase (Firestore REST, Identity Toolkit). */
  FIREBASE_SERVICE_ACCOUNT?: string;
  /** Active l'envoi de courriels via Resend s'il est défini. */
  RESEND_API_KEY?: string;
  GEMINI_API_KEY?: string;
  ANTHROPIC_API_KEY?: string;
}

/** Variables de contexte Hono (posées par les intergiciels). */
export interface Variables {
  /** Identifiant de corrélation de la requête (journaux). */
  requeteId: string;
  /** Utilisateur authentifié (intergiciel `authentifier`). */
  acteur: ActeurApi;
  /** Jeton d'identité Firebase brut de l'appelant (lectures soumises aux règles). */
  jetonIdentite: string;
  /** Revendications vérifiées du jeton. */
  jeton: JetonFirebaseVerifie;
  /** `config/securite` en vigueur (lu avec le profil). */
  configSecurite: ConfigSecuriteSaisie;
}

export type AppEnv = { Bindings: Env; Variables: Variables };
