'use client';

import Link from 'next/link';
import { Fragment, useEffect, type ReactNode } from 'react';

import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/components/ui/breadcrumb';
import { cn } from '@/lib/utils';

export interface ElementFilAriane {
  libelle: string;
  /** Lien (avec barre finale, ex. `/dossiers/`). Absent pour la page courante. */
  href?: string;
}

export interface EnTetePageProps {
  titre: ReactNode;
  description?: ReactNode;
  /** Boutons d'action (alignés à droite sur bureau, sous le titre sur mobile). */
  actions?: ReactNode;
  filAriane?: ElementFilAriane[];
  /** Contenu sous le titre (badges, méta-informations). */
  children?: ReactNode;
  className?: string;
  /**
   * Titre de l'onglet du navigateur pour les pages à paramètres (WCAG 2.4.2), ex. « Dossier D-261203-AB12 ».
   * Jamais de nom en clair (historique, onglets partagés). Les autres routes ont un titre statique (`metadata`).
   */
  titreDocument?: string;
}

/**
 * En-tête de page : fil d'Ariane, titre `h1` (un seul par page), description et actions.
 * Le `h1` porte `id="titre-page"` : la coquille y déplace le focus après une navigation.
 */
export function EnTetePage({
  titre,
  description,
  actions,
  filAriane,
  children,
  className,
  titreDocument,
}: EnTetePageProps) {
  useEffect(() => {
    // Pas de restauration au démontage : la route suivante pose son propre titre (`metadata`).
    if (titreDocument) document.title = `${titreDocument} · Diane`;
  }, [titreDocument]);

  return (
    <header className={cn('flex flex-col gap-3 pb-4 md:pb-6', className)}>
      {filAriane && filAriane.length > 0 && (
        <Breadcrumb>
          <BreadcrumbList>
            {filAriane.map((el, i) => (
              <Fragment key={`${el.libelle}-${i}`}>
                {i > 0 && <BreadcrumbSeparator />}
                <BreadcrumbItem>
                  {el.href && i < filAriane.length - 1 ? (
                    <BreadcrumbLink asChild>
                      <Link href={el.href}>{el.libelle}</Link>
                    </BreadcrumbLink>
                  ) : (
                    <BreadcrumbPage>{el.libelle}</BreadcrumbPage>
                  )}
                </BreadcrumbItem>
              </Fragment>
            ))}
          </BreadcrumbList>
        </Breadcrumb>
      )}
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div className="flex min-w-0 flex-col gap-1">
          <h1
            id="titre-page"
            tabIndex={-1}
            className="text-2xl font-semibold tracking-tight outline-none md:text-3xl"
          >
            {titre}
          </h1>
          {description && (
            <p className="text-muted-foreground max-w-prose text-sm md:text-base">{description}</p>
          )}
          {children}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2 md:justify-end">{actions}</div>}
      </div>
    </header>
  );
}
