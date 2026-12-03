'use client';

/**
 * Notifications du portail bénéficiaire : liste simple, lecture et « marquer comme lu ».
 *
 * Contrat des règles : requête filtrée sur `destinataireId == uid` ; mise à jour limitée au champ
 * `lu`. Aucune entrée d'audit : les règles n'acceptent pas la cible `notification` côté bénéficiaire
 * (le lot entier serait refusé).
 */
import type { AvecId, Notification } from '@diane/shared';
import { limit, orderBy, query, where } from 'firebase/firestore';
import { BellOffIcon, CheckCheckIcon, CheckIcon } from 'lucide-react';
import Link from 'next/link';
import { useMemo } from 'react';

import { Chargement, DateRelative, EnTetePage, EtatVide } from '@/components/commun';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/auth';
import { modifierDocument, nouveauLot, refs, useCollection, validerLot } from '@/lib/firestore';
import { cn } from '@/lib/utils';

import { trierNotifications } from '../logique';
import { lienPortail } from '../portail';

const LIMITE = 100;

type NotificationAvecId = AvecId<Notification>;

function marquerLues(notifications: readonly NotificationAvecId[]) {
  if (notifications.length === 0) return;
  const lot = nouveauLot();
  for (const n of notifications.slice(0, 450))
    modifierDocument(refs.notification(n.id), { lu: true }, { lot });
  void validerLot(lot, { messageErreur: 'La mise à jour des notifications a échoué.' });
}

export default function NotificationsPortailPage() {
  const { utilisateurFirebase } = useAuth();
  const uid = utilisateurFirebase?.uid ?? null;
  const requete = useMemo(
    () =>
      uid
        ? query(
            refs.notifications(),
            where('destinataireId', '==', uid),
            orderBy('creeLe', 'desc'),
            limit(LIMITE),
          )
        : null,
    [uid],
  );
  const { donnees, chargement, erreur } = useCollection(requete);
  const triees = useMemo(() => trierNotifications(donnees), [donnees]);
  const nonLues = useMemo(() => donnees.filter((n) => !n.lu), [donnees]);

  return (
    <>
      <EnTetePage
        titre="Notifications"
        description="Les nouvelles de votre accompagnement : messages, rendez-vous, documents."
        actions={
          <Button
            variant="outline"
            className="h-12 text-base"
            onClick={() => marquerLues(nonLues)}
            disabled={nonLues.length === 0}
          >
            <CheckCheckIcon aria-hidden />
            Tout marquer comme lu
          </Button>
        }
      />
      {!uid || chargement ? (
        <Chargement variante="lignes" libelle="Chargement des notifications…" />
      ) : erreur ? (
        <Alert variant="destructive">
          <AlertTitle>Vos notifications n’ont pas pu être chargées</AlertTitle>
          <AlertDescription>{erreur.message} Vérifiez votre connexion, puis réessayez.</AlertDescription>
        </Alert>
      ) : triees.length === 0 ? (
        <EtatVide
          icone={BellOffIcon}
          titre="Aucune notification"
          description="Les nouveaux messages, rappels de rendez-vous et demandes de documents apparaîtront ici."
        />
      ) : (
        <ul className="flex flex-col gap-3" aria-label="Liste des notifications">
          {triees.map((n) => (
            <ElementNotification key={n.id} notification={n} />
          ))}
        </ul>
      )}
    </>
  );
}

function ElementNotification({ notification: n }: { notification: NotificationAvecId }) {
  const lien = lienPortail(n.lien);
  const idTitre = `notification-${n.id}`;
  return (
    <li
      aria-labelledby={idTitre}
      className={cn(
        'bg-card flex flex-col gap-3 rounded-lg border p-4 text-base sm:flex-row sm:items-start',
        !n.lu && 'border-primary/40 bg-primary/5',
      )}
    >
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <p id={idTitre} className={cn('break-words', !n.lu && 'font-semibold')}>
            {!n.lu && <span className="sr-only">Nouvelle : </span>}
            {n.titre}
          </p>
          {!n.lu && (
            <Badge aria-hidden variant="default">
              Nouveau
            </Badge>
          )}
        </div>
        {n.corps && <p className="text-muted-foreground break-words whitespace-pre-line">{n.corps}</p>}
        <p className="text-muted-foreground text-sm">
          <DateRelative valeur={n.creeLe} />
        </p>
      </div>
      <div className="flex flex-wrap gap-2 sm:justify-end">
        {lien && (
          <Button asChild className="h-12 text-base">
            <Link href={lien} onClick={() => !n.lu && marquerLues([n])}>
              Ouvrir<span className="sr-only"> : {n.titre}</span>
            </Link>
          </Button>
        )}
        {!n.lu && (
          <Button variant="outline" className="h-12 text-base" onClick={() => marquerLues([n])}>
            <CheckIcon aria-hidden />
            Marquer comme lu<span className="sr-only"> : {n.titre}</span>
          </Button>
        )}
      </div>
    </li>
  );
}
