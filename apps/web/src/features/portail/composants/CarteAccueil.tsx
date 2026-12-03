import type { LucideIcon } from 'lucide-react';
import { ChevronRightIcon } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

/** Carte de l'accueil : titre, résumé et lien vers la page détaillée (zone de toucher large). */
export function CarteAccueil({
  icone: Icone,
  titre,
  children,
  lien,
  libelleLien,
}: {
  icone: LucideIcon;
  titre: string;
  children: ReactNode;
  lien: string;
  libelleLien: string;
}) {
  return (
    <Card className="flex flex-col">
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-lg">
          <Icone className="size-5 text-primary" aria-hidden />
          <h2>{titre}</h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-3 text-base">
        <div className="flex-1">{children}</div>
        <Link
          href={lien}
          className="flex min-h-12 items-center justify-between rounded-lg border px-3 font-medium hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
        >
          {libelleLien}
          <ChevronRightIcon className="size-5" aria-hidden />
        </Link>
      </CardContent>
    </Card>
  );
}
