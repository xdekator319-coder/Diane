'use client';

import type { DossierAvecId } from '@diane/shared';
import { ConstructionIcon } from 'lucide-react';

import { EtatVide } from '@/components/commun';

/** Onglet « Rendez-vous » de la fiche dossier — SQUELETTE fourni par la coquille : à remplacer par le module. */
export function OngletRendezVous({ dossier: _dossier }: { dossier: DossierAvecId }) {
  return (
    <EtatVide
      icone={ConstructionIcon}
      titre="Rendez-vous : module en cours de construction"
      description="Cet onglet sera bientôt disponible."
    />
  );
}
