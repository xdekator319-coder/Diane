'use client';

import {
  LIBELLES_DOMAINE,
  LIBELLES_HORIZON_OBJECTIF,
  LIBELLES_STATUT_OBJECTIF,
  LIBELLES_TYPE_RESPONSABLE_ETAPE,
  STATUTS_OBJECTIF,
  type StatutEtape,
  type StatutObjectif,
} from '@diane/shared';
import {
  ArrowDownIcon,
  ArrowUpIcon,
  CalendarIcon,
  EllipsisVerticalIcon,
  EyeIcon,
  PackageIcon,
  PencilIcon,
  PlusIcon,
  Trash2Icon,
  TriangleAlertIcon,
  UserIcon,
} from 'lucide-react';
import { useId } from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Progress } from '@/components/ui/progress';
import { formaterDate } from '@/lib/dates';
import { cn } from '@/lib/utils';

import { avancementObjectif, estEnRetard, type EtapeAvecId, type ObjectifAvecId } from './logique';
import { BadgeStatutEtape, BadgeStatutObjectif, SelecteurStatutEtape } from './Statuts';

export interface ActionsObjectif {
  modifierObjectif: () => void;
  changerStatutObjectif: (s: StatutObjectif) => void;
  deplacerObjectif: (sens: -1 | 1) => void;
  supprimerObjectif: () => void;
  ajouterEtape: () => void;
  modifierEtape: (e: EtapeAvecId) => void;
  changerStatutEtape: (e: EtapeAvecId, s: StatutEtape) => void;
  deplacerEtape: (e: EtapeAvecId, sens: -1 | 1) => void;
  supprimerEtape: (e: EtapeAvecId) => void;
}

export interface CarteObjectifProps {
  objectif: ObjectifAvecId;
  /** Étapes de l'objectif, triées. */
  etapes: EtapeAvecId[];
  aujourdhui: string;
  premier: boolean;
  dernier: boolean;
  /** Absent : lecture seule. */
  actions?: ActionsObjectif;
}

