'use client';

import {
  LIBELLES_CATEGORIE_RDV,
  LIBELLES_STATUT_RDV,
  LIBELLES_TYPE_RDV,
  type StatutRendezVous,
} from '@diane/shared';
import {
  BellRingIcon,
  CalendarCheckIcon,
  CalendarClockIcon,
  CalendarXIcon,
  CheckCircle2Icon,
  DownloadIcon,
  PencilIcon,
  RotateCcwIcon,
  UserXIcon,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { toast } from 'sonner';

import { lienFicheDossier, nomMembre, useConfirmation, useMembresEquipe } from '@/components/commun';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useAuth } from '@/lib/auth';
import { refs, useDocument } from '@/lib/firestore';

import {
  enDate,
  ONGLET_RENDEZ_VOUS,
  pointerRendezVous,
  useDroitsAgenda,
  useFuseau,
  type RendezVousAvecId,
} from '../donnees';
import { formaterDateCivile, dateCivileDansFuseau, formaterPlageHoraire } from '../logique/fuseau';
import { etatRappels, statutsPointage } from '../logique/rappels';
import { exporterIcs } from '../telechargement';
import { NomDossier } from './DialogueRendezVous';
import { BadgeStatutRendezVous, resumeLieu } from './presentation';

const ACTIONS_POINTAGE: Record<StatutRendezVous, { libelle: string; icone: LucideIcon }> = {
  planifie: { libelle: 'Remettre à planifié', icone: RotateCcwIcon },
  confirme: { libelle: 'Confirmer', icone: CalendarCheckIcon },
  realise: { libelle: 'Réalisé', icone: CheckCircle2Icon },
  manque: { libelle: 'Manqué', icone: UserXIcon },
  annule: { libelle: 'Annuler le rendez-vous', icone: CalendarXIcon },
};

const CLASSE_RAPPEL = {
  envoye: 'secondary',
  a_venir: 'outline',
  non_envoye: 'destructive',
  sans_objet: 'outline',
} as const;

export interface DetailRendezVousProps {
  /** Rendez-vous affiché (instantané de la liste ; la fiche suit ensuite le document en temps réel). */
  rendezVous: RendezVousAvecId | null;
  onFermer: () => void;
  onModifier: (r: RendezVousAvecId) => void;
}

/** Fiche d'un rendez-vous : détails, état des rappels, pointage, export iCalendar. */
export function DetailRendezVous({ rendezVous, onFermer, onModifier }: DetailRendezVousProps) {
  return (
    <Dialog open={!!rendezVous} onOpenChange={(o) => !o && onFermer()}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-xl">
        {rendezVous && <Contenu initial={rendezVous} onFermer={onFermer} onModifier={onModifier} />}
      </DialogContent>
    </Dialog>
  );
}

