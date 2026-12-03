/**
 * Exports publics du module « plan » (les autres modules n'importent que d'ici).
 * Les pages sont importées par les fichiers de route `src/app/…/page.tsx`.
 *
 * Points d'extension (assistante Ari) :
 * - `OngletPlan` accepte `actionsSupplementaires` (emplacement dans l'en-tête de l'onglet) ;
 * - `proposerObjectifAuPlan(dossierId, suggestion)` ouvre, dans l'onglet Plan, le formulaire d'objectif
 *   pré-rempli (étapes proposées à cocher) : l'humain valide, rien n'est écrit automatiquement ;
 * - `objectifDepuisSuggestion` / `etapeDepuisSuggestion` convertissent une suggestion (texte non fiable)
 *   en valeurs de formulaire nettoyées et validées.
 */
export { OngletPlan } from './OngletPlan';
export { proposerObjectifAuPlan } from './suggestions';
export { etapeDepuisSuggestion, objectifDepuisSuggestion } from './logique';
export type { SuggestionEtape, SuggestionObjectif, ValeursEtape, ValeursObjectif } from './logique';
