/**
 * Liaisons, variables et secrets du Worker (docs/ARCHITECTURE.md §5).
 */
export interface Env {
  // --- Liaisons ---------------------------------------------------------------
  /** Pièces justificatives (bucket R2 `diane-documents`). */
  DOCUMENTS: R2Bucket;
  /** Export statique de la PWA (apps/web/out). */
  ASSETS: Fetcher;
  /** Workers AI (fournisseur Ari par défaut). */
  AI: Ai;

  // --- Variables ----------------------------------------------------------------
  FIREBASE_PROJECT_ID: string;
  ENVIRONMENT: 'production' | 'dev';
  /** URL publique de l'application (liens dans les courriels). */
  APP_URL?: string;

  // --- Secrets (wrangler secret put …) ---------------------------------------------
  /** JSON du compte de service Firebase (Firestore REST, Identity Toolkit). */
  FIREBASE_SERVICE_ACCOUNT?: string;
  /** Active l'envoi de courriels via Resend s'il est défini. */
  RESEND_API_KEY?: string;
  GEMINI_API_KEY?: string;
  ANTHROPIC_API_KEY?: string;
}

/** Variables de contexte Hono (posées par les intergiciels d'authentification). */
export interface Variables {
  /** Identifiant de corrélation de la requête (journaux). */
  requeteId: string;
}

export type AppEnv = { Bindings: Env; Variables: Variables };
