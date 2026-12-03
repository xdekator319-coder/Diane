/**
 * Exports publics du module « documents » (les autres modules n'importent que d'ici).
 * Les pages sont importées par les fichiers de route `src/app/…/page.tsx`.
 */
export { OngletDocuments } from './OngletDocuments';
/** Sélecteur réutilisable : fichiers, glisser-déposer, numérisation, compression et validation (sans Firestore). */
export { SelecteurFichier } from './SelecteurFichier';
export type { FichierPrepare, SelecteurFichierProps } from './SelecteurFichier';
