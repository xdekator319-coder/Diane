/**
 * Exports publics du module « partenaires » (les autres modules n'importent que d'ici).
 * Les pages sont importées par les fichiers de route `src/app/…/page.tsx`.
 */
export { usePartenaires } from './donnees';
export { BoutonsContact, FichePartenaire } from './composants/FichePartenaire';
export { SelecteurPartenaire } from './composants/SelecteurPartenaire';
export type { SelecteurPartenaireProps } from './composants/SelecteurPartenaire';
export { filtrerPartenaires, FILTRES_PARTENAIRES_DEFAUT, lienCourriel, lienTelephone } from './logique';
export type { FiltresPartenaires, PartenaireAvecId } from './logique';
