'use client';

import { ConstructionIcon } from 'lucide-react';

import { EnTetePage, EtatVide } from '@/components/commun';

/** Portail bénéficiaire — SQUELETTE fourni par la coquille : à remplacer par le module. */
export default function PortailConfigPage() {
  return (
    <>
      <EnTetePage
        titre="Portail bénéficiaire"
        description="Activation à la carte des modules du portail."
        filAriane={[{ libelle: 'Administration' }, { libelle: 'Portail bénéficiaire' }]}
      />
      <EtatVide
        icone={ConstructionIcon}
        titre="Module en cours de construction"
        description="Cette page sera bientôt disponible."
      />
    </>
  );
}
