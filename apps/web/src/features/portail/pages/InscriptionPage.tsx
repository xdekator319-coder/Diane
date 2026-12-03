'use client';

import { ConstructionIcon } from 'lucide-react';
import Link from 'next/link';

import { EtatVide } from '@/components/commun';
import { Button } from '@/components/ui/button';

/** Inscription publique au portail (`POST /api/portail/inscription`) — SQUELETTE à remplacer par le module Portail. */
export default function InscriptionPage() {
  return (
    <main id="contenu-principal" className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-6 p-4 md:p-8">
      <h1 id="titre-page" tabIndex={-1} className="text-2xl font-semibold outline-none">
        Créer mon compte
      </h1>
      <EtatVide
        icone={ConstructionIcon}
        titre="Module en cours de construction"
        description="L’inscription en ligne sera bientôt disponible."
        action={
          <Button asChild variant="outline">
            <Link href="/connexion/">J’ai déjà un compte</Link>
          </Button>
        }
      />
    </main>
  );
}
