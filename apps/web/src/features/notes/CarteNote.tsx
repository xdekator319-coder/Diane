'use client';

import { LIBELLES_DOMAINE, LIBELLES_MODALITE_NOTE, type ModaliteNote } from '@diane/shared';
import {
  CircleEllipsisIcon,
  CloudOffIcon,
  CornerDownRightIcon,
  FootprintsIcon,
  HandshakeIcon,
  HouseIcon,
  LockIcon,
  MailIcon,
  MessageCircleIcon,
  PencilIcon,
  PhoneIcon,
  SparklesIcon,
  UsersIcon,
  type LucideIcon,
} from 'lucide-react';
import { useId, useState } from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { formaterDateHeure, formaterHeure, versDate } from '@/lib/dates';
import { cn } from '@/lib/utils';

import { formaterDelaiRestant, type EtatModification, type NoteAvecId } from './logique';

const ICONES_MODALITE: Record<ModaliteNote, LucideIcon> = {
  entretien: MessageCircleIcon,
  appel: PhoneIcon,
  visite_domicile: HouseIcon,
  intervention_rue: FootprintsIcon,
  partenaire: HandshakeIcon,
  courriel: MailIcon,
  accompagnement: UsersIcon,
  autre: CircleEllipsisIcon,
};

/** Au-delà de ce nombre de caractères, le contenu est replié. */
const LONGUEUR_REPLI = 600;

export interface CarteNoteProps {
  note: NoteAvecId;
  /** Écriture locale pas encore confirmée par le serveur. */
  enAttente: boolean;
  /** Noms des membres du cercle (notes confidentielles). */
  nomsCercle: string[];
  /** Fenêtre de modification de l'auteur (null : pas de droit d'écriture). */
  modification: EtatModification | null;
  peutCompleter: boolean;
  surModifier: () => void;
  surCompleter: () => void;
}

/** Entrée du journal : auteur, heure, durée, modalité, thématiques, confidentialité, contenu. */
export function CarteNote({
  note,
  enAttente,
  nomsCercle,
  modification,
  peutCompleter,
  surModifier,
  surCompleter,
}: CarteNoteProps) {
  const idContenu = useId();
  const [deplie, setDeplie] = useState(false);
  const Icone = ICONES_MODALITE[note.modalite];
  const confidentielle = note.confidentialite === 'confidentielle';
  const long = note.contenu.length > LONGUEUR_REPLI;
  const date = versDate(note.date);

  return (
    <article
      aria-label={`${LIBELLES_MODALITE_NOTE[note.modalite]}, ${formaterDateHeure(note.date)}, par ${note.auteurNom}${confidentielle ? ', note confidentielle' : ''}`}
      className={cn(
        'bg-card rounded-lg border p-3 sm:p-4',
        confidentielle &&
          'border-l-4 border-amber-500 bg-amber-50/70 dark:border-amber-600 dark:bg-amber-950/30',
      )}
    >
      <header className="flex flex-wrap items-start gap-x-3 gap-y-1">
        <span
          className={cn(
            'mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full',
            confidentielle ? 'bg-amber-200 text-amber-900 dark:bg-amber-900 dark:text-amber-100' : 'bg-muted',
          )}
          aria-hidden
        >
          <Icone className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">
            {LIBELLES_MODALITE_NOTE[note.modalite]}
            {note.dureeMin !== undefined && (
              <span className="text-muted-foreground font-normal"> · {note.dureeMin} min</span>
            )}
          </p>
          <p className="text-muted-foreground text-xs">
            <time dateTime={date?.toISOString()}>{formaterHeure(note.date)}</time> ·{' '}
            {note.auteurNom || 'Auteur inconnu'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1">
          {confidentielle && (
            <Badge className="bg-amber-600 text-white dark:bg-amber-500 dark:text-amber-950">
              <LockIcon aria-hidden /> Confidentielle
            </Badge>
          )}
          {note.brouillonAri && (
            <Badge variant="outline" title="Rédaction assistée par Ari, relue et validée par l’auteur">
              <SparklesIcon aria-hidden /> Assistée
            </Badge>
          )}
          {enAttente && (
            <Badge variant="secondary">
              <CloudOffIcon aria-hidden /> En attente de synchronisation
            </Badge>
          )}
        </div>
      </header>

      {note.thematiques.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-1" aria-label="Thématiques">
          {note.thematiques.map((t) => (
            <li key={t}>
              <Badge variant="outline">{LIBELLES_DOMAINE[t]}</Badge>
            </li>
          ))}
        </ul>
      )}

      {confidentielle && (
        <p className="mt-2 text-xs text-amber-900 dark:text-amber-200">
          <span className="font-medium">Cercle : </span>
          {nomsCercle.length > 0 ? nomsCercle.join(', ') : 'auteur seul'}
        </p>
      )}

      <div
        id={idContenu}
        className={cn(
          'mt-3 text-sm leading-relaxed break-words whitespace-pre-wrap',
          long && !deplie && 'line-clamp-6',
        )}
      >
        {note.contenu}
      </div>

      {(long || modification?.modifiable || peutCompleter) && (
        <footer className="mt-2 flex flex-wrap items-center gap-2">
          {long && (
            <Button
              type="button"
              variant="link"
              size="sm"
              className="h-auto min-h-11 px-0 md:min-h-8"
              aria-expanded={deplie}
              aria-controls={idContenu}
              onClick={() => setDeplie((d) => !d)}
            >
              {deplie ? 'Afficher moins' : 'Afficher la suite'}
            </Button>
          )}
          <span className="flex-1" />
          {modification?.modifiable ? (
            <>
              <span className="text-muted-foreground text-xs">
                Modifiable encore {formaterDelaiRestant(modification.resteMs)}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="min-h-11 md:min-h-8"
                onClick={surModifier}
              >
                <PencilIcon aria-hidden /> Modifier
              </Button>
            </>
          ) : (
            peutCompleter && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="min-h-11 md:min-h-8"
                onClick={surCompleter}
              >
                <CornerDownRightIcon aria-hidden /> Ajouter un complément
              </Button>
            )
          )}
        </footer>
      )}
    </article>
  );
}
