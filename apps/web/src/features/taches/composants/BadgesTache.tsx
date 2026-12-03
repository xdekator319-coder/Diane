import {
  LIBELLES_CATEGORIE_TACHE,
  LIBELLES_STATUT_TACHE,
  LIBELLES_TYPE_TACHE,
  type CategorieTache,
  type StatutTache,
  type TypeTache,
} from '@diane/shared';
import { AlertTriangleIcon, CheckIcon, CircleDashedIcon, CircleDotIcon, XIcon } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

const CLASSES_STATUT: Record<StatutTache, string> = {
  a_faire: 'bg-info text-info-foreground',
  en_cours: 'bg-avertissement text-avertissement-foreground',
  terminee: 'bg-succes text-succes-foreground',
  annulee: 'border-border text-muted-foreground bg-transparent',
};

const ICONES_STATUT = {
  a_faire: CircleDashedIcon,
  en_cours: CircleDotIcon,
  terminee: CheckIcon,
  annulee: XIcon,
} as const;

/** Statut d'une tâche (libellé + icône : l'information n'est pas portée par la seule couleur). */
export function BadgeStatutTache({ statut, className }: { statut: StatutTache; className?: string }) {
  const Icone = ICONES_STATUT[statut];
  return (
    <Badge className={cn(CLASSES_STATUT[statut], className)}>
      <Icone aria-hidden data-icon="inline-start" />
      <span className="sr-only">Statut : </span>
      {LIBELLES_STATUT_TACHE[statut]}
    </Badge>
  );
}

/** Type (et catégorie) d'une tâche. */
export function BadgeTypeTache({ type, categorie }: { type: TypeTache; categorie?: CategorieTache }) {
  return (
    <Badge variant="outline">
      {LIBELLES_TYPE_TACHE[type]}
      {categorie ? ` · ${LIBELLES_CATEGORIE_TACHE[categorie]}` : ''}
    </Badge>
  );
}

/** Mention « en retard ». */
export function BadgeEnRetard() {
  return (
    <Badge variant="destructive">
      <AlertTriangleIcon aria-hidden data-icon="inline-start" />
      En retard
    </Badge>
  );
}
