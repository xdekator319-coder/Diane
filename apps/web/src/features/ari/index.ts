/**
 * Exports publics du module « ari » (les autres modules n'importent que d'ici).
 *
 * - `BulleAri` : bulle de conversation (coquilles personnel et portail).
 * - `PanneauAriDossier` : onglet Ari de la fiche dossier.
 * - `ActionAri` : action contextuelle à brancher dans les emplacements `actionsSupplementaires`
 *   (voir l'exemple d'usage en tête de `ActionAri.tsx`).
 * - `useAri` : statut d'Ari pour l'utilisateur courant ; `construireContexteDossier` : contexte pseudonymisé.
 *
 * Second point d'entrée public : `@/features/ari/branchements` (`ActionAriNote`, `ActionAriPlan`,
 * `ActionAriFicheLiaison`, `ActionAriMessage`, `ActionAriMessagePortail`), actions prêtes à brancher dans les
 * points d'extension des modules. Séparé pour ne pas tirer notes, plan, orientations… dans la coquille.
 */
export { BulleAri } from './BulleAri';
export { PanneauAriDossier } from './PanneauAriDossier';
export { ActionAri } from './ActionAri';
export type { ActionAriProps, ContexteActionAri } from './ActionAri';
export { useAri, useConversationAri } from './useAri';
export type { Conversation, EtatAri, MessageAffiche, OptionsConversation } from './useAri';
export { construireContexteDossier } from './contexte';
export type { ContexteDossierAri, DonneesContexteDossier } from './contexte';
