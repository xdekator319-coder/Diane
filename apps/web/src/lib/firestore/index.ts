/**
 * Couche d'accès aux données Firestore (docs/ARCHITECTURE.md §4, §6).
 * Voir apps/web/GUIDE-MODULES.md pour les conventions d'usage.
 */
export { refs, SOUS_COLLECTIONS_DOSSIER } from './refs';
export type { RefCollection, RefDocument, SousCollectionDossier, TypesConfig } from './refs';
export { useCollection, useDocument } from './hooks';
export type { EtatCollection, EtatDocument } from './hooks';
export {
  champsCreation,
  champsModification,
  creerDocument,
  modifierDocument,
  nouveauLot,
  validerLot,
} from './ecriture';
export type { OptionsEcriture, ResultatEcriture } from './ecriture';
export { traduireErreurFirestore } from './erreurs';
export type { ErreurDonnees } from './erreurs';
