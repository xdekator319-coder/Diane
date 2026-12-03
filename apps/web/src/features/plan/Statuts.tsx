'use client';

import {
  LIBELLES_STATUT_ETAPE,
  LIBELLES_STATUT_OBJECTIF,
  STATUTS_ETAPE,
  type StatutEtape,
  type StatutObjectif,
} from '@diane/shared';
import {
  CircleCheckIcon,
  CircleDashedIcon,
  CirclePauseIcon,
  CirclePlayIcon,
  CircleSlashIcon,
  HourglassIcon,
  type LucideIcon,
} from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';

/** Apparence de chaque statut d'étape (couleur + icône : l'information ne repose jamais sur la couleur seule). */
export const APPARENCE_STATUT_ETAPE: Record<StatutEtape, { icone: LucideIcon; classe: string }> = {
  a_planifier: {
    icone: CircleDashedIcon,
    classe:
      'border-slate-300 bg-slate-100 text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100',
  },
  en_cours: {
    icone: CirclePlayIcon,
    classe: 'border-sky-300 bg-sky-100 text-sky-900 dark:border-sky-800 dark:bg-sky-950 dark:text-sky-100',
  },
  en_attente_tiers: {
    icone: HourglassIcon,
    classe:
      'border-amber-300 bg-amber-100 text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100',
  },
  atteint: {
    icone: CircleCheckIcon,
    classe:
      'border-emerald-300 bg-emerald-100 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-100',
  },
  reporte: {
    icone: CirclePauseIcon,
    classe:
      'border-violet-300 bg-violet-100 text-violet-900 dark:border-violet-800 dark:bg-violet-950 dark:text-violet-100',
  },
};

const APPARENCE_STATUT_OBJECTIF: Record<StatutObjectif, { icone: LucideIcon; classe: string }> = {
  actif: APPARENCE_STATUT_ETAPE.en_cours,
  atteint: APPARENCE_STATUT_ETAPE.atteint,
  abandonne: {
    icone: CircleSlashIcon,
    classe:
      'border-slate-300 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300',
  },
};

export function BadgeStatutEtape({ statut }: { statut: StatutEtape }) {
  const { icone: Icone, classe } = APPARENCE_STATUT_ETAPE[statut];
  return (
    <Badge variant="outline" className={classe}>
      <Icone aria-hidden /> {LIBELLES_STATUT_ETAPE[statut]}
    </Badge>
  );
}

export function BadgeStatutObjectif({ statut }: { statut: StatutObjectif }) {
  const { icone: Icone, classe } = APPARENCE_STATUT_OBJECTIF[statut];
  return (
    <Badge variant="outline" className={classe}>
      <Icone aria-hidden /> {LIBELLES_STATUT_OBJECTIF[statut]}
    </Badge>
  );
}

/** Changement de statut d'une étape en un geste (liste déroulante colorée). */
export function SelecteurStatutEtape({
  statut,
  onChange,
  libelle,
}: {
  statut: StatutEtape;
  onChange: (s: StatutEtape) => void;
  /** Nom accessible (ex. « Statut de l'étape Ouvrir un compte »). */
  libelle: string;
}) {
  const { classe } = APPARENCE_STATUT_ETAPE[statut];
  return (
    <Select value={statut} onValueChange={(v) => onChange(v as StatutEtape)}>
      <SelectTrigger
        size="sm"
        aria-label={libelle}
        className={cn('min-h-11 w-full border font-medium sm:w-52 md:min-h-8', classe)}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {STATUTS_ETAPE.map((s) => {
          const { icone: I } = APPARENCE_STATUT_ETAPE[s];
          return (
            <SelectItem key={s} value={s} className="min-h-11 md:min-h-8">
              <I aria-hidden /> {LIBELLES_STATUT_ETAPE[s]}
            </SelectItem>
          );
        })}
      </SelectContent>
    </Select>
  );
}
