'use client';

import {
  LIBELLES_CATEGORIE_RDV,
  reponseAnnulationReservationSchema,
  type AvecId,
  type RendezVous,
} from '@diane/shared';
import { CalendarDaysIcon, ClockIcon, MapPinIcon, UserRoundIcon } from 'lucide-react';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';

import { AccesRefuse, Chargement, EnTetePage, EtatVide, useConfirmation } from '@/components/commun';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Spinner } from '@/components/ui/spinner';
import { appelApi } from '@/lib/api';
import { formaterDate, formaterHeure, versDate } from '@/lib/dates';

import { CoordonneesOrganisme } from '../composants/CoordonneesOrganisme';
import { ReservationCreneaux } from '../composants/ReservationCreneaux';
import { usePortail, useRendezVousPortail } from '../hooks';
import { messageErreurPortail } from '../logique/erreurs';
import {
  annulationPossible,
  DELAI_ANNULATION_HEURES,
  decrireLieu,
  libelleStatutRendezVous,
  separerRendezVous,
} from '../logique/rendezVous';

/** Mes rendez-vous : à venir, passés, et prise de rendez-vous en ligne si elle est ouverte. */
export default function RendezVousPortailPage() {
  const { uid, dossierId, dossier, modules, organisme } = usePortail();
  const rdv = useRendezVousPortail(uid);
  const [maintenant, setMaintenant] = useState(() => Date.now());
  const { aVenir, passes } = useMemo(
    () => separerRendezVous(rdv.donnees, maintenant),
    [rdv.donnees, maintenant],
  );
  const [annulation, setAnnulation] = useState<string | null>(null);
  const confirmer = useConfirmation();
  const referentId = dossier.donnees?.referentId ?? null;

  if (!dossierId) return <AccesRefuse retour={{ href: '/portail/', libelle: 'Retour à mon espace' }} />;

  const annuler = async (r: AvecId<RendezVous>) => {
    const ok = await confirmer({
      titre: 'Annuler ce rendez-vous ?',
      description: `${formaterDate(versDate(r.debut))} à ${formaterHeure(versDate(r.debut))}. Le moment sera libéré pour quelqu’un d’autre.`,
      libelleConfirmer: 'Oui, annuler',
      libelleAnnuler: 'Non, le garder',
      destructif: true,
    });
    if (!ok) return;
    setAnnulation(r.id);
    try {
      await appelApi('DELETE', `/portail/reservations/${encodeURIComponent(r.id)}`, {
        schema: reponseAnnulationReservationSchema,
      });
      // Annulation journalisée par l'API.
      toast.success('Votre rendez-vous est annulé.');
    } catch (e) {
      toast.error('Le rendez-vous n’a pas pu être annulé.', {
        description: messageErreurPortail(e, 'annulation'),
      });
    } finally {
      setAnnulation(null);
      setMaintenant(Date.now());
    }
  };

  const avecQui = (r: AvecId<RendezVous>) =>
    referentId && r.intervenantIds.includes(referentId) ? 'Avec votre intervenant·e' : 'Avec notre équipe';

  const carte = (r: AvecId<RendezVous>, passe: boolean) => {
    const debut = versDate(r.debut);
    const statut = libelleStatutRendezVous(r, maintenant);
    const annulable = !passe && annulationPossible(r, maintenant);
    return (
      <li key={r.id}>
        <Card className={passe ? 'opacity-90' : undefined}>
          <CardContent className="space-y-3 pt-4 text-base">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <h3 className="text-lg font-semibold first-letter:uppercase">{formaterDate(debut)}</h3>
              <Badge variant={statut === 'Annulé' || statut === 'Manqué' ? 'outline' : 'secondary'}>
                {statut}
              </Badge>
            </div>
            <ul className="space-y-1.5">
              <li className="flex items-center gap-2">
                <ClockIcon className="size-5 shrink-0 text-muted-foreground" aria-hidden />
                De {formaterHeure(debut)} à {formaterHeure(versDate(r.fin))} ·{' '}
                {LIBELLES_CATEGORIE_RDV[r.categorie]}
              </li>
              <li className="flex items-center gap-2">
                <MapPinIcon className="size-5 shrink-0 text-muted-foreground" aria-hidden />
                {decrireLieu(r.lieu)}
              </li>
              <li className="flex items-center gap-2">
                <UserRoundIcon className="size-5 shrink-0 text-muted-foreground" aria-hidden />
                {avecQui(r)}
              </li>
            </ul>
            {!passe &&
              r.statut !== 'annule' &&
              (annulable ? (
                <Button
                  type="button"
                  variant="outline"
                  className="h-11 w-full sm:w-auto"
                  disabled={annulation === r.id}
                  onClick={() => void annuler(r)}
                >
                  {annulation === r.id && <Spinner aria-hidden />}
                  Annuler ce rendez-vous
                </Button>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Moins de {DELAI_ANNULATION_HEURES} h avant : pour annuler ou déplacer ce rendez-vous,
                  appelez-nous.
                </p>
              ))}
          </CardContent>
        </Card>
      </li>
    );
  };

  return (
    <>
      <EnTetePage titre="Mes rendez-vous" description="Vos prochains rendez-vous avec notre équipe." />
      <div className="space-y-8">
        <section aria-labelledby="titre-rdv-a-venir" className="space-y-3">
          <h2 id="titre-rdv-a-venir" className="text-xl font-semibold">
            À venir
          </h2>
          {rdv.chargement ? (
            <Chargement variante="lignes" lignes={2} libelle="Chargement de vos rendez-vous…" />
          ) : rdv.erreur ? (
            <Alert variant="destructive">
              <AlertTitle>Vos rendez-vous n’ont pas pu être affichés</AlertTitle>
              <AlertDescription>Vérifiez votre connexion, puis rechargez la page.</AlertDescription>
            </Alert>
          ) : aVenir.length === 0 ? (
            <EtatVide
              icone={CalendarDaysIcon}
              titre="Aucun rendez-vous prévu"
              description={
                modules.priseRdv.actif
                  ? 'Vous pouvez en choisir un ci-dessous.'
                  : 'Notre équipe vous proposera un rendez-vous. Vous pouvez aussi nous appeler.'
              }
            />
          ) : (
            <ul className="space-y-3">{aVenir.map((r) => carte(r, false))}</ul>
          )}
        </section>

        {modules.priseRdv.actif ? (
          <section aria-labelledby="titre-prendre-rdv" className="space-y-3">
            <h2 id="titre-prendre-rdv" className="text-xl font-semibold">
              Prendre un rendez-vous
            </h2>
            <p className="text-base text-muted-foreground">
              Touchez un moment qui vous convient. Vous pourrez vérifier avant de confirmer.
            </p>
            <ReservationCreneaux referentId={referentId} onReserve={() => setMaintenant(Date.now())} />
          </section>
        ) : (
          <section aria-labelledby="titre-contact-rdv" className="space-y-3">
            <h2 id="titre-contact-rdv" className="text-xl font-semibold">
              Besoin d’un rendez-vous ?
            </h2>
            <p className="text-base">Contactez-nous pour fixer un moment ensemble.</p>
            <CoordonneesOrganisme organisme={organisme} />
          </section>
        )}

        {passes.length > 0 && (
          <section aria-labelledby="titre-rdv-passes">
            <details className="group space-y-3">
              <summary className="flex min-h-12 cursor-pointer items-center rounded-lg px-2 text-xl font-semibold hover:bg-muted">
                <h2 id="titre-rdv-passes">Rendez-vous passés ({passes.length})</h2>
              </summary>
              <ul className="mt-3 space-y-3">{passes.slice(0, 50).map((r) => carte(r, true))}</ul>
            </details>
          </section>
        )}
      </div>
    </>
  );
}
