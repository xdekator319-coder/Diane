'use client';

import {
  LIBELLES_CATEGORIE_CRENEAU,
  reponseReservationSchema,
  type CategorieCreneau,
  type Creneau,
  type AvecId,
} from '@diane/shared';
import { CalendarXIcon } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { toast } from 'sonner';

import { Chargement, EtatVide } from '@/components/commun';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { appelApi } from '@/lib/api';
import { formaterDate, formaterHeure, versDate } from '@/lib/dates';

import { useCreneauxLibres, usePortail } from '../hooks';
import { etatAccesReservation } from '../logique/accesReservation';
import { messageErreurPortail } from '../logique/erreurs';
import { useCourrielConfirme, VerificationCourriel } from './VerificationCourriel';
import { decrireLieu, regrouperCreneauxParJour } from '../logique/rendezVous';

const JOURS_AFFICHES = 7;

function plage(c: Pick<Creneau, 'debut' | 'fin'>): string {
  return `${formaterHeure(versDate(c.debut))} à ${formaterHeure(versDate(c.fin))}`;
}

type ProprietesReservation = {
  referentId: string | null;
  categories?: readonly CategorieCreneau[];
  onReserve?: (rendezVousId: string) => void;
  /** Le rappel de confirmation du courriel est déjà affiché plus haut sur la page (accueil). */
  rappelCourrielAilleurs?: boolean;
};

/**
 * Réservation en ligne. Les créneaux ne sont écoutés que pour le titulaire d'un dossier « actif », ou
 * d'un pré-dossier dont l'adresse courriel est confirmée (N-12, N-03) : dans les autres cas, la requête
 * serait refusée par les règles ou la réservation par l'API.
 */
export function ReservationCreneaux({ rappelCourrielAilleurs, ...p }: ProprietesReservation) {
  const { dossierId, dossier } = usePortail();
  const courrielConfirme = useCourrielConfirme();
  const etat = etatAccesReservation({
    dossierId,
    statut: dossier.donnees?.statut,
    chargement: dossier.chargement,
    courrielConfirme,
  });

  if (etat === 'chargement')
    return <Chargement variante="lignes" lignes={3} libelle="Recherche des disponibilités…" />;
  if (etat === 'courriel_a_confirmer') {
    if (rappelCourrielAilleurs) {
      return (
        <Alert role="status">
          <AlertTitle>Confirmez d’abord votre adresse courriel</AlertTitle>
          <AlertDescription>
            Ouvrez le lien reçu par courriel (voir le message plus haut), puis revenez ici : vous pourrez
            alors choisir un rendez-vous.
          </AlertDescription>
        </Alert>
      );
    }
    return (
      <VerificationCourriel message="Vous pourrez choisir un rendez-vous en ligne dès que votre adresse sera confirmée." />
    );
  }
  if (etat === 'indisponible') return <ReservationIndisponible />;
  return <ListeCreneaux {...p} />;
}

function ReservationIndisponible() {
  return (
    <EtatVide
      icone={CalendarXIcon}
      titre="Réservation en ligne indisponible pour votre dossier"
      description="Appelez-nous pour fixer un rendez-vous ensemble."
    />
  );
}

/**
 * Créneaux libres regroupés par jour et réservation en deux temps (choix, puis confirmation).
 * Le nom de l'intervenant·e n'est jamais affiché : seulement « votre intervenant·e » s'il s'agit du référent.
 */