/** Objectif, avancement et étapes actionnables. */
export function CarteObjectif({
  objectif,
  etapes,
  aujourdhui,
  premier,
  dernier,
  actions,
}: CarteObjectifProps) {
  const idTitre = useId();
  const avancement = avancementObjectif(objectif, etapes, aujourdhui);
  const abandonne = objectif.statut === 'abandonne';

  return (
    <article
      aria-labelledby={idTitre}
      className={cn('bg-card rounded-lg border p-3 sm:p-4', abandonne && 'opacity-75')}
    >
      <header className="flex items-start gap-2">
        <div className="min-w-0 flex-1 space-y-1.5">
          <h3 id={idTitre} className={cn('font-semibold', abandonne && 'line-through')}>
            {objectif.titre}
          </h3>
          <div className="flex flex-wrap gap-1">
            <BadgeStatutObjectif statut={objectif.statut} />
            <Badge variant="outline">{LIBELLES_DOMAINE[objectif.domaine]}</Badge>
            <Badge variant="outline">{LIBELLES_HORIZON_OBJECTIF[objectif.horizon]}</Badge>
            {objectif.partageBeneficiaire && (
              <Badge variant="secondary" title="Visible sur le portail de la personne accompagnée">
                <EyeIcon aria-hidden /> Partagé avec la personne
              </Badge>
            )}
          </div>
        </div>
        {actions && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="size-11 md:size-8"
                aria-label={`Actions sur l’objectif ${objectif.titre}`}
              >
                <EllipsisVerticalIcon aria-hidden />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuItem onSelect={actions.modifierObjectif}>
                <PencilIcon aria-hidden /> Modifier
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuLabel>Statut</DropdownMenuLabel>
              <DropdownMenuRadioGroup
                value={objectif.statut}
                onValueChange={(v) => actions.changerStatutObjectif(v as StatutObjectif)}
              >
                {STATUTS_OBJECTIF.map((s) => (
                  <DropdownMenuRadioItem key={s} value={s}>
                    {LIBELLES_STATUT_OBJECTIF[s]}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
              <DropdownMenuSeparator />
              <DropdownMenuItem disabled={premier} onSelect={() => actions.deplacerObjectif(-1)}>
                <ArrowUpIcon aria-hidden /> Monter
              </DropdownMenuItem>
              <DropdownMenuItem disabled={dernier} onSelect={() => actions.deplacerObjectif(1)}>
                <ArrowDownIcon aria-hidden /> Descendre
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onSelect={actions.supprimerObjectif}>
                <Trash2Icon aria-hidden /> Supprimer
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </header>

      {objectif.description && (
        <p className="text-muted-foreground mt-2 text-sm whitespace-pre-wrap">{objectif.description}</p>
      )}

      <div className="mt-3 space-y-1">
        <div className="flex items-center justify-between text-xs">
          <span>
            {avancement.total === 0
              ? 'Aucune étape'
              : `${avancement.atteintes} étape${avancement.atteintes > 1 ? 's' : ''} atteinte${avancement.atteintes > 1 ? 's' : ''} sur ${avancement.total}`}
          </span>
          <span className="font-medium">{avancement.pourcentage} %</span>
        </div>
        <Progress
          value={avancement.pourcentage}
          aria-label={`Avancement de l’objectif ${objectif.titre}`}
          aria-valuetext={`${avancement.pourcentage} %`}
          className="h-2"
        />
        {avancement.enRetard > 0 && (
          <p className="text-destructive flex items-center gap-1 text-xs font-medium">
            <TriangleAlertIcon aria-hidden className="size-3.5" />
            {avancement.enRetard} étape{avancement.enRetard > 1 ? 's' : ''} en retard
          </p>
        )}
      </div>

      {etapes.length > 0 && (
        <ol className="mt-3 space-y-2" aria-label={`Étapes de l’objectif ${objectif.titre}`}>
          {etapes.map((e, i) => (
            <LigneEtape
              key={e.id}
              etape={e}
              enRetard={estEnRetard(e, aujourdhui)}
              premiere={i === 0}
              derniere={i === etapes.length - 1}
              actions={actions}
            />
          ))}
        </ol>
      )}

      {actions && !abandonne && (
        <Button
          variant="outline"
          size="sm"
          className="mt-3 min-h-11 md:min-h-8"
          onClick={actions.ajouterEtape}
        >
          <PlusIcon aria-hidden /> Ajouter une étape
        </Button>
      )}
    </article>
  );
}

function LigneEtape({
  etape,
  enRetard,
  premiere,
  derniere,
  actions,
}: {
  etape: EtapeAvecId;
  enRetard: boolean;
  premiere: boolean;
  derniere: boolean;
  actions?: ActionsObjectif;
}) {
  const responsable =
    etape.responsableType === 'beneficiaire'
      ? LIBELLES_TYPE_RESPONSABLE_ETAPE.beneficiaire
      : etape.responsableNom
        ? `${etape.responsableNom} (${LIBELLES_TYPE_RESPONSABLE_ETAPE[etape.responsableType]})`
        : LIBELLES_TYPE_RESPONSABLE_ETAPE[etape.responsableType];

  return (
    <li
      className={cn(
        'rounded-md border p-2.5',
        enRetard ? 'border-destructive/60 bg-destructive/5' : 'bg-muted/30',
        etape.statut === 'atteint' && 'opacity-80',
      )}
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
        <div className="min-w-0 flex-1 space-y-1">
          <p className={cn('text-sm font-medium', etape.statut === 'atteint' && 'line-through')}>
            {etape.titre}
          </p>
          <p className="text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
            <span className="inline-flex items-center gap-1">
              <UserIcon aria-hidden className="size-3.5" /> {responsable}
            </span>
            {etape.echeance && (
              <span
                className={cn('inline-flex items-center gap-1', enRetard && 'text-destructive font-semibold')}
              >
                {enRetard ? (
                  <TriangleAlertIcon aria-hidden className="size-3.5" />
                ) : (
                  <CalendarIcon aria-hidden className="size-3.5" />
                )}
                {enRetard ? 'En retard — échéance du ' : 'Échéance : '}
                <time dateTime={etape.echeance}>{formaterDate(etape.echeance)}</time>
              </span>
            )}
            {etape.partageBeneficiaire && (
              <span className="inline-flex items-center gap-1">
                <EyeIcon aria-hidden className="size-3.5" /> Partagée
              </span>
            )}
          </p>
          {etape.description && <p className="text-sm whitespace-pre-wrap">{etape.description}</p>}
          {etape.ressources && (
            <p className="text-muted-foreground flex items-start gap-1 text-xs">
              <PackageIcon aria-hidden className="mt-0.5 size-3.5 shrink-0" />
              <span>
                <span className="font-medium">Ressources : </span>
                {etape.ressources}
              </span>
            </p>
          )}
        </div>
        <div className="flex items-center gap-1">
          {actions ? (
            <>
              <SelecteurStatutEtape
                statut={etape.statut}
                libelle={`Statut de l’étape ${etape.titre}`}
                onChange={(s) => actions.changerStatutEtape(etape, s)}
              />
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-11 shrink-0 md:size-8"
                    aria-label={`Actions sur l’étape ${etape.titre}`}
                  >
                    <EllipsisVerticalIcon aria-hidden />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onSelect={() => actions.modifierEtape(etape)}>
                    <PencilIcon aria-hidden /> Modifier
                  </DropdownMenuItem>
                  <DropdownMenuItem disabled={premiere} onSelect={() => actions.deplacerEtape(etape, -1)}>
                    <ArrowUpIcon aria-hidden /> Monter
                  </DropdownMenuItem>
                  <DropdownMenuItem disabled={derniere} onSelect={() => actions.deplacerEtape(etape, 1)}>
                    <ArrowDownIcon aria-hidden /> Descendre
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem variant="destructive" onSelect={() => actions.supprimerEtape(etape)}>
                    <Trash2Icon aria-hidden /> Supprimer
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          ) : (
            <BadgeStatutEtape statut={etape.statut} />
          )}
        </div>
      </div>
    </li>
  );
}
