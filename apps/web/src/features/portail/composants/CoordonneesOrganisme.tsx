import type { ConfigOrganisme } from '@diane/shared';
import { MailIcon, MapPinIcon, PhoneIcon } from 'lucide-react';

import { lienTelephone } from '@/lib/telephone';
import { cn } from '@/lib/utils';

/** Comment joindre l'organisme (téléphone, courriel, adresse), avec des liens directs. */
export function CoordonneesOrganisme({
  organisme,
  className,
}: {
  organisme: Pick<ConfigOrganisme, 'nom' | 'telephone' | 'courriel' | 'adresse'>;
  className?: string;
}) {
  const { nom, telephone, courriel, adresse } = organisme;
  if (!telephone && !courriel && !adresse) {
    return <p className={cn('text-base', className)}>Présentez-vous à l’accueil de {nom}.</p>;
  }
  const lien =
    'flex min-h-12 items-center gap-3 rounded-lg border bg-background px-3 py-2 text-base hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring';
  return (
    <ul className={cn('grid gap-2', className)} aria-label={`Coordonnées de ${nom}`}>
      {telephone && (
        <li>
          <a href={lienTelephone(telephone) ?? undefined} className={lien}>
            <PhoneIcon className="size-5 shrink-0" aria-hidden />
            <span>
              Appeler le <strong>{telephone}</strong>
            </span>
          </a>
        </li>
      )}
      {courriel && (
        <li>
          <a href={`mailto:${courriel}`} className={lien}>
            <MailIcon className="size-5 shrink-0" aria-hidden />
            <span className="break-all">{courriel}</span>
          </a>
        </li>
      )}
      {adresse && (
        <li className="flex min-h-12 items-center gap-3 px-3 py-2 text-base">
          <MapPinIcon className="size-5 shrink-0" aria-hidden />
          <span>{adresse}</span>
        </li>
      )}
    </ul>
  );
}
