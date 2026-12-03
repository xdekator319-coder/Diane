import { RESSOURCES_URGENCE } from '@diane/shared';
import { PhoneIcon, SirenIcon } from 'lucide-react';
import { useId } from 'react';

import { cn } from '@/lib/utils';

/**
 * Numéros d'urgence et d'aide, toujours visibles sur l'accueil et rappelés dans la messagerie.
 * Liens `tel:` : un toucher suffit pour appeler depuis un téléphone.
 */
export function RessourcesUrgence({
  titre = 'Besoin d’aide tout de suite ?',
  intro,
  className,
}: {
  titre?: string;
  intro?: string;
  className?: string;
}) {
  const idTitre = useId();
  return (
    <section
      aria-labelledby={idTitre}
      className={cn('rounded-xl border border-destructive/30 bg-destructive/5 p-4 sm:p-5', className)}
    >
      <h2 id={idTitre} className="flex items-center gap-2 text-lg font-semibold">
        <SirenIcon className="size-5 text-destructive" aria-hidden />
        {titre}
      </h2>
      {intro && <p className="mt-1 text-base">{intro}</p>}
      <ul className="mt-3 grid gap-2 sm:grid-cols-2">
        {RESSOURCES_URGENCE.map((r) => (
          <li key={r.numero}>
            <a
              href={`tel:${r.numero}`}
              className="flex min-h-14 items-center gap-3 rounded-lg border bg-background px-3 py-2 hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
            >
              <PhoneIcon className="size-5 shrink-0 text-destructive" aria-hidden />
              <span>
                <span className="block text-lg font-bold">{r.numero}</span>
                <span className="block text-sm text-muted-foreground">{r.libelle}</span>
              </span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
