/**
 * Exports publics du module « admin » (les autres modules n'importent que d'ici).
 * Les pages sont importées par les fichiers de route `src/app/…/page.tsx`.
 */
export { ApercuDroits } from './composants/ApercuDroits';
export { apercuDroits, validerMatrice } from './logique/permissions';
export type { ElementApercu, SectionApercu, ValidationMatrice } from './logique/permissions';
export { echapperCellule, ligneCsv, neutraliserFormule, telechargerCsv } from './logique/csv';
export type { OptionsCsv } from './logique/csv';
