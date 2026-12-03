'use client';

import type { LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { useId, type ReactNode } from 'react';

import { Chargement } from '@/components/commun';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type { ErreurDonnees } from '@/lib/firestore';
import { cn } from '@/lib/utils';

/** Carte titrée du tableau de bord (région nommée par son titre). */
export function Bloc({
  titre,
  icone: Icone,
  lien,
  className,
  children,
}: {
  titre: string;
  icone: LucideIcon;
  /** Lien « Tout voir » vers la page complète. */
  lien?: { href: string; libelle: string };
  className?: string;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <Card role="region" aria-labelledby={id} className={cn('gap-4', className)}>
      <CardHeader>
        <CardTitle>
          <h2 id={id} className="flex items-center gap-2 text-base font-semibold">
            <Icone aria-hidden className="size-4 shrink-0" />
            {titre}
          </h2>
        </CardTitle>
        {lien && (
          <CardAction>
            <Button asChild variant="link" size="sm" className="min-h-11 px-0 md:min-h-8">
              <Link href={lien.href}>{lien.libelle}</Link>
            </Button>
          </CardAction>
        )}
      </CardHeader>
      <CardContent className="flex flex-col gap-3">{children}</CardContent>
    </Card>
  );
}

/** États communs d'un bloc : chargement, erreur (accès refusé compris) ou contenu vide. */
export function EtatBloc({
  chargement,
  erreur,
  vide,
  messageVide,
  children,
}: {
  chargement: boolean;
  erreur: ErreurDonnees | null;
  vide: boolean;
  messageVide: string;
  children: ReactNode;
}) {
  if (chargement) return <Chargement variante="lignes" lignes={3} />;
  if (erreur) {
    return (
      <p className="text-destructive text-sm" role="alert">
        {erreur.code === 'acces_refuse' ? 'Ces données ne vous sont pas accessibles.' : erreur.message}
      </p>
    );
  }
  if (vide) return <p className="text-muted-foreground text-sm">{messageVide}</p>;
  return <>{children}</>;
}

/** Indicateur chiffré cliquable. */
export function Indicateur({
  valeur,
  libelle,
  href,
}: {
  valeur: number | string;
  libelle: string;
  href?: string;
}) {
  const contenu = (
    <>
      <span className="text-2xl font-semibold tabular-nums">{valeur}</span>
      <span className="text-muted-foreground text-sm">{libelle}</span>
    </>
  );
  const classe = 'flex min-h-11 flex-col rounded-md border p-3';
  return href ? (
    <Link
      href={href}
      className={cn(classe, 'hover:bg-muted focus-visible:ring-ring outline-none focus-visible:ring-2')}
    >
      {contenu}
    </Link>
  ) : (
    <div className={classe}>{contenu}</div>
  );
}
