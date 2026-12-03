'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useMemo, type ReactNode } from 'react';

import { AccesRefuse } from '@/components/commun/AccesRefuse';
import { Chargement } from '@/components/commun/Chargement';
import { EcranSession } from '@/lib/auth/EcranSession';
import { useAuth } from '@/lib/auth/AuthProvider';
import { decisionGarde, type GroupeRoute } from '@/lib/auth/redirections';
import { cheminAutorise, ROUTES_PERSONNEL, ROUTES_PORTAIL, type ContexteNavigation } from '@/lib/navigation';

/** Chemin courant avec sa requête (lue sans `useSearchParams` : pas de Suspense nécessaire, effet seulement). */
function cheminComplet(pathname: string): string {
  if (typeof window === 'undefined') return pathname;
  return `${pathname}${window.location.search}`;
}

/**
 * Garde d'un groupe de routes (layouts `(personnel)`, `(portail)`, page d'activation 2FA).
 * - Pendant le pré-rendu et le chargement : indicateur (le contenu protégé n'est JAMAIS pré-rendu).
 * - Redirections selon l'état de session (`decisionGarde`, logique pure testée).
 * - Groupes `personnel`/`portail` : vérifie aussi la route précise (`lib/navigation.ts`).
 */
export function GardeRoute({ groupe, children }: { groupe: GroupeRoute; children: ReactNode }) {
  const auth = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const role = auth.profil?.role ?? null;

  const decision = decisionGarde({ statut: auth.statut, role, groupe, chemin: pathname });
  const vers = decision.type === 'rediriger' ? decision.vers : null;

  useEffect(() => {
    if (!vers) return;
    // Recalcul avec la requête : le retour après connexion doit la conserver (ex. `?id=` d'une fiche).
    const cible = decisionGarde({ statut: auth.statut, role, groupe, chemin: cheminComplet(pathname) });
    router.replace(cible.type === 'rediriger' ? cible.vers : vers);
  }, [vers, router, auth.statut, role, groupe, pathname]);

  const ctxNav = useMemo<ContexteNavigation | null>(
    () =>
      auth.acteur
        ? {
            role: auth.acteur.role,
            peut: auth.peut,
            portail: auth.config.portail,
            dossierId: auth.profil?.dossierId ?? null,
          }
        : null,
    [auth.acteur, auth.peut, auth.config.portail, auth.profil?.dossierId],
  );

  // Route précise interdite pour un bénévole : retour à ses missions plutôt qu'un refus.
  const routes = groupe === 'portail' ? ROUTES_PORTAIL : ROUTES_PERSONNEL;
  const routeAutorisee = decision.type !== 'autoriser' || !ctxNav || cheminAutorise(routes, pathname, ctxNav);
  const redirigerBenevole = !routeAutorisee && ctxNav?.role === 'benevole';
  useEffect(() => {
    if (redirigerBenevole) router.replace('/missions/');
  }, [redirigerBenevole, router]);

  switch (decision.type) {
    case 'attendre':
      return decision.motif === 'synchronisation_droits' ? (
        <EcranSession motif="synchronisation_droits" />
      ) : (
        <Chargement variante="page" libelle="Ouverture de la session…" />
      );
    case 'rediriger':
      return <Chargement variante="page" libelle="Redirection…" />;
    case 'bloquer':
      return <EcranSession motif={decision.motif} />;
    case 'autoriser':
      if (!routeAutorisee) {
        return redirigerBenevole ? (
          <Chargement variante="page" libelle="Redirection…" />
        ) : (
          <div className="p-4 md:p-8">
            <AccesRefuse />
          </div>
        );
      }
      return <>{children}</>;
  }
}
