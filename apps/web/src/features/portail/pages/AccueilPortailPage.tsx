'use client';

import { ConstructionIcon } from 'lucide-react';

import { EnTetePage, EtatVide } from '@/components/commun';

/** Mon espace — SQUELETTE fourni par la coquille : à remplacer par le module. */
export default function AccueilPortailPage() {
  return (
    <>
      <EnTetePage
        titre="Mon espace"
        description="Votre parcours, vos prochains rendez-vous et vos démarches."
      />
      <EtatVide
        icone={ConstructionIcon}
        titre="Module en cours de construction"
        description="Cette page sera bientôt disponible."
      />
    </>
  );
}
