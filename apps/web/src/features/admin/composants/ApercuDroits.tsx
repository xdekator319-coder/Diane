'use client';

import type { Domaine, Permissions } from '@diane/shared';
import { CheckIcon, ShieldAlertIcon, XIcon } from 'lucide-react';
import { useId, useMemo } from 'react';

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils';

import { apercuDroits } from '../logique/permissions';

/**
 * « Ce que ce profil peut voir et faire » : traduction en langage clair des permissions,
 * calculée avec le moteur partagé `peut()` (la même source que les règles et l'API).
 */
export function ApercuDroits({
  permissions,
  poles,
  className,
}: {
  permissions: Permissions;
  poles: readonly Domaine[];
  className?: string;
}) {
  const sections = useMemo(() => apercuDroits(permissions, poles), [permissions, poles]);
  const idTitre = useId();

  return (
    <Card role="region" className={cn('gap-3', className)} aria-labelledby={idTitre}>
      <CardHeader>
        <CardTitle id={idTitre} role="heading" aria-level={3}>
          Ce que ce profil peut voir et faire
        </CardTitle>
        <CardDescription>Mis à jour à chaque modification de la matrice.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {sections.map((section) => (
          <section key={section.titre} className="flex flex-col gap-1.5">
            <h4 className="text-sm font-medium">{section.titre}</h4>
            <ul className="flex flex-col gap-1.5">
              {section.elements.map((e) => (
                <li
                  key={e.texte}
                  className={cn(
                    'flex items-start gap-2 text-sm leading-snug',
                    !e.accorde && 'text-muted-foreground',
                    e.sensible && 'text-destructive font-medium',
                  )}
                >
                  {e.sensible ? (
                    <ShieldAlertIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
                  ) : e.accorde ? (
                    <CheckIcon
                      aria-hidden
                      className="mt-0.5 size-4 shrink-0 text-emerald-700 dark:text-emerald-400"
                    />
                  ) : (
                    <XIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
                  )}
                  <span>
                    <span className="sr-only">
                      {e.sensible ? 'Accès sensible : ' : e.accorde ? 'Autorisé : ' : 'Non autorisé : '}
                    </span>
                    {e.texte}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </CardContent>
    </Card>
  );
}
