import {
  LIBELLES_ROLE,
  LIBELLES_STATUT_DOSSIER,
  LIBELLES_URGENCE,
  type Role,
  type StatutDossier,
  type Urgence,
} from '@diane/shared';
import { AlertTriangleIcon } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

const CLASSES_URGENCE: Record<Urgence, string> = {
  faible: 'bg-urgence-faible text-urgence-faible-foreground',
  modere: 'bg-urgence-modere text-urgence-modere-foreground',
  eleve: 'bg-urgence-eleve text-urgence-eleve-foreground',
  critique: 'bg-urgence-critique text-urgence-critique-foreground',
};

/**
 * Niveau d'urgence (Faible, Modéré, Élevé, Critique). `null` → « Non évaluée ».
 * L'information n'est pas portée par la seule couleur (libellé + icône pour Élevé/Critique).
 */
export function BadgeUrgence({
  urgence,
  className,
}: {
  urgence: Urgence | null | undefined;
  className?: string;
}) {
  if (!urgence) {
    return (
      <Badge variant="outline" className={className}>
        Non évaluée
      </Badge>
    );
  }
  return (
    <Badge className={cn(CLASSES_URGENCE[urgence], className)}>
      {(urgence === 'eleve' || urgence === 'critique') && (
        <AlertTriangleIcon aria-hidden data-icon="inline-start" />
      )}
      <span className="sr-only">Urgence : </span>
      {LIBELLES_URGENCE[urgence]}
    </Badge>
  );
}

const CLASSES_STATUT: Record<StatutDossier, string> = {
  pre_dossier: 'bg-info text-info-foreground',
  actif: 'bg-succes text-succes-foreground',
  en_attente: 'bg-avertissement text-avertissement-foreground',
  clos: 'bg-secondary text-secondary-foreground',
  archive: 'border-border text-muted-foreground bg-transparent',
  refuse: 'bg-destructive/10 text-destructive dark:bg-destructive/20',
};

/** Statut d'un dossier (libellés de `@diane/shared`). */
export function BadgeStatutDossier({ statut, className }: { statut: StatutDossier; className?: string }) {
  return (
    <Badge className={cn(CLASSES_STATUT[statut], className)}>
      <span className="sr-only">Statut : </span>
      {LIBELLES_STATUT_DOSSIER[statut]}
    </Badge>
  );
}

/** Rôle d'un utilisateur. */
export function BadgeRole({ role, className }: { role: Role; className?: string }) {
  return (
    <Badge variant={role === 'superadmin' ? 'default' : 'secondary'} className={className}>
      {LIBELLES_ROLE[role]}
    </Badge>
  );
}
