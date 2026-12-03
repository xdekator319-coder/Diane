/**
 * Exports publics du module « statistiques » (les autres modules n'importent que d'ici).
 * Les pages sont importées par les fichiers de route `src/app/…/page.tsx`.
 */
export { enregistrerBlob, textePdf } from './exports';
export { celluleCsv, ligneCsv, neutraliserFormule, perimetresDisponibles } from './logique';
export type { OptionPerimetre, ValeurCellule } from './logique';