function ListeCreneaux({ referentId, categories, onReserve }: ProprietesReservation) {
  const creneaux = useCreneauxLibres(true);
  const [maintenant] = useState(() => Date.now());
  const jours = useMemo(
    () => regrouperCreneauxParJour(creneaux.donnees, { maintenant, categories }),
    [creneaux.donnees, maintenant, categories],
  );
  const [nombreJours, setNombreJours] = useState(JOURS_AFFICHES);
  const [choisi, setChoisi] = useState<AvecId<Creneau> | null>(null);
  const [motif, setMotif] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const idMotif = useId();

  const fermer = () => {
    if (envoi) return;
    setChoisi(null);
    setMotif('');
    setErreur(null);
  };

  const reserver = async () => {
    if (!choisi) return;
    setEnvoi(true);
    setErreur(null);
    try {
      const { rendezVousId } = await appelApi('POST', '/portail/reservations', {
        corps: { creneauId: choisi.id, ...(motif.trim() ? { motif: motif.trim().slice(0, 500) } : {}) },
        schema: reponseReservationSchema,
      });
      // Réservation journalisée par l'API.
      toast.success('Votre rendez-vous est réservé.', {
        description: `${formaterDate(versDate(choisi.debut))}, de ${plage(choisi)}.`,
      });
      setEnvoi(false);
      setChoisi(null);
      setMotif('');
      onReserve?.(rendezVousId);
    } catch (e) {
      setEnvoi(false);
      setErreur(messageErreurPortail(e, 'reservation'));
    }
  };

  if (creneaux.chargement)
    return <Chargement variante="lignes" lignes={3} libelle="Recherche des disponibilités…" />;
  // Statut du dossier changé entre-temps (clos, refusé…) : les règles refusent la lecture.
  if (creneaux.accesRefuse) return <ReservationIndisponible />;
  if (creneaux.erreur) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Les disponibilités n’ont pas pu être affichées</AlertTitle>
        <AlertDescription>
          Vérifiez votre connexion, puis rechargez la page. Vous pouvez aussi nous appeler.
        </AlertDescription>
      </Alert>
    );
  }
  if (jours.length === 0) {
    return (
      <EtatVide
        icone={CalendarXIcon}
        titre="Aucune disponibilité en ligne pour le moment"
        description="De nouveaux moments sont ajoutés régulièrement. Revenez plus tard ou appelez-nous pour prendre rendez-vous."
      />
    );
  }

  const avec = (c: AvecId<Creneau>) =>
    referentId && c.intervenantId === referentId ? 'Avec votre intervenant·e' : 'Avec un membre de l’équipe';

  return (
    <div className="space-y-5">
      {jours.slice(0, nombreJours).map((j) => (
        <section key={j.jour} aria-label={formaterDate(j.jour)}>
          <h3 className="mb-2 text-base font-semibold first-letter:uppercase">{formaterDate(j.jour)}</h3>
          <ul className="grid grid-cols-1 gap-2 min-[400px]:grid-cols-2 sm:grid-cols-3">
            {j.creneaux.map((c) => (
              <li key={c.id}>
                <Button
                  type="button"
                  variant="outline"
                  className="h-auto min-h-14 w-full flex-col items-start gap-0.5 px-3 py-2 text-left whitespace-normal"
                  onClick={() => setChoisi(c)}
                >
                  <span className="text-base font-semibold">{formaterHeure(versDate(c.debut))}</span>
                  <span className="text-xs text-muted-foreground">
                    {LIBELLES_CATEGORIE_CRENEAU[c.categorie]} · {decrireLieu(c.lieu)}
                  </span>
                </Button>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {jours.length > nombreJours && (
        <Button
          type="button"
          variant="outline"
          className="h-12 w-full text-base"
          onClick={() => setNombreJours((n) => n + JOURS_AFFICHES)}
        >
          Voir d’autres jours
        </Button>
      )}

      <Dialog open={!!choisi} onOpenChange={(o) => !o && fermer()}>
        <DialogContent>
          {choisi && (
            <>
              <DialogHeader>
                <DialogTitle>Confirmer ce rendez-vous ?</DialogTitle>
                <DialogDescription>Vérifiez les informations, puis confirmez.</DialogDescription>
              </DialogHeader>
              <dl className="grid gap-2 text-base">
                <div>
                  <dt className="text-sm text-muted-foreground">Quand</dt>
                  <dd className="font-medium first-letter:uppercase">
                    {formaterDate(versDate(choisi.debut))}, de {plage(choisi)}
                  </dd>
                </div>
                <div>
                  <dt className="text-sm text-muted-foreground">Où</dt>
                  <dd>{decrireLieu(choisi.lieu)}</dd>
                </div>
                <div>
                  <dt className="text-sm text-muted-foreground">Avec qui</dt>
                  <dd>{avec(choisi)}</dd>
                </div>
              </dl>
              <div className="space-y-1.5">
                <Label htmlFor={idMotif}>Ce dont vous voulez parler (facultatif)</Label>
                <Textarea
                  id={idMotif}
                  value={motif}
                  maxLength={500}
                  rows={3}
                  className="text-base"
                  onChange={(e) => setMotif(e.target.value)}
                />
              </div>
              {erreur && (
                <Alert variant="destructive" role="alert">
                  <AlertTitle>Le rendez-vous n’a pas pu être réservé</AlertTitle>
                  <AlertDescription>{erreur}</AlertDescription>
                </Alert>
              )}
              <DialogFooter className="gap-2">
                <Button
                  type="button"
                  variant="outline"
                  className="h-12 text-base"
                  onClick={fermer}
                  disabled={envoi}
                >
                  Choisir un autre moment
                </Button>
                <Button type="button" className="h-12 text-base" onClick={reserver} disabled={envoi}>
                  {envoi && <Spinner aria-hidden />}
                  {envoi ? 'Réservation…' : 'Confirmer le rendez-vous'}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
