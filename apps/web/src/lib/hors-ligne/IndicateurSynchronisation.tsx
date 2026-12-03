'use client';

import { CloudCheckIcon, CloudOffIcon, RefreshCwIcon } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useEtatSynchronisation } from '@/lib/hors-ligne/reseau';
import { useFileTeleversement } from '@/lib/hors-ligne/file-televersement';
import { cn } from '@/lib/utils';

const LIBELLES = {
  hors_ligne: 'Hors-ligne',
  synchronisation: 'Synchronisation…',
  a_jour: 'À jour',
} as const;

/**
 * Indicateur de la barre supérieure : hors-ligne / synchronisation / à jour.
 * Un clic détaille les écritures et téléversements en attente (avec relance des erreurs).
 */
export function IndicateurSynchronisation({ className }: { className?: string }) {
  const { etat, ecrituresEnAttente, televersementsEnAttente } = useEtatSynchronisation();
  const { elements, erreurs, relancer, retirer, enCours } = useFileTeleversement();
  const Icone =
    etat === 'hors_ligne' ? CloudOffIcon : etat === 'synchronisation' ? RefreshCwIcon : CloudCheckIcon;

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className={cn(
            'min-h-11 gap-2 md:min-h-8',
            etat === 'hors_ligne' &&
              'text-avertissement-foreground bg-avertissement hover:bg-avertissement/80',
            className,
          )}
          aria-label={`État de la synchronisation : ${LIBELLES[etat]}`}
        >
          <Icone aria-hidden className={cn('size-4', etat === 'synchronisation' && 'animate-spin')} />
          <span className="hidden sm:inline">{LIBELLES[etat]}</span>
          {erreurs.length > 0 && (
            <span className="bg-destructive text-primary-foreground rounded-full px-1.5 text-xs">
              {erreurs.length}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80">
        <div className="flex flex-col gap-3 text-sm" aria-live="polite">
          <p className="font-medium">
            {etat === 'hors_ligne'
              ? 'Vous êtes hors-ligne.'
              : etat === 'synchronisation'
                ? 'Synchronisation en cours.'
                : 'Toutes vos modifications sont enregistrées.'}
          </p>
          {etat === 'hors_ligne' && (
            <p className="text-muted-foreground">
              Vos saisies sont conservées sur cet appareil et seront envoyées automatiquement au retour du
              réseau.
            </p>
          )}
          {ecrituresEnAttente && <p>Des modifications attendent d’être envoyées au serveur.</p>}
          {televersementsEnAttente > 0 && (
            <div className="flex flex-col gap-2">
              <p>
                {televersementsEnAttente} fichier{televersementsEnAttente > 1 ? 's' : ''} en attente de
                téléversement (chiffré{televersementsEnAttente > 1 ? 's' : ''} sur l’appareil).
              </p>
              <ul className="flex flex-col gap-2">
                {elements.map((e) => (
                  <li key={e.id} className="rounded-md border p-2">
                    <p className="truncate font-medium">{e.nom}</p>
                    {e.erreur && <p className="text-destructive text-xs">{e.erreur}</p>}
                    {e.erreur && (
                      <div className="mt-2 flex gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => void relancer(e.id)}
                          disabled={enCours}
                        >
                          Réessayer
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => void retirer(e.id)}>
                          Abandonner
                        </Button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
