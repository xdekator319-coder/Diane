import { LIBELLES_STATUT_ORIENTATION, type StatutOrientation } from '@diane/shared';
import { CheckIcon, ClockIcon, PhoneCallIcon, SendIcon, XIcon } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

const CLASSES: Record<StatutOrientation, string> = {
  envoyee: 'bg-info text-info-foreground',
  contact_effectue: 'bg-secondary text-secondary-foreground',
  liste_attente: 'bg-avertissement text-avertissement-foreground',
  acceptee: 'bg-succes text-succes-foreground',
  refusee: 'bg-destructive/10 text-destructive dark:bg-destructive/20',
};

const ICONES = {
  envoyee: SendIcon,
  contact_effectue: PhoneCallIcon,
  liste_attente: ClockIcon,
  acceptee: CheckIcon,
  refusee: XIcon,
} as const;

/** Statut d'une orientation (libellé + icône). */
export function BadgeStatutOrientation({
  statut,
  className,
}: {
  statut: StatutOrientation;
  className?: string;
}) {
  const Icone = ICONES[statut];
  return (
    <Badge className={cn(CLASSES[statut], className)}>
      <Icone aria-hidden data-icon="inline-start" />
      <span className="sr-only">Statut : </span>
      {LIBELLES_STATUT_ORIENTATION[statut]}
    </Badge>
  );
}
