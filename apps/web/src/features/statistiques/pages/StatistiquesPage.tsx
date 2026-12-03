'use client';

import { ConstructionIcon } from 'lucide-react';

import { EnTetePage, EtatVide } from '@/components/commun';

/** Statistiques — SQUELETTE fourni par la coquille : à remplacer par le module. */
export default function StatistiquesPage() {
  return (
    <>
      <EnTetePage
        titre="Statistiques"
        description="Indicateurs d’activité anonymisés et exports."
      />
      <EtatVide
        icone={ConstructionIcon}
        titre="Module en cours de construction"
        description="Cette page sera bientôt disponible."
      />
    </>
  );
}
