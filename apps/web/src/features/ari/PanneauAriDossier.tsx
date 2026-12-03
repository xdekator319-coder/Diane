'use client';

import type { DossierAvecId } from '@diane/shared';
import { ConstructionIcon } from 'lucide-react';

import { EtatVide } from '@/components/commun';

/** Panneau Ari de la fiche dossier (synthèse, aide à la rédaction) — SQUELETTE fourni par la coquille : à remplacer par le module. */
export function PanneauAriDossier({ dossier: _dossier }: { dossier: DossierAvecId }) {
  return (
    <EtatVide
      icone={ConstructionIcon}
      titre="Ari : module en cours de construction"
      description="Cet onglet sera bientôt disponible."
    />
  );
}
