'use client';

import { ConstructionIcon } from 'lucide-react';

import { EnTetePage, EtatVide } from '@/components/commun';

/** Mon profil — SQUELETTE fourni par la coquille : à remplacer par le module. */
export default function ProfilPortailPage() {
  return (
    <>
      <EnTetePage
        titre="Mon profil"
        description="Vos informations et la sécurité de votre compte."
      />
      <EtatVide
        icone={ConstructionIcon}
        titre="Module en cours de construction"
        description="Cette page sera bientôt disponible."
      />
    </>
  );
}
