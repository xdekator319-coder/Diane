'use client';

import { peutTraiterPreDossiers } from '@diane/shared';

import { AccesRefuse, EnTetePage } from '@/components/commun';
import { useAuth } from '@/lib/auth';

import { FilePreDossiers } from '../pre-dossiers/FilePreDossiers';

/** Pré-dossiers à valider (cahier des charges §3.6) : vérification, fusion, validation ou refus. */
export default function PreDossiersPage() {
  const { peut } = useAuth();
  // Lecture de la file + pilotage d'un pré-dossier (équipe vide) : accueil, superadmin, admin habilité.
  // Même condition que l'entrée de navigation (`lib/navigation.ts`).
  const autorise = peutTraiterPreDossiers(peut);

  return (
    <>
      <EnTetePage
        titre="Pré-dossiers à valider"
        description="Demandes reçues par le portail, en attente de vérification, de fusion avec un dossier existant, de validation ou de refus."
      />
      {autorise ? <FilePreDossiers /> : <AccesRefuse />}
    </>
  );
}
