/**
 * Authentification, session et gardes (docs/ARCHITECTURE.md §3, §6).
 */
export { AuthProvider, useActeur, useAuth } from './AuthProvider';
export type { ClaimsDiane, ConfigEffective, EtatAuth } from './AuthProvider';
export { Garde } from './Garde';
export type { GardeProps } from './Garde';
export { GardeRoute } from './GardeRoute';
export { EcranSession } from './EcranSession';
export { VerrouillageInactivite } from './VerrouillageInactivite';
export { messageErreurAuth, codeErreur } from './erreurs';
export { nomCompletProfil } from './nom';
export {
  CHEMINS,
  cheminProfil,
  cheminRetourSur,
  decisionGarde,
  decisionRacine,
  destinationApresConnexion,
  destinationParDefaut,
  doitVerrouiller,
  groupeDeChemin,
  lienConnexion,
  modeActivation2fa,
  MOTIFS_CONNEXION,
  normaliserChemin,
} from './redirections';
export type {
  DecisionGarde,
  GroupeRoute,
  ModeActivation2fa,
  MotifConnexion,
  StatutAuth,
} from './redirections';
export {
  abandonnerSecondFacteur,
  aUnFacteurTotp,
  facteursTotp,
  retirerFacteurs,
  connecter,
  deconnecter,
  demanderReinitialisation,
  envoyerVerificationCourriel,
  finaliserInscriptionTotp,
  preparerInscriptionTotp,
  resolveurEnAttente,
  useSecondFacteurEnAttente,
  verifierSecondFacteur,
} from './session';
export type { ResultatConnexion } from './session';
