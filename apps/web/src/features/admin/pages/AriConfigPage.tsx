'use client';

import { ConstructionIcon } from 'lucide-react';

import { EnTetePage, EtatVide } from '@/components/commun';

/** Assistante Ari — SQUELETTE fourni par la coquille : à remplacer par le module. */
export default function AriConfigPage() {
  return (
    <>
      <EnTetePage
        titre="Assistante Ari"
        description="Fournisseur, audiences et quotas de l’assistante."
        filAriane={[{ libelle: 'Administration' }, { libelle: 'Assistante Ari' }]}
      />
      <EtatVide
        icone={ConstructionIcon}
        titre="Module en cours de construction"
        description="Cette page sera bientôt disponible."
      />
    </>
  );
}
