import { LIBELLES_STATUT_CONSENTEMENT, type Dossier } from '@diane/shared';
import { ShieldAlertIcon, ShieldCheckIcon, ShieldOffIcon, ShieldQuestionIcon } from 'lucide-react';

import { dateCivileAujourdhui } from '@/lib/dates';
import { cn } from '@/lib/utils';

import { statutConsentementAffiche } from './planRequete';

const ICONES = {
  valide: ShieldCheckIcon,
  absent: ShieldQuestionIcon,
  retire: ShieldOffIcon,
  expire: ShieldAlertIcon,
} as const;

/** Indicateur du consentement (icône + libellé : l'information ne repose pas sur la couleur). */
export function IndicateurConsentement({
  consentement,
  className,
}: {
  consentement: Dossier['consentement'] | undefined;
  className?: string;
}) {
  const statut = statutConsentementAffiche(consentement, dateCivileAujourdhui());
  const Icone = ICONES[statut];
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 text-sm',
        statut === 'valide' ? 'text-foreground' : 'text-muted-foreground',
        className,
      )}
    >
      <Icone aria-hidden className="size-4 shrink-0" />
      <span className="sr-only">Consentement : </span>
      {LIBELLES_STATUT_CONSENTEMENT[statut]}
    </span>
  );
}
