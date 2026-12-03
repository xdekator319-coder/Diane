'use client';

import { ConstructionIcon } from 'lucide-react';

import { EnTetePage, EtatVide } from '@/components/commun';

/** Organisme — SQUELETTE fourni par la coquille : à remplacer par le module. */
export default function OrganismePage() {
  return (
    <>
      <EnTetePage
        titre="Organisme"
        description="Coordonnées de l’organisme et texte du consentement."
        filAriane={[{ libelle: 'Administration' }, { libelle: 'Organisme' }]}
      />
      <EtatVide
        icone={ConstructionIcon}
        titre="Module en cours de construction"
        description="Cette page sera bientôt disponible."
      />
    </>
  );
}
