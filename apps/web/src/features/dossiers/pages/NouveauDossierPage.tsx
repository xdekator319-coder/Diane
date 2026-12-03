'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';

import { AccesRefuse, Chargement, EnTetePage } from '@/components/commun';
import { useAuth } from '@/lib/auth';

import type { ModeSaisie } from '../creation/ChampsDossier';
import { FormulaireNouveauDossier } from '../creation/FormulaireNouveauDossier';

function ContenuNouveauDossier() {
  const params = useSearchParams();
  const { acteur } = useAuth();
  const demande = params.get('mode');
  // Saisie rapide par défaut à l'accueil (premier contact), ouverture complète sinon.
  const modeInitial: ModeSaisie =
    demande === 'rapide' || demande === 'complete'
      ? demande
      : acteur?.role === 'accueil'
        ? 'rapide'
        : 'complete';
  return <FormulaireNouveauDossier key={modeInitial} modeInitial={modeInitial} />;
}

/** Nouveau dossier — saisie rapide à l'accueil ou ouverture complète (assistant par étapes). */
export default function NouveauDossierPage() {
  const { peut } = useAuth();
  const filAriane = [{ libelle: 'Dossiers', href: '/dossiers/' }, { libelle: 'Nouveau dossier' }];

  if (!peut('dossier.creer')) {
    return (
      <>
        <EnTetePage titre="Nouveau dossier" filAriane={filAriane} />
        <AccesRefuse retour={{ href: '/dossiers/', libelle: 'Retour aux dossiers' }} />
      </>
    );
  }

  return (
    <>
      <EnTetePage
        titre="Nouveau dossier"
        description="Ouverture d’un dossier : saisie rapide à l’accueil ou ouverture complète. Les dossiers existants sont vérifiés avant la création."
        filAriane={filAriane}
      />
      <Suspense fallback={<Chargement />}>
        <ContenuNouveauDossier />
      </Suspense>
    </>
  );
}
