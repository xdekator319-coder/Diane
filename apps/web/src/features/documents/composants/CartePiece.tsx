'use client';

import {
  LIBELLES_CATEGORIE_DOCUMENT,
  LIBELLES_TYPE_FICHIER,
  descriptionPiece,
  estMimeAutorise,
  motifRefusPiece,
  type DocumentDossierAvecId,
  type TypeMimeAutorise,
} from '@diane/shared';
import {
  CheckIcon,
  DownloadIcon,
  EyeIcon,
  FileIcon,
  FileImageIcon,
  FileTextIcon,
  GlobeIcon,
  LockIcon,
  MoreVerticalIcon,
  PencilIcon,
  RotateCcwIcon,
  Trash2Icon,
  UploadIcon,
  XIcon,
} from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { formaterDate } from '@/lib/dates';

import type { EtatEcheance } from '../logique/echeances';
import { estAValider, typeApercu, type EtatFichier } from '../logique/etats';
import { formaterTaille } from '../logique/validation';
import { BadgeEcheance, BadgeEtatFichier, BadgeStatutPiece } from './Badges';

export type ActionPiece =
  | 'consulter'
  | 'telecharger'
  | 'modifier'
  | 'valider'
  | 'refuser'
  | 'televerser'
  | 'supprimerFichier'
  | 'relancerEnvoi'
  | 'annulerEnvoi';

export interface CartePieceProps {
  piece: DocumentDossierAvecId;
  etatFichier: EtatFichier;
  echeance: EtatEcheance;
  /** Message de la dernière tentative d'envoi échouée (file locale). */
  erreurEnvoi: string | null;
  /** L'acteur peut écrire dans la classe de sensibilité de cette pièce. */
  peutEcrire: boolean;
  enLigne: boolean;
  surAction: (action: ActionPiece, piece: DocumentDossierAvecId) => void;
}

function IconeFichier({ mime }: { mime: string | undefined }) {
  const Icone = mime?.startsWith('image/')
    ? FileImageIcon
    : mime === 'application/pdf'
      ? FileTextIcon
      : FileIcon;
  return <Icone aria-hidden className="mt-0.5 size-5 shrink-0 text-muted-foreground" />;
}

