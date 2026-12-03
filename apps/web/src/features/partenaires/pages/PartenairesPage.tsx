'use client';

import { ConstructionIcon } from 'lucide-react';

import { EnTetePage, EtatVide } from '@/components/commun';

/** Partenaires — SQUELETTE fourni par la coquille : à remplacer par le module. */
export default function PartenairesPage() {
  return (
    <>
      <EnTetePage
        titre="Partenaires"
        description="Annuaire des organismes partenaires du réseau."
      />
      <EtatVide
        icone={ConstructionIcon}
        titre="Module en cours de construction"
        description="Cette page sera bientôt disponible."
      />
    </>
  );
}
