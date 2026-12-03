'use client';

import { ConstructionIcon } from 'lucide-react';

import { EnTetePage, EtatVide } from '@/components/commun';

/** Mes documents — SQUELETTE fourni par la coquille : à remplacer par le module. */
export default function DocumentsPortailPage() {
  return (
    <>
      <EnTetePage
        titre="Mes documents"
        description="Les pièces demandées et vos dépôts."
      />
      <EtatVide
        icone={ConstructionIcon}
        titre="Module en cours de construction"
        description="Cette page sera bientôt disponible."
      />
    </>
  );
}
