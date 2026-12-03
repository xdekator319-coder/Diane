'use client';

import type { DossierAvecId } from '@diane/shared';

import { useAuth } from '@/lib/auth';

import { ctxDossier } from './donnees';
import { dossierFige } from './logique';

/**
 * Droits de l'utilisateur courant sur un dossier (évalués avec le contexte du dossier).
 * L'interface n'affiche que ce qui est permis ; les règles Firestore revérifient tout.
 */
export function useDroitsFiche(dossier: DossierAvecId) {
  const { peut, acteur } = useAuth();
  const ctx = ctxDossier(dossier);
  return {
    uid: acteur?.uid ?? null,
    /** Dossier clos, archivé ou refusé : modifications désactivées (sauf retrait du consentement). */
    fige: dossierFige(dossier.statut),
    lireSensible: peut('dossier.lireSensible', ctx),
    modifierBase: peut('dossier.modifierBase', ctx),
    ecrireSensible: peut('dossier.ecrireSensible', ctx),
    /** Pilotage complet (statut, équipe) : exclut l'accueil. */
    piloterStatut: peut('dossier.piloter', { ...ctx, pilotage: 'statut' }),
    /** Changement de référent (accueil compris). */
    piloterReferent: peut('dossier.piloter', { ...ctx, pilotage: 'referent' }),
    piloterCloture: peut('dossier.piloter', { ...ctx, pilotage: 'cloture' }),
    validerBilan: peut('plan.validerBilan', ctx),
    lirePlan: peut('plan.lire', ctx),
    /** Lecture des notes d'équipe (requête `confidentialite == 'equipe'`). */
    lireNotesEquipe: peut('note.lire', {
      ...ctx,
      note: { confidentialite: 'equipe', cercle: [], auteurId: '' },
    }),
    lireDocumentsAdministratifs: peut('document.lire', {
      ...ctx,
      document: { sensibilite: 'administratif' },
    }),
    lireDocumentsSensibles: peut('document.lire', { ...ctx, document: { sensibilite: 'sensible' } }),
    /** Dépôt d'un document administratif (formulaire de consentement papier). */
    ecrireDocumentAdministratif: peut('document.ecrire', {
      ...ctx,
      document: { sensibilite: 'administratif' },
    }),
    lireOrientations: peut('orientation.lire', ctx),
    lireAgenda: peut('agenda.lire', ctx),
  };
}

export type DroitsFiche = ReturnType<typeof useDroitsFiche>;
