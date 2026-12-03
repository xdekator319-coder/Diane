'use client';

import type { DossierAvecId } from '@diane/shared';
import { ConstructionIcon } from 'lucide-react';

import { EtatVide } from '@/components/commun';

/** Onglet « Notes » de la fiche dossier (journal chronologique) — SQUELETTE fourni par la coquille : à remplacer par le module. */
export function OngletNotes({ dossier: _dossier }: { dossier: DossierAvecId }) {
  return (
    <EtatVide
      icone={ConstructionIcon}
      titre="Notes : module en cours de construction"
      description="Cet onglet sera bientôt disponible."
    />
  );
}
