'use client';

import { ConstructionIcon } from 'lucide-react';

import { EnTetePage, EtatVide } from '@/components/commun';

/** Ma demande — SQUELETTE fourni par la coquille : à remplacer par le module. */
export default function PreDemandePage() {
  return (
    <>
      <EnTetePage
        titre="Ma demande"
        description="Pré-demande d’accompagnement en ligne."
      />
      <EtatVide
        icone={ConstructionIcon}
        titre="Module en cours de construction"
        description="Cette page sera bientôt disponible."
      />
    </>
  );
}
