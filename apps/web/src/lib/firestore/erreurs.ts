/**
 * Traduction des erreurs Firestore en messages français (aucun détail technique à l'écran).
 */

/** Erreur de lecture/écriture normalisée pour l'interface. */
export interface ErreurDonnees {
  /** `acces_refuse` (règles), `introuvable`, `indisponible` (réseau), `index_manquant`, `inconnue`. */
  code: 'acces_refuse' | 'introuvable' | 'indisponible' | 'index_manquant' | 'quota' | 'inconnue';
  message: string;
  /** Code Firestore d'origine (journalisation, débogage). */
  codeOrigine?: string;
}

const MESSAGES: Record<ErreurDonnees['code'], string> = {
  acces_refuse: 'Vous n’avez pas accès à ces données.',
  introuvable: 'Élément introuvable.',
  indisponible: 'Le service est momentanément injoignable. Les données affichées peuvent être incomplètes.',
  index_manquant: 'Cette liste ne peut pas encore être affichée (index de base de données manquant).',
  quota: 'Le quota d’utilisation est atteint. Réessayez plus tard.',
  inconnue: 'Une erreur inattendue est survenue lors du chargement des données.',
};

/** Convertit une erreur quelconque (FirestoreError en général) en `ErreurDonnees`. */
export function traduireErreurFirestore(erreur: unknown): ErreurDonnees {
  const code =
    typeof erreur === 'object' && erreur !== null && 'code' in erreur
      ? String((erreur as { code: unknown }).code)
      : '';
  let cle: ErreurDonnees['code'];
  switch (code) {
    case 'permission-denied':
    case 'unauthenticated':
      cle = 'acces_refuse';
      break;
    case 'not-found':
      cle = 'introuvable';
      break;
    case 'unavailable':
    case 'deadline-exceeded':
      cle = 'indisponible';
      break;
    case 'failed-precondition':
      cle = 'index_manquant';
      break;
    case 'resource-exhausted':
      cle = 'quota';
      break;
    default:
      cle = 'inconnue';
  }
  if (cle === 'index_manquant' || cle === 'inconnue') {
    // Utile en développement : le message Firestore contient le lien de création de l'index.
    console.error('[Firestore]', erreur);
  }
  return { code: cle, message: MESSAGES[cle], codeOrigine: code || undefined };
}
