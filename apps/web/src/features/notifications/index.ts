/**
 * Exports publics du module « notifications » (les autres modules n'importent que d'ici).
 * Les pages sont importées par les fichiers de route `src/app/…/page.tsx`.
 */
export { notifier } from './notifier';
export type { NouvelleNotification, OptionsNotifier, TypeNotificationClient } from './notifier';
export { estLienInterne } from './logique';
