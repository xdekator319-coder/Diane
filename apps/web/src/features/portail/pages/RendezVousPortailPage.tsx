'use client';

import { ConstructionIcon } from 'lucide-react';

import { EnTetePage, EtatVide } from '@/components/commun';

/** Mes rendez-vous — SQUELETTE fourni par la coquille : à remplacer par le module. */
export default function RendezVousPortailPage() {
  return (
    <>
      <EnTetePage
        titre="Mes rendez-vous"
        description="Vos rendez-vous et la réservation de créneaux."
      />
      <EtatVide
        icone={ConstructionIcon}
        titre="Module en cours de construction"
        description="Cette page sera bientôt disponible."
      />
    </>
  );
}
