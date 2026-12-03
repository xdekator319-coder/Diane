'use client';

import { ConstructionIcon } from 'lucide-react';

import { EnTetePage, EtatVide } from '@/components/commun';

/** Journal d’audit — SQUELETTE fourni par la coquille : à remplacer par le module. */
export default function AuditPage() {
  return (
    <>
      <EnTetePage
        titre="Journal d’audit"
        description="Traçabilité des accès et des modifications."
        filAriane={[{ libelle: 'Administration' }, { libelle: 'Journal d’audit' }]}
      />
      <EtatVide
        icone={ConstructionIcon}
        titre="Module en cours de construction"
        description="Cette page sera bientôt disponible."
      />
    </>
  );
}
