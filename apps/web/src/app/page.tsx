'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

import { Chargement } from '@/components/commun/Chargement';
import { useAuth } from '@/lib/auth/AuthProvider';
import { EcranSession } from '@/lib/auth/EcranSession';
import { decisionRacine } from '@/lib/auth/redirections';

/** `/` : redirige selon l'état de session (connexion, 2FA, ou accueil du rôle). */
export default function Racine() {
  const { statut, profil } = useAuth();
  const router = useRouter();
  const decision = decisionRacine(statut, profil?.role ?? null);
  const vers = decision.type === 'rediriger' ? decision.vers : null;

  useEffect(() => {
    if (vers) router.replace(vers);
  }, [vers, router]);

  if (decision.type === 'bloquer') return <EcranSession motif={decision.motif} />;
  if (decision.type === 'attendre' && decision.motif === 'synchronisation_droits') {
    return <EcranSession motif="synchronisation_droits" />;
  }
  return (
    <main id="contenu-principal" className="flex flex-1">
      <Chargement variante="page" libelle="Ouverture de Diane…" />
    </main>
  );
}
