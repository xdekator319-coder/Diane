'use client';

import type { DossierAvecId } from '@diane/shared';
import { ConstructionIcon } from 'lucide-react';

import { EtatVide } from '@/components/commun';

/** Onglet « Synthèse » — SQUELETTE fourni par la coquille : à remplacer par le module. */
export function OngletSynthese({ dossier: _dossier }: { dossier: DossierAvecId }) {
  return (
    <EtatVide
      icone={ConstructionIcon}
      titre="Synthèse : module en cours de construction"
      description="Cet onglet sera bientôt disponible."
    />
  );
}
