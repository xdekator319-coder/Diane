'use client';

import type { DossierAvecId } from '@diane/shared';
import { InfoIcon, TriangleAlertIcon } from 'lucide-react';
import type { ReactNode } from 'react';

import { AccesRefuse } from '@/components/commun';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { useAuth } from '@/lib/auth';

import { FilMessages } from './FilMessages';

/**
 * Onglet « Messages » de la fiche dossier (côté équipe). Indique si la personne verra les messages
 * (accès au portail, module « messagerie » ouvert).
 *
 * `actionsSupplementaires` : point d'extension (ex. Ari) placé à côté du bouton « Envoyer ».
 */
export function OngletMessages({
  dossier,
  actionsSupplementaires,
}: {
  dossier: DossierAvecId;
  actionsSupplementaires?: ReactNode;
}) {
  const { peut, config } = useAuth();
  const messagerieActive = config.portail.modules.messagerie.actif;

  if (!peut('message.lire', { dossier })) {
    return <AccesRefuse description="Vous n’avez pas accès aux messages de ce dossier." retour={null} />;
  }

  const accesPortail = !!dossier.beneficiaireUid;
  return (
    <div className="space-y-4">
      {accesPortail && messagerieActive ? (
        <Alert role="note">
          <InfoIcon aria-hidden />
          <AlertTitle>La personne voit ces messages sur son espace en ligne</AlertTitle>
          <AlertDescription>
            Elle est avertie de chaque nouveau message. N’y écrivez rien que vous ne lui diriez pas
            directement.
          </AlertDescription>
        </Alert>
      ) : (
        <Alert role="note">
          <TriangleAlertIcon aria-hidden />
          <AlertTitle>La personne ne verra pas ces messages pour le moment</AlertTitle>
          <AlertDescription>
            {!accesPortail
              ? 'Elle n’a pas d’accès à l’espace en ligne. Ouvrez-lui un accès depuis la fiche pour qu’elle puisse lire et répondre.'
              : 'La messagerie de l’espace en ligne est désactivée par l’administration.'}{' '}
            Les messages restent enregistrés dans le dossier.
          </AlertDescription>
        </Alert>
      )}
      <FilMessages
        dossier={dossier}
        cote="personnel"
        messagerieActive={messagerieActive}
        // Dossier clos, archivé ou refusé : aucun nouveau message (règles Q-20).
        peutEcrire={
          dossier.statut !== 'clos' &&
          dossier.statut !== 'archive' &&
          dossier.statut !== 'refuse' &&
          peut('message.ecrire', { dossier })
        }
        actionsSupplementaires={actionsSupplementaires}
      />
    </div>
  );
}
