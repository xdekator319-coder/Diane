'use client';

import type { DossierAvecId } from '@diane/shared';
import { ConstructionIcon } from 'lucide-react';

import { EtatVide } from '@/components/commun';

/** Onglet « Identité et foyer » — SQUELETTE fourni par la coquille : à remplacer par le module. */
export function OngletIdentiteFoyer({ dossier: _dossier }: { dossier: DossierAvecId }) {
  return (
    <EtatVide
      icone={ConstructionIcon}
      titre="Identité et foyer : module en cours de construction"
      description="Cet onglet sera bientôt disponible."
    />
  );
}
