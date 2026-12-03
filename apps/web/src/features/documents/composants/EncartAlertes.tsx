import type { DocumentDossierAvecId } from '@diane/shared';
import { CalendarClockIcon, FileCheck2Icon } from 'lucide-react';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { formaterDate } from '@/lib/dates';

import type { EtatEcheance } from '../logique/echeances';
import { BadgeEcheance } from './Badges';

/** Encart en tête d'onglet : pièces expirées ou proches de l'échéance. */
export function EncartEcheances({
  alertes,
  surAfficher,
}: {
  alertes: { document: DocumentDossierAvecId; etat: EtatEcheance }[];
  surAfficher: () => void;
}) {
  if (alertes.length === 0) return null;
  const expirees = alertes.filter((a) => a.etat.type === 'expiree').length;
  return (
    <Alert role="status" className="border-avertissement">
      <CalendarClockIcon aria-hidden />
      <AlertTitle>
        {expirees > 0
          ? `${expirees} pièce${expirees > 1 ? 's' : ''} expirée${expirees > 1 ? 's' : ''}`
          : 'Échéances à surveiller'}
        {alertes.length > expirees && expirees > 0 && `, ${alertes.length - expirees} bientôt`}
      </AlertTitle>
      <AlertDescription>
        <ul className="mt-1 space-y-1">
          {alertes.slice(0, 5).map(({ document, etat }) => (
            <li key={document.id} className="flex flex-wrap items-center gap-2">
              <span className="font-medium text-foreground">{document.nom}</span>
              <BadgeEcheance etat={etat} />
              {document.dateExpiration && (
                <span className="text-xs">({formaterDate(document.dateExpiration)})</span>
              )}
            </li>
          ))}
        </ul>
        {alertes.length > 5 && (
          <p className="mt-1">
            … et {alertes.length - 5} autre{alertes.length - 5 > 1 ? 's' : ''}.
          </p>
        )}
        <Button type="button" variant="link" className="mt-1 h-auto p-0" onClick={surAfficher}>
          Trier les pièces par échéance
        </Button>
      </AlertDescription>
    </Alert>
  );
}

/** Encart : pièces déposées (souvent depuis le portail) en attente de validation. */
export function EncartAValider({ nombre, surAfficher }: { nombre: number; surAfficher: () => void }) {
  if (nombre === 0) return null;
  return (
    <Alert role="status">
      <FileCheck2Icon aria-hidden />
      <AlertTitle>
        {nombre} pièce{nombre > 1 ? 's' : ''} à valider
      </AlertTitle>
      <AlertDescription>
        <Button type="button" variant="link" className="h-auto p-0" onClick={surAfficher}>
          Afficher les pièces à valider
        </Button>
      </AlertDescription>
    </Alert>
  );
}
