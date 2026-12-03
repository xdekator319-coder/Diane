'use client';

import { ConstructionIcon } from 'lucide-react';

import { EnTetePage, EtatVide } from '@/components/commun';

/** Mes messages — SQUELETTE fourni par la coquille : à remplacer par le module. */
export default function MessagesPortailPage() {
  return (
    <>
      <EnTetePage
        titre="Mes messages"
        description="Échanges avec votre intervenant·e."
      />
      <EtatVide
        icone={ConstructionIcon}
        titre="Module en cours de construction"
        description="Cette page sera bientôt disponible."
      />
    </>
  );
}
