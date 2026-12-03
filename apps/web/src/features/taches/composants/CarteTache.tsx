'use client';

import { LIBELLES_DOMAINE } from '@diane/shared';
import { CalendarClockIcon, MapPinIcon, UsersIcon } from 'lucide-react';

import { formaterDate, formaterDateHeure } from '@/lib/dates';
import { cn } from '@/lib/utils';

import { estEnRetard, type TacheAvecId } from '../logique';
import { BadgeEnRetard, BadgeStatutTache, BadgeTypeTache } from './BadgesTache';

/** Quand : date-heure de début (missions) ou échéance. */
export function libelleQuand(t: Pick<TacheAvecId, 'debut' | 'echeance'>): string | null {
  if (t.debut) return formaterDateHeure(t.debut);
  if (t.echeance) return `Échéance : ${formaterDate(t.echeance)}`;
  return null;
}

export interface CarteTacheProps {
  tache: TacheAvecId;
  aujourdhui: string;
  /** Masque les assignés (espace bénévole). */
  masquerAssignes?: boolean;
  onOuvrir: (tache: TacheAvecId) => void;
}

/** Carte d'une tâche ou mission (mobile d'abord) ; toute la carte ouvre le détail. */
export function CarteTache({ tache, aujourdhui, masquerAssignes, onOuvrir }: CarteTacheProps) {
  const quand = libelleQuand(tache);
  const retard = estEnRetard(tache, aujourdhui);
  return (
    <li>
      <button
        type="button"
        onClick={() => onOuvrir(tache)}
        className={cn(
          'bg-card hover:bg-muted/50 focus-visible:ring-ring/50 flex w-full flex-col gap-2 rounded-xl border p-4 text-left outline-none focus-visible:ring-3',
          tache.statut === 'annulee' && 'opacity-70',
        )}
      >
        <span className="flex flex-wrap items-center gap-2">
          <BadgeStatutTache statut={tache.statut} />
          <BadgeTypeTache type={tache.type} categorie={tache.categorie} />
          {retard && <BadgeEnRetard />}
        </span>
        <span className="text-base font-medium">{tache.titre}</span>
        <span className="text-muted-foreground flex flex-col gap-1 text-sm">
          {quand && (
            <span className="flex items-center gap-1.5">
              <CalendarClockIcon aria-hidden className="size-4 shrink-0" />
              {quand}
            </span>
          )}
          {tache.lieu && (
            <span className="flex items-center gap-1.5">
              <MapPinIcon aria-hidden className="size-4 shrink-0" />
              {tache.lieu}
            </span>
          )}
          {!masquerAssignes && tache.assigneNoms.length > 0 && (
            <span className="flex items-center gap-1.5">
              <UsersIcon aria-hidden className="size-4 shrink-0" />
              <span className="sr-only">Assignée à : </span>
              {tache.assigneNoms.join(', ')}
            </span>
          )}
          {!masquerAssignes && tache.pole && <span>Pôle : {LIBELLES_DOMAINE[tache.pole]}</span>}
        </span>
      </button>
    </li>
  );
}
