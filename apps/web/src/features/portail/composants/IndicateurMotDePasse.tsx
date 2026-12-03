import { CheckIcon, XIcon } from 'lucide-react';

import { cn } from '@/lib/utils';

import { evaluerMotDePasse, LIBELLES_CRITERES, type CriteresMotDePasse } from '../logique/motDePasse';
import { BarreProgression } from './BarreProgression';

/** Robustesse du mot de passe et critères à respecter (liste lisible par les lecteurs d'écran). */
export function IndicateurMotDePasse({ motDePasse, id }: { motDePasse: string; id?: string }) {
  const evaluation = evaluerMotDePasse(motDePasse);
  const criteres = Object.keys(LIBELLES_CRITERES) as (keyof CriteresMotDePasse)[];
  return (
    <div id={id} className="space-y-2">
      <div className="flex items-center gap-3">
        <BarreProgression
          valeur={evaluation.niveau * 25}
          libelle="Robustesse du mot de passe"
          texteValeur={evaluation.libelle}
          className="flex-1"
        />
        <span className="min-w-20 text-right text-sm font-medium" aria-hidden>
          {evaluation.libelle}
        </span>
      </div>
      <ul className="grid gap-1 text-sm sm:grid-cols-2">
        {criteres.map((c) => {
          const ok = evaluation.criteres[c];
          return (
            <li
              key={c}
              className={cn('flex items-center gap-1.5', ok ? 'text-foreground' : 'text-muted-foreground')}
            >
              {ok ? (
                <CheckIcon className="size-4 text-green-700 dark:text-green-400" aria-hidden />
              ) : (
                <XIcon className="size-4" aria-hidden />
              )}
              <span>
                {LIBELLES_CRITERES[c]}
                <span className="sr-only">{ok ? ' : respecté' : ' : pas encore respecté'}</span>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
