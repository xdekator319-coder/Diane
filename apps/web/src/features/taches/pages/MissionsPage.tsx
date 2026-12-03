'use client';

import { ConstructionIcon } from 'lucide-react';

import { EnTetePage, EtatVide } from '@/components/commun';

/** Mes missions — SQUELETTE fourni par la coquille : à remplacer par le module. */
export default function MissionsPage() {
  return (
    <>
      <EnTetePage
        titre="Mes missions"
        description="Les missions qui vous sont confiées."
      />
      <EtatVide
        icone={ConstructionIcon}
        titre="Module en cours de construction"
        description="Cette page sera bientôt disponible."
      />
    </>
  );
}
