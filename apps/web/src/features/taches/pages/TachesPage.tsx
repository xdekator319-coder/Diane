'use client';

import { ConstructionIcon } from 'lucide-react';

import { EnTetePage, EtatVide } from '@/components/commun';

/** Tâches — SQUELETTE fourni par la coquille : à remplacer par le module. */
export default function TachesPage() {
  return (
    <>
      <EnTetePage
        titre="Tâches"
        description="Tâches et missions assignées."
      />
      <EtatVide
        icone={ConstructionIcon}
        titre="Module en cours de construction"
        description="Cette page sera bientôt disponible."
      />
    </>
  );
}
