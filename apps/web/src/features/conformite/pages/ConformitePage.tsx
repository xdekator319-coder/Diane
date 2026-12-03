'use client';

import { ConstructionIcon } from 'lucide-react';

import { EnTetePage, EtatVide } from '@/components/commun';

/** Conformité — SQUELETTE fourni par la coquille : à remplacer par le module. */
export default function ConformitePage() {
  return (
    <>
      <EnTetePage
        titre="Conformité"
        description="Conservation, droit d’accès et effacement des données."
        filAriane={[{ libelle: 'Administration' }, { libelle: 'Conformité' }]}
      />
      <EtatVide
        icone={ConstructionIcon}
        titre="Module en cours de construction"
        description="Cette page sera bientôt disponible."
      />
    </>
  );
}
