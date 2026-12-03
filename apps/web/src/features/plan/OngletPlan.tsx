'use client';

import type { DossierAvecId } from '@diane/shared';
import { ConstructionIcon } from 'lucide-react';

import { EtatVide } from '@/components/commun';

/** Onglet « Plan » de la fiche dossier (objectifs et étapes) — SQUELETTE fourni par la coquille : à remplacer par le module. */
export function OngletPlan({ dossier: _dossier }: { dossier: DossierAvecId }) {
  return (
    <EtatVide
      icone={ConstructionIcon}
      titre="Plan d’accompagnement : module en cours de construction"
      description="Cet onglet sera bientôt disponible."
    />
  );
}
