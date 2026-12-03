import { LIBELLES_STATUT_DOCUMENT, type StatutDocument } from '@diane/shared';
import {
  AlertTriangleIcon,
  CheckCircle2Icon,
  CircleDashedIcon,
  CloudOffIcon,
  FileWarningIcon,
  HourglassIcon,
  LoaderIcon,
  XCircleIcon,
} from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

import { libelleEcheance, type EtatEcheance } from '../logique/echeances';
import type { EtatFichier } from '../logique/etats';

const CLASSES_STATUT: Record<StatutDocument, string> = {
  demande: 'bg-info text-info-foreground',
  depose: 'bg-avertissement text-avertissement-foreground',
  valide: 'bg-succes text-succes-foreground',
  refuse: 'bg-destructive/10 text-destructive dark:bg-destructive/20',
};

/** Statut d'une pièce ; une pièce déposée avec son fichier s'affiche « À valider ». */
export function BadgeStatutPiece({ statut, aValider }: { statut: StatutDocument; aValider: boolean }) {
  const Icone =
    statut === 'valide'
      ? CheckCircle2Icon
      : statut === 'refuse'
        ? XCircleIcon
        : statut === 'demande'
          ? HourglassIcon
          : null;
  return (
    <Badge className={CLASSES_STATUT[statut]}>
      {Icone && <Icone aria-hidden data-icon="inline-start" />}
      <span className="sr-only">Statut : </span>
      {aValider ? 'À valider' : LIBELLES_STATUT_DOCUMENT[statut]}
    </Badge>
  );
}

/** Badge d'échéance (rien si la pièce n'expire pas bientôt). */
export function BadgeEcheance({ etat, className }: { etat: EtatEcheance; className?: string }) {
  const libelle = libelleEcheance(etat);
  if (!libelle) return null;
  const expiree = etat.type === 'expiree';
  return (
    <Badge
      className={cn(
        expiree
          ? 'bg-destructive text-white dark:bg-destructive'
          : 'bg-avertissement text-avertissement-foreground',
        className,
      )}
    >
      <AlertTriangleIcon aria-hidden data-icon="inline-start" />
      {libelle}
    </Badge>
  );
}

const ETATS_FICHIER: Partial<
  Record<EtatFichier, { libelle: string; Icone: typeof LoaderIcon; classe: string }>
> = {
  envoi: { libelle: 'Envoi en cours…', Icone: LoaderIcon, classe: 'border-border text-foreground' },
  en_file: { libelle: 'En attente d’envoi', Icone: CloudOffIcon, classe: 'border-border text-foreground' },
  echec: {
    libelle: 'Échec de l’envoi',
    Icone: FileWarningIcon,
    classe: 'border-destructive text-destructive',
  },
  attendu: {
    libelle: 'En attente de la personne',
    Icone: CircleDashedIcon,
    classe: 'border-border text-muted-foreground',
  },
  absent: { libelle: 'Aucun fichier', Icone: FileWarningIcon, classe: 'border-border text-muted-foreground' },
};

/** État du fichier quand il n'est pas simplement présent sur le serveur. */
export function BadgeEtatFichier({ etat }: { etat: EtatFichier }) {
  const e = ETATS_FICHIER[etat];
  if (!e) return null;
  return (
    <Badge variant="outline" className={e.classe}>
      <e.Icone
        aria-hidden
        data-icon="inline-start"
        className={etat === 'envoi' ? 'animate-spin' : undefined}
      />
      {e.libelle}
    </Badge>
  );
}
