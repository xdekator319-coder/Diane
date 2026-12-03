'use client';

import { ConstructionIcon } from 'lucide-react';

import { EnTetePage, EtatVide } from '@/components/commun';

/** Tableau de bord — SQUELETTE fourni par la coquille : à remplacer par le module. */
export default function TableauDeBordPage() {
  return (
    <>
      <EnTetePage
        titre="Tableau de bord"
        description="Vue d’ensemble de votre activité."
      />
      <EtatVide
        icone={ConstructionIcon}
        titre="Module en cours de construction"
        description="Cette page sera bientôt disponible."
      />
    </>
  );
}
