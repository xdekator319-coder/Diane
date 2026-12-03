/**
 * Exports publics du module « orientations » (les autres modules n'importent que d'ici).
 * Les pages sont importées par les fichiers de route `src/app/…/page.tsx`.
 */
export { OngletOrientations } from './OngletOrientations';
export type { OngletOrientationsProps } from './OngletOrientations';
export { EditeurFicheLiaison, useFicheLiaison } from './composants/EditeurFicheLiaison';
export type { ContexteFicheLiaison, EditeurFicheLiaisonProps } from './composants/EditeurFicheLiaison';
export { BadgeStatutOrientation } from './composants/BadgeStatutOrientation';
export { etatConsentementPartage, genererTexteFicheLiaison, statutsSuivants } from './logique';
export type { EtatConsentementPartage, OrientationAvecId } from './logique';
