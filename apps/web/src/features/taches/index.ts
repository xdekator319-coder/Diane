/**
 * Exports publics du module « taches » (les autres modules n'importent que d'ici).
 * Les pages sont importées par les fichiers de route `src/app/…/page.tsx`.
 */
export { BadgeStatutTache, BadgeTypeTache } from './composants/BadgesTache';
export { useTachesRequete } from './donnees';
export { descripteurRequeteTaches, vuesDisponibles } from './logique';
export type { DescripteurRequeteTaches, EtatTaches, TacheAvecId, VueTaches } from './logique';
