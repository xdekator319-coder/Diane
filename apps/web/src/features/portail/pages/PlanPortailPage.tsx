'use client';

import { ConstructionIcon } from 'lucide-react';

import { EnTetePage, EtatVide } from '@/components/commun';

/** Mon plan d’accompagnement — SQUELETTE fourni par la coquille : à remplacer par le module. */
export default function PlanPortailPage() {
  return (
    <>
      <EnTetePage
        titre="Mon plan d’accompagnement"
        description="Les objectifs et étapes partagés avec vous."
      />
      <EtatVide
        icone={ConstructionIcon}
        titre="Module en cours de construction"
        description="Cette page sera bientôt disponible."
      />
    </>
  );
}
