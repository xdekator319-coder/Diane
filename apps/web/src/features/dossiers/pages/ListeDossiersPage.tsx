'use client';

import { ConstructionIcon } from 'lucide-react';

import { EnTetePage, EtatVide } from '@/components/commun';

/** Dossiers — SQUELETTE fourni par la coquille : à remplacer par le module. */
export default function ListeDossiersPage() {
  return (
    <>
      <EnTetePage
        titre="Dossiers"
        description="Recherche et suivi des dossiers des personnes accompagnées."
      />
      <EtatVide
        icone={ConstructionIcon}
        titre="Module en cours de construction"
        description="Cette page sera bientôt disponible."
      />
    </>
  );
}
