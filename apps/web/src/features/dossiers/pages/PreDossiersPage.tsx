'use client';

import { ConstructionIcon } from 'lucide-react';

import { EnTetePage, EtatVide } from '@/components/commun';

/** Pré-dossiers à valider — SQUELETTE fourni par la coquille : à remplacer par le module. */
export default function PreDossiersPage() {
  return (
    <>
      <EnTetePage
        titre="Pré-dossiers à valider"
        description="Demandes reçues par le portail, en attente de validation par l’équipe."
      />
      <EtatVide
        icone={ConstructionIcon}
        titre="Module en cours de construction"
        description="Cette page sera bientôt disponible."
      />
    </>
  );
}
