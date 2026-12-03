/**
 * Exports publics du module « agenda » (les autres modules n'importent que d'ici).
 * Les pages sont importées par les fichiers de route `src/app/…/page.tsx`.
 */
export { OngletRendezVous } from './OngletRendezVous';
export {
  annulerRendezVousDansLot,
  chargerAnnulationsDossier,
  useRendezVousDossier,
  useFuseau,
} from './donnees';
export type { AnnulationRendezVous, RendezVousAvecId } from './donnees';