/** Une pièce dans la liste : nom, badges (statut, échéance, état du fichier), actions permises. */
export function CartePiece({
  piece,
  etatFichier,
  echeance,
  erreurEnvoi,
  peutEcrire,
  enLigne,
  surAction,
}: CartePieceProps) {
  const f = piece.fichier;
  const description = descriptionPiece(piece);
  const motifRefus = motifRefusPiece(piece);
  const fichierPresent = etatFichier === 'present';
  const aValider = estAValider(piece);
  const libelleType =
    f?.mime && estMimeAutorise(f.mime) ? LIBELLES_TYPE_FICHIER[f.mime as TypeMimeAutorise] : null;
  const apercu = typeApercu(f?.mime);
  const envoiLocal = etatFichier === 'en_file' || etatFichier === 'echec' || etatFichier === 'envoi';

  const actionsPrincipales = [
    fichierPresent &&
      enLigne && {
        cle: 'consulter' as const,
        libelle: apercu ? 'Consulter' : 'Détails',
        Icone: EyeIcon,
        variante: 'outline' as const,
      },
    aValider &&
      peutEcrire && {
        cle: 'valider' as const,
        libelle: 'Valider',
        Icone: CheckIcon,
        variante: 'default' as const,
      },
    aValider &&
      peutEcrire && {
        cle: 'refuser' as const,
        libelle: 'Refuser',
        Icone: XIcon,
        variante: 'destructive' as const,
      },
    (etatFichier === 'attendu' || etatFichier === 'absent') &&
      peutEcrire && {
        cle: 'televerser' as const,
        libelle: 'Téléverser le fichier',
        Icone: UploadIcon,
        variante: 'outline' as const,
      },
    etatFichier === 'echec' &&
      enLigne && {
        cle: 'relancerEnvoi' as const,
        libelle: 'Relancer l’envoi',
        Icone: RotateCcwIcon,
        variante: 'outline' as const,
      },
  ].filter((a) => a !== false);

  const menu = [
    fichierPresent && enLigne && { cle: 'telecharger' as const, libelle: 'Télécharger', Icone: DownloadIcon },
    peutEcrire && { cle: 'modifier' as const, libelle: 'Renommer ou reclasser…', Icone: PencilIcon },
    // Les décisions courantes (pièce à valider) sont des boutons visibles ; le menu couvre les retours en arrière.
    peutEcrire &&
      fichierPresent &&
      piece.statut === 'refuse' && { cle: 'valider' as const, libelle: 'Valider', Icone: CheckIcon },
    peutEcrire &&
      fichierPresent &&
      piece.statut === 'valide' && { cle: 'refuser' as const, libelle: 'Refuser…', Icone: XIcon },
    peutEcrire &&
      fichierPresent &&
      piece.statut !== 'valide' && {
        cle: 'televerser' as const,
        libelle: 'Remplacer le fichier…',
        Icone: UploadIcon,
      },
    envoiLocal &&
      etatFichier !== 'envoi' && {
        cle: 'annulerEnvoi' as const,
        libelle: 'Annuler l’envoi en attente',
        Icone: XIcon,
      },
  ].filter((a) => a !== false);
  const suppression = peutEcrire && fichierPresent && enLigne;

  return (
    <li className="rounded-lg border bg-card p-3 sm:p-4">
      <div className="flex items-start gap-3">
        <IconeFichier mime={f?.mime} />
        <div className="min-w-0 flex-1 space-y-1.5">
          <p className="font-medium break-words">{piece.nom}</p>
          <div className="flex flex-wrap gap-1.5">
            <BadgeStatutPiece statut={piece.statut} aValider={aValider} />
            <BadgeEcheance etat={echeance} />
            <BadgeEtatFichier etat={etatFichier} />
            {piece.sensibilite === 'sensible' && (
              <Badge variant="outline">
                <LockIcon aria-hidden data-icon="inline-start" />
                Sensible
              </Badge>
            )}
            {piece.visiblePortail && (
              <Badge variant="outline">
                <GlobeIcon aria-hidden data-icon="inline-start" />
                Visible sur le portail
              </Badge>
            )}
            {piece.origine === 'portail' && <Badge variant="secondary">Déposée par la personne</Badge>}
          </div>
          <p className="text-xs text-muted-foreground">
            {[
              LIBELLES_CATEGORIE_DOCUMENT[piece.categorie],
              libelleType,
              f ? formaterTaille(f.taille) : null,
              f ? `déposée le ${formaterDate(f.televerseLe)}` : null,
              piece.dateExpiration ? `expire le ${formaterDate(piece.dateExpiration)}` : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
          {description && <p className="line-clamp-3 text-sm whitespace-pre-line">{description}</p>}
          {motifRefus && (
            <p className="text-sm whitespace-pre-line text-destructive">
              <span className="font-medium">Motif du refus :</span> {motifRefus}
            </p>
          )}
          {etatFichier === 'echec' && erreurEnvoi && (
            <p className="text-sm text-destructive">{erreurEnvoi}</p>
          )}
        </div>
        {(menu.length > 0 || suppression) && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-lg" className="-mt-1 -mr-1 shrink-0">
                <MoreVerticalIcon aria-hidden />
                <span className="sr-only">Actions pour « {piece.nom} »</span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {menu.map((a) => (
                <DropdownMenuItem key={a.cle} onSelect={() => surAction(a.cle, piece)}>
                  <a.Icone aria-hidden />
                  {a.libelle}
                </DropdownMenuItem>
              ))}
              {suppression && (
                <>
                  {menu.length > 0 && <DropdownMenuSeparator />}
                  <DropdownMenuItem
                    variant="destructive"
                    onSelect={() => surAction('supprimerFichier', piece)}
                  >
                    <Trash2Icon aria-hidden />
                    Supprimer le fichier…
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      {actionsPrincipales.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2 sm:pl-8">
          {actionsPrincipales.map((a) => (
            <Button
              key={a.cle}
              type="button"
              variant={a.variante}
              className="min-h-11 md:min-h-8"
              onClick={() => surAction(a.cle, piece)}
            >
              <a.Icone aria-hidden data-icon="inline-start" />
              {a.libelle}
            </Button>
          ))}
        </div>
      )}
    </li>
  );
}
