'use client';

import type { DossierAvecId } from '@diane/shared';
import { ConstructionIcon } from 'lucide-react';

import { EtatVide } from '@/components/commun';

/** Onglet « Messages » de la fiche dossier — SQUELETTE fourni par la coquille : à remplacer par le module. */
export function OngletMessages({ dossier: _dossier }: { dossier: DossierAvecId }) {
  return (
    <EtatVide
      icone={ConstructionIcon}
      titre="Messages : module en cours de construction"
      description="Cet onglet sera bientôt disponible."
    />
  );
}
