'use client';

import {
  LIBELLES_TYPE_NOTIFICATION,
  TYPES_NOTIFICATION,
  type AvecId,
  type Notification,
  type TypeNotification,
} from '@diane/shared';
import { limit, orderBy, query, where } from 'firebase/firestore';
import {
  BellIcon,
  BellOffIcon,
  CalendarClockIcon,
  CalendarXIcon,
  CheckCheckIcon,
  CheckIcon,
  ClipboardListIcon,
  FileClockIcon,
  FileWarningIcon,
  InboxIcon,
  MailIcon,
  ShieldCheckIcon,
  Trash2Icon,
  UserPlusIcon,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';

import {
  AccesRefuse,
  Chargement,
  DateRelative,
  EnTetePage,
  EtatVide,
  nomMembre,
  useConfirmation,
  useMembresEquipe,
} from '@/components/commun';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { journaliser } from '@/lib/audit';
import { useAuth } from '@/lib/auth';
import { modifierDocument, nouveauLot, refs, useCollection, validerLot } from '@/lib/firestore';
import { cn } from '@/lib/utils';

import {
  enPaquets,
  estLienInterne,
  filtrerNotifications,
  libelleEmetteur,
  trierNotifications,
  type FiltreLecture,
} from '../logique';

/** Nombre maximal de notifications chargées (les plus récentes). */
const LIMITE = 200;
/** Opérations par lot : (mises à jour + 1 entrée d'audit) ≤ 500. */
const TAILLE_PAQUET = 400;

const ICONES: Record<TypeNotification, LucideIcon> = {
  inactivite: FileClockIcon,
  rdv_manque: CalendarXIcon,
  echeance_document: FileWarningIcon,
  pre_dossier: UserPlusIcon,
  message: MailIcon,
  tache: ClipboardListIcon,
  rappel_rdv: CalendarClockIcon,
  consentement: ShieldCheckIcon,
  systeme: BellIcon,
};

type NotificationAvecId = AvecId<Notification>;

/** Marque des notifications comme lues (ou non lues), par paquets, avec une entrée d'audit par paquet. */
function marquer(notifications: readonly NotificationAvecId[], lu: boolean) {
  for (const paquet of enPaquets(notifications, TAILLE_PAQUET)) {
    const lot = nouveauLot();
    for (const n of paquet) modifierDocument(refs.notification(n.id), { lu }, { lot });
    journaliser(
      {
        action: 'modification',
        cible: { type: 'notification', ...(paquet.length === 1 ? { id: paquet[0]!.id } : {}) },
        details: `${paquet.length} notification(s) marquée(s) comme ${lu ? 'lue(s)' : 'non lue(s)'}`,
      },
      lot,
    );
    validerLot(lot, { messageErreur: 'La mise à jour des notifications a échoué.' });
  }
}

function supprimer(n: NotificationAvecId) {
  const lot = nouveauLot();
  lot.delete(refs.notification(n.id));
  journaliser(
    {
      action: 'suppression',
      cible: { type: 'notification', id: n.id, ...(n.dossierId ? { dossierId: n.dossierId } : {}) },
      details: `Notification « ${n.type} » supprimée`,
    },
    lot,
  );
  validerLot(lot, { messageErreur: 'La notification n’a pas pu être supprimée.' });
}

/** Centre de notifications : notifications du destinataire connecté (non lues d'abord). */
export default function NotificationsPage() {
  const { acteur } = useAuth();
  const confirmer = useConfirmation();
  const uid = acteur?.uid ?? null;
  const [type, setType] = useState<TypeNotification | 'tous'>('tous');
  const [lecture, setLecture] = useState<FiltreLecture>('toutes');
  // S-06 : émetteur affiché (nom du membre ; « Système » pour les notifications de l'API).
  const { parUid } = useMembresEquipe();
  const emetteur = (id: string | undefined, typeNotification?: TypeNotification) =>
    libelleEmetteur(
      id,
      uid,
      (u) => {
        const m = parUid.get(u);
        return m ? nomMembre(m) : null;
      },
      typeNotification,
    );

  // Contrat de requêtes : filtre `destinataireId == uid` obligatoire.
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
  const { donnees, chargement, erreur, accesRefuse } = useCollection(requete);

  const triees = useMemo(() => trierNotifications(donnees), [donnees]);
  const affichees = useMemo(() => filtrerNotifications(triees, { type, lecture }), [triees, type, lecture]);
  const nonLues = useMemo(() => donnees.filter((n) => !n.lu), [donnees]);
  const typesPresents = useMemo(() => new Set(donnees.map((n) => n.type)), [donnees]);

  const toutMarquer = () => {
    if (nonLues.length === 0) return;
    marquer(nonLues, true);
    toast.success(
      nonLues.length > 1
        ? `${nonLues.length} notifications marquées comme lues`
        : 'Notification marquée comme lue',
    );
  };

  const demanderSuppression = async (n: NotificationAvecId) => {
    const ok = await confirmer({
      titre: 'Supprimer cette notification ?',
      description: 'Elle disparaîtra définitivement de votre centre de notifications.',
      libelleConfirmer: 'Supprimer',
      destructif: true,
    });
    if (!ok) return;
    supprimer(n);
    toast.success('Notification supprimée');
  };

  const enTete = (
    <EnTetePage
      titre="Notifications"
      description="Alertes et rappels qui vous sont destinés."
      actions={
        <Button
          className="h-11 md:h-9"
          variant="outline"
          onClick={toutMarquer}
          disabled={nonLues.length === 0}
        >
          <CheckCheckIcon aria-hidden />
          Tout marquer comme lu
        </Button>
      }
    >
      {nonLues.length > 0 && (
        <Badge>
          {nonLues.length} non lue{nonLues.length > 1 ? 's' : ''}
        </Badge>
      )}
    </EnTetePage>
  );

  if (!acteur || chargement) {
    return (
      <>
        {enTete}
        <Chargement variante="lignes" libelle="Chargement des notifications…" />
      </>
    );
  }
  if (accesRefuse) {
    return (
      <>
        {enTete}
        <AccesRefuse description="Vous n’avez pas accès à ces notifications." />
      </>
    );
  }

  return (
    <>
      {enTete}

      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="filtre-type-notification">Type</Label>
          <Select value={type} onValueChange={(v) => setType(v as TypeNotification | 'tous')}>
            <SelectTrigger id="filtre-type-notification" className="h-11 w-full sm:w-64 md:h-9">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="tous">Tous les types</SelectItem>
              {TYPES_NOTIFICATION.filter((t) => typesPresents.has(t) || t === type).map((t) => (
                <SelectItem key={t} value={t}>
                  {LIBELLES_TYPE_NOTIFICATION[t]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <ToggleGroup
          type="single"
          variant="outline"
          spacing={0}
          value={lecture}
          onValueChange={(v) => v && setLecture(v as FiltreLecture)}
          aria-label="Afficher"
        >
          <ToggleGroupItem value="toutes" className="h-11 px-4 md:h-9">
            Toutes
          </ToggleGroupItem>
          <ToggleGroupItem value="non_lues" className="h-11 px-4 md:h-9">
            Non lues
          </ToggleGroupItem>
        </ToggleGroup>
      </div>

      {erreur && (
        <p role="alert" className="text-destructive mb-4 text-sm">
          {erreur.message}
        </p>
      )}

      {affichees.length === 0 ? (
        <EtatVide
          icone={donnees.length === 0 ? BellOffIcon : InboxIcon}
          titre={
            donnees.length === 0 ? 'Aucune notification' : 'Aucune notification ne correspond aux filtres'
          }
          description={
            donnees.length === 0
              ? 'Les rendez-vous manqués, messages, échéances et rappels vous seront signalés ici.'
              : undefined
          }
        />
      ) : (
        <ul className="flex flex-col gap-2" aria-label="Liste des notifications">
          {affichees.map((n) => (
            <ElementNotification
              key={n.id}
              notification={n}
              emetteur={emetteur(n.emetteurId, n.type)}
              surSupprimer={() => void demanderSuppression(n)}
            />
          ))}
        </ul>
      )}

      {donnees.length >= LIMITE && (
        <p className="text-muted-foreground mt-4 text-sm">
          Seules les {LIMITE} notifications les plus récentes sont affichées. Supprimez les plus anciennes
          pour voir les suivantes.
        </p>
      )}
    </>
  );
}

function ElementNotification({
  notification: n,
  emetteur,
  surSupprimer,
}: {
  notification: NotificationAvecId;
  emetteur: string;
  surSupprimer: () => void;
}) {
  const Icone = ICONES[n.type];
  const lien = estLienInterne(n.lien) ? n.lien : null;
  const idTitre = `notification-${n.id}`;

  return (
    <li
      aria-labelledby={idTitre}
      className={cn(
        'bg-card flex flex-col gap-3 rounded-lg border p-3 sm:flex-row sm:items-start',
        !n.lu && 'border-primary/40 bg-primary/5',
      )}
    >
      <Icone
        aria-hidden
        className={cn('mt-0.5 size-5 shrink-0', n.lu ? 'text-muted-foreground' : 'text-primary')}
      />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <p id={idTitre} className={cn('break-words', !n.lu && 'font-semibold')}>
            {!n.lu && <span className="sr-only">Non lue : </span>}
            {n.titre}
          </p>
          {!n.lu && (
            <Badge aria-hidden variant="default">
              Nouveau
            </Badge>
          )}
        </div>
        {n.corps && (
          <p className="text-muted-foreground text-sm break-words whitespace-pre-line">{n.corps}</p>
        )}
        <p className="text-muted-foreground text-xs">
          {LIBELLES_TYPE_NOTIFICATION[n.type]} · De : {emetteur} · <DateRelative valeur={n.creeLe} />
        </p>
      </div>
      <div className="flex flex-wrap gap-2 sm:justify-end">
        {lien && (
          <Button asChild size="sm" className="h-11 md:h-8">
            <Link href={lien} onClick={() => !n.lu && marquer([n], true)}>
              Ouvrir
            </Link>
          </Button>
        )}
        <Button
          size="sm"
          variant="outline"
          className="h-11 md:h-8"
          onClick={() => marquer([n], !n.lu)}
          aria-label={n.lu ? `Marquer « ${n.titre} » comme non lue` : `Marquer « ${n.titre} » comme lue`}
        >
          {n.lu ? <BellIcon aria-hidden /> : <CheckIcon aria-hidden />}
          <span>{n.lu ? 'Non lue' : 'Lue'}</span>
        </Button>
        <Button
          size="sm"
          variant="ghost"
          className="text-destructive h-11 md:h-8"
          onClick={surSupprimer}
          aria-label={`Supprimer « ${n.titre} »`}
        >
          <Trash2Icon aria-hidden />
          <span className="sm:sr-only">Supprimer</span>
        </Button>
      </div>
    </li>
  );
}
