'use client';

import { ConstructionIcon } from 'lucide-react';

import { EnTetePage, EtatVide } from '@/components/commun';

/** Utilisateurs et droits — SQUELETTE fourni par la coquille : à remplacer par le module. */
export default function UtilisateursPage() {
  return (
    <>
      <EnTetePage
        titre="Utilisateurs et droits"
        description="Comptes du personnel, rôles et permissions granulaires."
        filAriane={[{ libelle: 'Administration' }, { libelle: 'Utilisateurs et droits' }]}
      />
      <EtatVide
        icone={ConstructionIcon}
        titre="Module en cours de construction"
        description="Cette page sera bientôt disponible."
      />
    </>
  );
}
