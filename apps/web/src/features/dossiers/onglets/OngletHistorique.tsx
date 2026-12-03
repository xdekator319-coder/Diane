'use client';

import type { DossierAvecId } from '@diane/shared';
import { ConstructionIcon } from 'lucide-react';

import { EtatVide } from '@/components/commun';

/** Onglet « Historique et démarches » — SQUELETTE fourni par la coquille : à remplacer par le module. */
export function OngletHistorique({ dossier: _dossier }: { dossier: DossierAvecId }) {
  return (
    <EtatVide
      icone={ConstructionIcon}
      titre="Historique : module en cours de construction"
      description="Cet onglet sera bientôt disponible."
    />
  );
}
