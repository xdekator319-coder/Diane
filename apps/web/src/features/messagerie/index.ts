/**
 * Exports publics du module « messagerie » (les autres modules n'importent que d'ici).
 * Les pages sont importées par les fichiers de route `src/app/…/page.tsx`.
 */
export { OngletMessages } from './OngletMessages';
export { FilMessages, useSaisieMessage } from './FilMessages';
export type { ContexteSaisieMessage, FilMessagesProps } from './FilMessages';
export { useMessages, useMessagesNonLus } from './hooks';
export { injecterBrouillonMessage } from './logique/brouillons';
export { envoyerMessage } from './logique/envoi';
export type { EnvoiMessage } from './logique/envoi';
