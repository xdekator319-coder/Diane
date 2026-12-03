'use client';

import type { ReactNode } from 'react';

import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { useAuth } from '@/lib/auth/AuthProvider';

/**
 * Mise en page des écrans d'authentification : carte centrée, nom de l'organisme, titre `h1`.
 * Porte `#contenu-principal` (lien d'évitement) — ces pages n'ont pas de coquille.
 */
export function CadreAuthentification({
  titre,
  description,
  children,
  pied,
}: {
  titre: string;
  description?: ReactNode;
  children: ReactNode;
  pied?: ReactNode;
}) {
  const { config, erreurConfiguration } = useAuth();
  return (
    <main
      id="contenu-principal"
      tabIndex={-1}
      className="bg-muted/40 flex flex-1 flex-col items-center justify-center gap-6 p-4 outline-none sm:p-8"
    >
      <div className="flex items-center gap-2 text-lg font-semibold">
        {/* eslint-disable-next-line @next/next/no-img-element -- export statique, icône locale */}
        <img src="/icons/icon.svg" alt="" className="size-8" />
        <span>Diane</span>
        {config.organisme.nom && (
          <span className="text-muted-foreground text-sm font-normal">· {config.organisme.nom}</span>
        )}
      </div>
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle>
            <h1 id="titre-page" tabIndex={-1} className="text-2xl outline-none">
              {titre}
            </h1>
          </CardTitle>
          {description && <CardDescription>{description}</CardDescription>}
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {erreurConfiguration && (
            <p role="alert" className="text-destructive text-sm">
              {erreurConfiguration}
            </p>
          )}
          {children}
        </CardContent>
        {pied && <CardFooter className="flex flex-col items-stretch gap-2 text-sm">{pied}</CardFooter>}
      </Card>
    </main>
  );
}
