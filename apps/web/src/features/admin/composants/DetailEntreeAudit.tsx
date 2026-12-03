'use client';

import { LIBELLES_ACTION_AUDIT, LIBELLES_ROLE, type AvecId, type EntreeAudit } from '@diane/shared';
import Link from 'next/link';

import { lienFicheDossier } from '@/components/commun';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { formaterDateHeure, versDate } from '@/lib/dates';

import { horodatageLocal, LIBELLES_SOURCE_AUDIT } from '../logique/audit';

/** Détail d'une entrée du journal (lecture seule : le journal est inaltérable). */
export function DetailEntreeAudit({
  entree,
  nomActeur,
  onFermer,
}: {
  entree: AvecId<EntreeAudit> | null;
  nomActeur: string | null;
  onFermer: () => void;
}) {
  const date = entree ? versDate(entree.date) : null;
  return (
    <Dialog open={entree !== null} onOpenChange={(o) => !o && onFermer()}>
      <DialogContent className="sm:max-w-xl">
        {entree && (
          <>
            <DialogHeader>
              <DialogTitle>{LIBELLES_ACTION_AUDIT[entree.action] ?? entree.action}</DialogTitle>
              <DialogDescription>
                {date ? `${formaterDateHeure(date)} (${horodatageLocal(date)})` : 'Date inconnue'}
              </DialogDescription>
            </DialogHeader>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
              <dt className="text-muted-foreground">Acteur</dt>
              <dd>
                {entree.acteurNom ?? nomActeur ?? 'Inconnu'} —{' '}
                {LIBELLES_ROLE[entree.acteurRole] ?? entree.acteurRole}
                <span className="text-muted-foreground block font-mono text-xs break-all">
                  {entree.acteurId}
                </span>
              </dd>
              <dt className="text-muted-foreground">Action</dt>
              <dd>{LIBELLES_ACTION_AUDIT[entree.action] ?? entree.action}</dd>
              <dt className="text-muted-foreground">Cible</dt>
              <dd>
                {entree.cible.type}
                {entree.cible.id && (
                  <span className="text-muted-foreground block font-mono text-xs break-all">
                    {entree.cible.id}
                  </span>
                )}
              </dd>
              {entree.cible.dossierId && (
                <>
                  <dt className="text-muted-foreground">Dossier</dt>
                  <dd>
                    <Link
                      href={lienFicheDossier(entree.cible.dossierId)}
                      className="text-primary font-mono text-xs break-all underline-offset-4 hover:underline"
                    >
                      {entree.cible.dossierId}
                    </Link>
                  </dd>
                </>
              )}
              <dt className="text-muted-foreground">Source</dt>
              <dd className="flex flex-col gap-1">
                <Badge variant={entree.source === 'serveur' ? 'default' : 'outline'}>
                  {LIBELLES_SOURCE_AUDIT[entree.source] ?? entree.source}
                </Badge>
                <span className="text-muted-foreground text-xs">
                  {entree.source === 'serveur'
                    ? 'Écrite par l’API après vérification des droits : fait foi.'
                    : 'Écrite par l’application dans le navigateur (au mieux : une consultation hors-ligne peut ne pas être journalisée). Les règles garantissent l’identité de l’acteur et l’heure.'}
                </span>
              </dd>
              <dt className="text-muted-foreground">Détails</dt>
              <dd className="break-words whitespace-pre-wrap">{entree.details ?? '—'}</dd>
              <dt className="text-muted-foreground">Identifiant</dt>
              <dd className="font-mono text-xs break-all">{entree.id}</dd>
            </dl>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
