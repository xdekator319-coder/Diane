'use client';

import { ConstructionIcon } from 'lucide-react';

import { EnTetePage, EtatVide } from '@/components/commun';

/** Nouveau dossier — SQUELETTE fourni par la coquille : à remplacer par le module. */
export default function NouveauDossierPage() {
  return (
    <>
      <EnTetePage
        titre="Nouveau dossier"
        description="Ouverture d’un dossier : saisie rapide à l’accueil ou ouverture complète."
        filAriane={[{ libelle: 'Dossiers', href: '/dossiers/' }, { libelle: 'Nouveau dossier' }]}
      />
      <EtatVide
        icone={ConstructionIcon}
        titre="Module en cours de construction"
        description="Cette page sera bientôt disponible."
      />
    </>
  );
}
