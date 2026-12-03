'use client';

import { FolderPlusIcon } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';

import { AccesRefuse, Chargement, EnTetePage } from '@/components/commun';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/auth';

import { filtresDepuisUrl } from '../liste/filtresUrl';
import { ListeDossiers } from '../liste/ListeDossiers';

function ContenuListe() {
  const params = useSearchParams();
  // `key` : un nouveau lien (ex. depuis le tableau de bord) réinitialise les filtres.
  return <ListeDossiers key={params.toString()} filtresInitiaux={filtresDepuisUrl(params)} />;
}

/** Dossiers — recherche, filtres et liste paginée des dossiers lisibles par l'utilisateur. */
export default function ListeDossiersPage() {
  const { peut } = useAuth();

  if (!peut('dossier.lireBase')) {
    return (
      <>
        <EnTetePage titre="Dossiers" />
        <AccesRefuse />
      </>
    );
  }

  return (
    <>
      <EnTetePage
        titre="Dossiers"
        description="Recherche et suivi des dossiers des personnes accompagnées."
        actions={
          peut('dossier.creer') ? (
            <Button asChild className="min-h-11 md:min-h-9">
              <Link href="/dossiers/nouveau/">
                <FolderPlusIcon aria-hidden data-icon="inline-start" />
                Nouveau dossier
              </Link>
            </Button>
          ) : undefined
        }
      />
      <Suspense fallback={<Chargement libelle="Chargement des dossiers…" />}>
        <ContenuListe />
      </Suspense>
    </>
  );
}
