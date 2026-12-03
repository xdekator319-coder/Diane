'use client';

import { ConstructionIcon } from 'lucide-react';

import { EnTetePage, EtatVide } from '@/components/commun';

/** Sécurité — SQUELETTE fourni par la coquille : à remplacer par le module. */
export default function SecuritePage() {
  return (
    <>
      <EnTetePage
        titre="Sécurité"
        description="Validation en deux étapes, partage d’équipe, verrouillage et conservation."
        filAriane={[{ libelle: 'Administration' }, { libelle: 'Sécurité' }]}
      />
      <EtatVide
        icone={ConstructionIcon}
        titre="Module en cours de construction"
        description="Cette page sera bientôt disponible."
      />
    </>
  );
}
