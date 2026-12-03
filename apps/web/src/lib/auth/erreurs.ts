/**
 * Messages français des erreurs Firebase Authentication.
 * Principe : ne jamais révéler si un compte existe (même message pour courriel inconnu / mot de passe erroné).
 */

const MESSAGES: Record<string, string> = {
  'auth/invalid-credential': 'Courriel ou mot de passe incorrect.',
  'auth/invalid-login-credentials': 'Courriel ou mot de passe incorrect.',
  'auth/wrong-password': 'Courriel ou mot de passe incorrect.',
  'auth/user-not-found': 'Courriel ou mot de passe incorrect.',
  'auth/invalid-email': 'Adresse courriel invalide.',
  'auth/missing-password': 'Saisissez votre mot de passe.',
  'auth/user-disabled': 'Ce compte est désactivé. Communiquez avec l’administration de votre organisme.',
  'auth/too-many-requests':
    'Trop de tentatives. Pour votre sécurité, l’accès est temporairement bloqué : réessayez dans quelques minutes.',
  'auth/network-request-failed': 'Connexion impossible : vérifiez votre accès à Internet et réessayez.',
  'auth/invalid-verification-code':
    'Code invalide. Vérifiez le code affiché dans votre application d’authentification.',
  'auth/missing-code': 'Saisissez le code à 6 chiffres.',
  'auth/code-expired': 'Ce code a expiré. Saisissez le nouveau code affiché dans votre application.',
  'auth/invalid-multi-factor-session': 'La session de validation a expiré. Veuillez vous reconnecter.',
  'auth/missing-multi-factor-session': 'La session de validation a expiré. Veuillez vous reconnecter.',
  'auth/multi-factor-info-not-found':
    'Aucun facteur d’authentification correspondant. Veuillez vous reconnecter.',
  'auth/totp-challenge-timeout': 'Le délai d’inscription est dépassé. Recommencez l’activation.',
  'auth/requires-recent-login':
    'Pour des raisons de sécurité, cette action exige une connexion récente. Reconnectez-vous puis recommencez.',
  'auth/unverified-email':
    'Votre adresse courriel doit être vérifiée avant d’activer la validation en deux étapes.',
  'auth/second-factor-already-in-use': 'Ce facteur d’authentification est déjà inscrit sur votre compte.',
  'auth/maximum-second-factor-count-exceeded':
    'Le nombre maximal de facteurs d’authentification est atteint.',
  'auth/unsupported-first-factor': 'Ce mode de connexion ne permet pas la validation en deux étapes.',
  'auth/operation-not-allowed': 'Ce mode de connexion n’est pas activé pour cette application.',
  'auth/admin-restricted-operation': 'Cette opération est réservée à l’administration.',
  'auth/user-token-expired': 'Votre session a expiré. Veuillez vous reconnecter.',
  'auth/invalid-user-token': 'Votre session a expiré. Veuillez vous reconnecter.',
  'auth/user-mismatch': 'Les identifiants ne correspondent pas au compte connecté.',
  'auth/internal-error': 'Une erreur inattendue est survenue. Réessayez.',
  'auth/invalid-api-key': 'L’application est mal configurée (clé d’API Firebase invalide).',
  'auth/quota-exceeded': 'Le service est momentanément saturé. Réessayez plus tard.',
  'auth/web-storage-unsupported':
    'Votre navigateur bloque le stockage local (navigation privée ?) : la connexion est impossible.',
};

const MESSAGE_PAR_DEFAUT = 'La connexion a échoué. Réessayez.';

/** Code d'une erreur Firebase (`auth/...`), ou chaîne vide. */
export function codeErreur(erreur: unknown): string {
  return typeof erreur === 'object' && erreur !== null && 'code' in erreur
    ? String((erreur as { code: unknown }).code)
    : '';
}

/** Message français d'une erreur d'authentification (jamais le message technique d'origine). */
export function messageErreurAuth(erreur: unknown): string {
  return MESSAGES[codeErreur(erreur)] ?? MESSAGE_PAR_DEFAUT;
}

/** Codes qui, à la connexion, distingueraient un compte inexistant, désactivé ou un mauvais mot de passe. */
const CODES_IDENTIFIANTS = new Set([
  'auth/invalid-credential',
  'auth/invalid-login-credentials',
  'auth/wrong-password',
  'auth/user-not-found',
  'auth/user-disabled',
]);

export const MESSAGE_CONNEXION_REFUSEE =
  'Courriel ou mot de passe incorrect, ou compte inactif. Si le problème persiste, communiquez avec votre organisme.';

/**
 * Message de l'écran de connexion (S-26) : un seul message pour « compte inconnu », « mot de passe erroné »
 * et « compte désactivé » — l'écran ne permet pas de savoir si une adresse a un compte.
 */
export function messageErreurConnexion(erreur: unknown): string {
  return CODES_IDENTIFIANTS.has(codeErreur(erreur)) ? MESSAGE_CONNEXION_REFUSEE : messageErreurAuth(erreur);
}
