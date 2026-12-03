'use client';

import { ConstructionIcon } from 'lucide-react';

import { EnTetePage, EtatVide } from '@/components/commun';

/** Agenda — SQUELETTE fourni par la coquille : à remplacer par le module. */
export default function AgendaPage() {
  return (
    <>
      <EnTetePage
        titre="Agenda"
        description="Rendez-vous individuels et collectifs, créneaux et salles."
      />
      <EtatVide
        icone={ConstructionIcon}
        titre="Module en cours de construction"
        description="Cette page sera bientôt disponible."
      />
    </>
  );
}
