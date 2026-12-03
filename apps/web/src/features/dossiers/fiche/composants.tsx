'use client';

import {
  LIBELLES_STATUT_CONSENTEMENT,
  type ConsentementResume,
  type StatutConsentement,
} from '@diane/shared';
import {
  CloudUploadIcon,
  LockIcon,
  PhoneIcon,
  ShieldCheckIcon,
  ShieldOffIcon,
  ShieldQuestionIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';

import { AccesRefuse, Chargement } from '@/components/commun';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { dateCivileAujourdhui, formaterDate } from '@/lib/dates';
import type { EtatCollection } from '@/lib/firestore';
import { lienTelephone } from '@/lib/telephone';
import { cn } from '@/lib/utils';

import { statutConsentementEffectif } from './logique';

/** Section d'onglet : carte avec titre `h2`, description et actions. */
export function Section({
  titre,
  description,
  actions,
  children,
  className,
  id,
}: {
  titre: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  id?: string;
}) {
  return (
    <Card
      className={className}
      aria-labelledby={id ? `${id}-titre` : undefined}
      role={id ? 'region' : undefined}
    >
      <CardHeader>
        <CardTitle>
          <h2 id={id ? `${id}-titre` : undefined} className="text-base font-semibold">
            {titre}
          </h2>
        </CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
        {actions && <CardAction className="flex flex-wrap gap-2">{actions}</CardAction>}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

/** Indique que des écritures locales attendent la synchronisation (hors-ligne ou réseau lent). */
export function IndicateurAttente({ actif, className }: { actif: boolean; className?: string }) {
  return (
    <span role="status" aria-live="polite" className={className}>
      {actif && (
        <Badge variant="outline" className="gap-1">
          <CloudUploadIcon aria-hidden />
          En attente de synchronisation
        </Badge>
      )}
    </span>
  );
}

/** Liste de définitions (libellé / valeur), sur deux colonnes à partir de la tablette. */
export function ListeInfos({ children, className }: { children: ReactNode; className?: string }) {
  return <dl className={cn('grid gap-x-6 gap-y-3 sm:grid-cols-2', className)}>{children}</dl>;
}

/** Ligne de `ListeInfos` ; « Non renseigné » si la valeur est vide. */
export function Info({
  libelle,
  children,
  large,
}: {
  libelle: string;
  children?: ReactNode;
  large?: boolean;
}) {
  const vide = children === undefined || children === null || children === '' || children === false;
  return (
    <div className={cn('flex min-w-0 flex-col gap-0.5', large && 'sm:col-span-2')}>
      <dt className="text-muted-foreground text-xs font-medium">{libelle}</dt>
      <dd className="text-sm break-words">
        {vide ? <span className="text-muted-foreground italic">Non renseigné</span> : children}
      </dd>
    </div>
  );
}

const ICONES_CONSENTEMENT: Record<StatutConsentement, typeof ShieldCheckIcon> = {
  valide: ShieldCheckIcon,
  absent: ShieldQuestionIcon,
  expire: ShieldOffIcon,
  retire: ShieldOffIcon,
};

/** État effectif du consentement (un consentement valide dont la date est passée est « expiré »). */
export function BadgeConsentement({
  resume,
  className,
}: {
  resume: ConsentementResume | null | undefined;
  className?: string;
}) {
  const statut = statutConsentementEffectif(resume, dateCivileAujourdhui());
  const Icone = ICONES_CONSENTEMENT[statut];
  return (
    <Badge
      variant={statut === 'valide' ? 'secondary' : 'outline'}
      className={cn(
        statut === 'retire' || statut === 'expire' ? 'border-destructive text-destructive' : '',
        className,
      )}
      title={
        statut === 'valide' && resume?.expireLe
          ? `Valide jusqu’au ${formaterDate(resume.expireLe)}`
          : undefined
      }
    >
      <Icone aria-hidden />
      <span className="sr-only">Consentement : </span>
      {statut === 'valide'
        ? 'Consentement valide'
        : `Consentement ${LIBELLES_STATUT_CONSENTEMENT[statut].toLowerCase()}`}
    </Badge>
  );
}

/** Lien d'appel direct `tel:` (zone tactile ≥ 44 px). */
export function LienTelephone({
  numero,
  libelle,
  className,
}: {
  numero: string;
  libelle?: string;
  className?: string;
}) {
  const cible = lienTelephone(numero);
  if (!cible) return <span className={className}>{numero}</span>;
  return (
    <a
      href={cible}
      className={cn(
        'text-primary inline-flex min-h-11 items-center gap-2 font-medium underline-offset-4 hover:underline md:min-h-8',
        className,
      )}
      aria-label={libelle ? `Appeler ${libelle} au ${numero}` : `Appeler le ${numero}`}
    >
      <PhoneIcon aria-hidden className="size-4" />
      {numero}
    </a>
  );
}

/** Bandeau « dossier figé » (clos, archivé ou refusé). */
export function BandeauFige({ children }: { children?: ReactNode }) {
  return (
    <div className="bg-muted text-muted-foreground flex items-start gap-2 rounded-lg border p-3 text-sm">
      <LockIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
      <p>{children ?? 'Ce dossier n’est plus actif : rouvrez-le (onglet Clôture) pour le modifier.'}</p>
    </div>
  );
}

/** États de chargement / erreur d'une liste de sous-collection. */
export function EtatListe<T>({
  etat,
  vide,
  children,
}: {
  etat: EtatCollection<T>;
  vide: string;
  children: ReactNode;
}) {
  if (etat.chargement) return <Chargement variante="lignes" lignes={2} />;
  if (etat.accesRefuse)
    return <AccesRefuse titre="Accès refusé" description="Cette liste n’est pas accessible." retour={null} />;
  if (etat.erreur) {
    return (
      <Alert variant="destructive">
        <AlertDescription>{etat.erreur.message}</AlertDescription>
      </Alert>
    );
  }
  if (etat.donnees.length === 0) return <p className="text-muted-foreground text-sm">{vide}</p>;
  return <>{children}</>;
}
