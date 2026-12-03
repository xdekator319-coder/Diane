import { InboxIcon, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { cn } from '@/lib/utils';

export interface EtatVideProps {
  titre: string;
  description?: ReactNode;
  /** Icône lucide (défaut : boîte vide). */
  icone?: LucideIcon;
  /** Action principale (ex. bouton « Créer »). */
  action?: ReactNode;
  className?: string;
}

/** État vide d'une liste ou d'une page (aucun résultat, module en construction…). */
export function EtatVide({ titre, description, icone: Icone = InboxIcon, action, className }: EtatVideProps) {
  return (
    <Empty className={cn('border', className)}>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <Icone aria-hidden />
        </EmptyMedia>
        <EmptyTitle>{titre}</EmptyTitle>
        {description && <EmptyDescription>{description}</EmptyDescription>}
      </EmptyHeader>
      {action && <EmptyContent>{action}</EmptyContent>}
    </Empty>
  );
}
