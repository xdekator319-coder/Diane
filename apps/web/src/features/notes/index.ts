/**
 * Exports publics du module « notes » (les autres modules n'importent que d'ici).
 * Les pages sont importées par les fichiers de route `src/app/…/page.tsx`.
 *
 * Points d'extension (assistante Ari) :
 * - `FormulaireNote` accepte `contenuInitial` et `actionsSupplementaires` ;
 * - un composant placé dans `actionsSupplementaires` lit/remplace le contenu via `useFormulaireNote()` ;
 * - `OngletNotes` transmet sa prop facultative `actionsFormulaire` à chaque formulaire qu'il ouvre.
 */
export { OngletNotes } from './OngletNotes';
export { FormulaireNote, useFormulaireNote } from './FormulaireNote';
export type { ContexteFormulaireNote, FormulaireNoteProps } from './FormulaireNote';
