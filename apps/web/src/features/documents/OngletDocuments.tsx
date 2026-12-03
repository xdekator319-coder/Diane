'use client';

import type { DossierAvecId } from '@diane/shared';
import { ConstructionIcon } from 'lucide-react';

import { EtatVide } from '@/components/commun';

/** Onglet « Documents » de la fiche dossier (pièces justificatives) — SQUELETTE fourni par la coquille : à remplacer par le module. */
export function OngletDocuments({ dossier: _dossier }: { dossier: DossierAvecId }) {
  return (
    <EtatVide
      icone={ConstructionIcon}
      titre="Documents : module en cours de construction"
      description="Cet onglet sera bientôt disponible."
    />
  );
}