function Contenu({
  initial,
  onFermer,
  onModifier,
}: {
  initial: RendezVousAvecId;
  onFermer: () => void;
  onModifier: (r: RendezVousAvecId) => void;
}) {
  const { acteur, peut, config } = useAuth();
  const fuseau = useFuseau();
  const droits = useDroitsAgenda();
  const confirmer = useConfirmation();
  const { parUid } = useMembresEquipe({ actif: true });
  const suivi = useDocument(refs.unRendezVous(initial.id));
  const r = suivi.donnees ?? initial;

  const debut = enDate(r.debut);
  const fin = enDate(r.fin);
  const rappels = etatRappels({
    heuresConfig: config.securite.rappelsHeures,
    envoyes: r.rappels?.envoyes ?? [],
    debut,
    creeLe: r.creeLe ? enDate(r.creeLe) : null,
    statut: r.statut,
  });

  const pointer = async (statut: StatutRendezVous) => {
    if (!acteur) return;
    if (statut === 'annule' || statut === 'manque') {
      const ok = await confirmer({
        titre: statut === 'annule' ? 'Annuler ce rendez-vous ?' : 'Marquer ce rendez-vous comme manqué ?',
        description:
          statut === 'manque'
            ? 'Le ou la référent·e du dossier sera prévenu·e par une notification.'
            : 'Il restera visible dans l’agenda, barré. Les rappels ne seront plus envoyés.',
        libelleConfirmer: statut === 'annule' ? 'Annuler le rendez-vous' : 'Marquer comme manqué',
        destructif: true,
      });
      if (!ok) return;
    }
    pointerRendezVous(r, statut, { acteur, peut, fuseau });
    toast.success(`Rendez-vous : ${LIBELLES_STATUT_RDV[statut].toLowerCase()}`);
  };

  const intervenants = r.intervenantIds.map((u) =>
    parUid.get(u) ? nomMembre(parUid.get(u)!) : 'Membre de l’équipe',
  );

  return (
    <>
      <DialogHeader>
        <DialogTitle className="pr-8">{r.titre}</DialogTitle>
        <DialogDescription>
          {formaterDateCivile(dateCivileDansFuseau(debut, fuseau), 'complet')} ·{' '}
          {formaterPlageHoraire(debut, fin, fuseau)}
        </DialogDescription>
      </DialogHeader>

      <div className="flex flex-wrap gap-2">
        <BadgeStatutRendezVous statut={r.statut} />
        <Badge variant="outline">{LIBELLES_TYPE_RDV[r.type]}</Badge>
        <Badge variant="outline">{LIBELLES_CATEGORIE_RDV[r.categorie]}</Badge>
        {r.creneauId && <Badge variant="secondary">Réservé en ligne</Badge>}
      </div>

      <dl className="grid grid-cols-[minmax(0,8rem)_1fr] gap-x-3 gap-y-2 text-sm">
        <dt className="text-muted-foreground">Lieu</dt>
        <dd>
          {resumeLieu(r.lieu)}
          {r.lieu.details && <span className="text-muted-foreground block">{r.lieu.details}</span>}
        </dd>

        {r.type === 'individuel' && (
          <>
            <dt className="text-muted-foreground">Dossier</dt>
            <dd>
              {r.dossierId ? (
                <Link
                  className="underline underline-offset-4"
                  href={lienFicheDossier(r.dossierId, ONGLET_RENDEZ_VOUS)}
                >
                  {r.beneficiaireNom ?? 'Ouvrir le dossier'}
                  {r.dossierNumero ? ` · ${r.dossierNumero}` : ''}
                </Link>
              ) : (
                'Sans dossier'
              )}
            </dd>
          </>
        )}

        {r.type === 'collectif' && (
          <>
            <dt className="text-muted-foreground">Participants</dt>
            <dd>
              {r.participantsDossierIds?.length ? (
                <ul className="flex flex-col gap-1">
                  {r.participantsDossierIds.map((id) => (
                    <li key={id} className="flex">
                      <NomDossier id={id} lien />
                    </li>
                  ))}
                </ul>
              ) : (
                'Aucun dossier inscrit'
              )}
            </dd>
          </>
        )}

        <dt className="text-muted-foreground">Intervenant·es</dt>
        <dd>{intervenants.length ? intervenants.join(', ') : 'Non précisé'}</dd>

        <dt className="text-muted-foreground">Portail</dt>
        <dd>{r.visiblePortail ? 'Visible par le bénéficiaire' : 'Non visible sur le portail'}</dd>

        {r.notesLogistiques && (
          <>
            <dt className="text-muted-foreground">Notes logistiques</dt>
            <dd className="whitespace-pre-line">{r.notesLogistiques}</dd>
          </>
        )}
      </dl>

      <section aria-labelledby="rdv-rappels" className="flex flex-col gap-2 rounded-lg border p-3">
        <h3 id="rdv-rappels" className="flex items-center gap-2 text-sm font-medium">
          <BellRingIcon aria-hidden className="size-4" />
          Rappels automatiques
        </h3>
        {rappels.length === 0 ? (
          <p className="text-muted-foreground text-sm">Aucun rappel n’est configuré.</p>
        ) : (
          <ul className="flex flex-wrap gap-2">
            {rappels.map((x) => (
              <li key={x.heures}>
                <Badge variant={CLASSE_RAPPEL[x.etat]}>{x.libelle}</Badge>
              </li>
            ))}
          </ul>
        )}
        <p className="text-muted-foreground text-xs">
          Configuration actuelle : rappels {config.securite.rappelsHeures.map((h) => `${h} h`).join(' et ')}{' '}
          avant le rendez-vous (courriel et notification), envoyés automatiquement par le serveur.
        </p>
      </section>

      {droits.ecrire && (
        <section aria-labelledby="rdv-pointage" className="flex flex-col gap-2">
          <h3 id="rdv-pointage" className="flex items-center gap-2 text-sm font-medium">
            <CalendarClockIcon aria-hidden className="size-4" />
            Pointage
          </h3>
          <div className="flex flex-wrap gap-2">
            {statutsPointage(r.statut, debut).map((s) => {
              const { libelle, icone: Icone } = ACTIONS_POINTAGE[s];
              return (
                <Button
                  key={s}
                  type="button"
                  variant={
                    s === 'annule' || s === 'manque' ? 'destructive' : s === 'realise' ? 'default' : 'outline'
                  }
                  className="h-11 md:h-9"
                  onClick={() => void pointer(s)}
                >
                  <Icone aria-hidden />
                  {libelle}
                </Button>
              );
            })}
          </div>
        </section>
      )}

      <DialogFooter className="gap-2">
        <Button
          type="button"
          variant="outline"
          className="h-11 md:h-9"
          onClick={() => exporterIcs([r], dateCivileDansFuseau(debut, fuseau))}
        >
          <DownloadIcon aria-hidden />
          Exporter (.ics)
        </Button>
        {droits.ecrire && (
          <Button
            type="button"
            className="h-11 md:h-9"
            onClick={() => {
              onFermer();
              onModifier(r);
            }}
          >
            <PencilIcon aria-hidden />
            Modifier
          </Button>
        )}
      </DialogFooter>
    </>
  );
}
