'use client';

import {
  LIBELLES_MOYEN_CONFIRMATION_ADRESSE,
  MOYENS_CONFIRMATION_ADRESSE,
  reponseAccesPortailSchema,
  type DossierAvecId,
  type MoyenConfirmationAdresse,
  type ReponseAccesPortail,
} from '@diane/shared';
import { CheckIcon, CopyIcon, TriangleAlertIcon } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { toast } from 'sonner';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { appelApi, messageErreurApi } from '@/lib/api';
import { refs, useDocument } from '@/lib/firestore';
import { useEtatReseau } from '@/lib/hors-ligne';

import {
  bilanAccesPortail,
  confirmerAdressePortail,
  corpsConfirmationAdresse,
  courrielAccesPortail,
  erreursConfirmationAdresse,
  etatAdressePortail,
  LONGUEUR_MAX_PRECISION_CONFIRMATION,
  messageErreurAccesPortail,
  messageErreurConfirmationAdresse,
  statutPermetAccesPortail,
  texteAdresseConfirmee,
} from './accesPortail';

/**
 * Création du compte du portail bénéficiaire : `POST /api/portail/acces`.
 * L'adresse est toujours celle de la fiche (N-15) : la changer est un acte distinct, sur la fiche.
 * Un compte existant n'est jamais réutilisé (R-03, R-07) : un compte créé en ligne à cette adresse est supprimé
 * et remplacé par un compte neuf. Le lien de définition du mot de passe n'est affiché qu'en développement
 * (émulateur) ; en production il part uniquement par courriel.
 *
 * T-01 : pour un dossier venu du portail (`canal: 'portail'`), l'adresse a été saisie par l'auteur de la
 * pré-demande. Tant qu'elle n'a pas été confirmée avec la personne (`interne/controle.adressePortail`, écrit
 * par l'API), le dialogue n'offre que la confirmation (`POST /api/portail/acces/adresse`) ; la création
 * devient possible ensuite, par un second geste distinct. L'API refuse la création (409) sans confirmation.
 */
export function DialogueAccesPortail({
  dossier,
  ouvert,
  surChangementOuvert,
}: {
  dossier: DossierAvecId;
  ouvert: boolean;
  surChangementOuvert: (ouvert: boolean) => void;
}) {
  return (
    <Dialog open={ouvert} onOpenChange={surChangementOuvert}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Créer l’accès au portail</DialogTitle>
          <DialogDescription>
            La personne pourra suivre son dossier en ligne (rendez-vous, documents, messages) selon les
            modules activés par l’organisme. Elle reçoit par courriel un lien pour définir son mot de passe.
          </DialogDescription>
        </DialogHeader>
        <Contenu dossier={dossier} fermer={() => surChangementOuvert(false)} />
      </DialogContent>
    </Dialog>
  );
}

/** Confirmation enregistrée pendant cette ouverture du dialogue (avant que l'abonnement ne la reflète). */
interface ConfirmationLocale {
  courriel: string;
  moyen: MoyenConfirmationAdresse;
  confirmeLe: Date;
}

function Contenu({ dossier, fermer }: { dossier: DossierAvecId; fermer: () => void }) {
  // N-15 : adresse de la fiche, non modifiable ici.
  const courriel = courrielAccesPortail(dossier.coordonnees.courriel);
  const statutOk = statutPermetAccesPortail(dossier.statut);
  const venuDuPortail = dossier.canal === 'portail';
  const [envoyerInvitation, setEnvoyerInvitation] = useState(true);
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [resultat, setResultat] = useState<ReponseAccesPortail | null>(null);
  const [confirmationLocale, setConfirmationLocale] = useState<ConfirmationLocale | null>(null);

  // T-01 : confirmation de l'adresse (lisible par les rédacteurs de la fiche, comme le contrôle des doublons).
  const refControle = useMemo(
    () => (venuDuPortail && courriel && statutOk ? refs.controleDoublons(dossier.id) : null),
    [venuDuPortail, courriel, statutOk, dossier.id],
  );
  const controle = useDocument(refControle);
  const etatServeur = etatAdressePortail(dossier.canal, courriel, controle.donnees?.adressePortail);
  const etatAdresse =
    etatServeur.etat === 'a_confirmer' && confirmationLocale
      ? etatAdressePortail(dossier.canal, courriel, confirmationLocale)
      : etatServeur;

  const creer = async () => {
    if (!courriel || !statutOk || etatAdresse.etat === 'a_confirmer') return;
    setErreur(null);
    setEnvoi(true);
    try {
      const r = await appelApi('POST', '/portail/acces', {
        corps: { dossierId: dossier.id, courriel, envoyerInvitation },
        schema: reponseAccesPortailSchema,
      });
      setResultat(r);
      toast.success(
        r.existant
          ? 'Invitation renvoyée'
          : r.compteRemplace
            ? 'Compte remplacé : accès au portail créé'
            : 'Accès au portail créé',
      );
    } catch (e) {
      setErreur(messageErreurAccesPortail(e));
    } finally {
      setEnvoi(false);
    }
  };

  const copier = async (lien: string) => {
    try {
      await navigator.clipboard.writeText(lien);
      toast.success('Lien copié');
    } catch {
      toast.error('Copie impossible : sélectionnez le lien manuellement.');
    }
  };

  if (resultat) {
    return (
      <div className="space-y-4 text-sm">
        <p role="status">{bilanAccesPortail(resultat, courriel ?? '')}</p>
        {resultat.lienMotDePasse && !resultat.courrielEnvoye && (
          <div className="grid gap-2">
            <Label htmlFor="lien-portail">Lien de définition du mot de passe</Label>
            <div className="flex gap-2">
              <Input
                id="lien-portail"
                readOnly
                value={resultat.lienMotDePasse}
                className="min-h-11 font-mono text-xs md:min-h-8"
              />
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="size-11 md:size-8"
                onClick={() => void copier(resultat.lienMotDePasse ?? '')}
                aria-label="Copier le lien"
              >
                <CopyIcon aria-hidden />
              </Button>
            </div>
            <p className="text-muted-foreground text-xs">
              Lien personnel et temporaire : remettez-le uniquement à la personne, ne le conservez pas.
            </p>
          </div>
        )}
        <DialogFooter>
          <Button className="min-h-11 md:min-h-9" onClick={fermer}>
            Terminer
          </Button>
        </DialogFooter>
      </div>
    );
  }

  if (!statutOk || !courriel) {
    return (
      <div className="space-y-4 text-sm">
        <Alert role="status">
          <AlertTitle>L’accès ne peut pas être créé pour le moment</AlertTitle>
          <AlertDescription>
            {!statutOk
              ? 'Le portail ne peut être ouvert que pour un dossier actif ou en attente.'
              : 'La fiche n’a pas d’adresse courriel valide. Ajoutez-la dans l’onglet « Identité et foyer » (bouton de modification de l’identité et des coordonnées), puis revenez ici.'}
          </AlertDescription>
        </Alert>
        <DialogFooter>
          <Button className="min-h-11 md:min-h-9" onClick={fermer}>
            Fermer
          </Button>
        </DialogFooter>
      </div>
    );
  }

  if (venuDuPortail && controle.chargement && !confirmationLocale) {
    return (
      <p className="flex items-center gap-2 text-sm" role="status" aria-live="polite">
        <Spinner aria-hidden />
        Vérification de l’adresse…
      </p>
    );
  }

  if (etatAdresse.etat === 'a_confirmer') {
    return (
      <FormulaireConfirmationAdresse
        dossierId={dossier.id}
        courriel={courriel}
        autreAdresse={etatAdresse.autreAdresse}
        erreurLecture={controle.erreur ? controle.erreur.message : null}
        fermer={fermer}
        surConfirme={(moyen) => setConfirmationLocale({ courriel, moyen, confirmeLe: new Date() })}
      />
    );
  }

  return (
    <form
      noValidate
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        void creer();
      }}
    >
      <div className="grid gap-2">
        <Label htmlFor="courriel-portail">Courriel de la personne (celui de la fiche)</Label>
        <Input
          id="courriel-portail"
          type="email"
          readOnly
          value={courriel}
          aria-describedby={`courriel-portail-aide${erreur ? ' courriel-portail-erreur' : ''}`}
          aria-invalid={!!erreur}
          className="min-h-11 bg-muted md:min-h-8"
        />
        <p id="courriel-portail-aide" className="text-muted-foreground text-xs">
          Pour utiliser une autre adresse, modifiez d’abord le courriel de la fiche (onglet « Identité et
          foyer ») : ce changement est journalisé. Vérifiez l’adresse avec la personne avant de continuer.
        </p>
        {erreur && (
          <p id="courriel-portail-erreur" role="alert" className="text-destructive text-sm">
            {erreur}
          </p>
        )}
        {etatAdresse.etat === 'confirmee' && (
          <p className="text-muted-foreground flex items-center gap-1.5 text-xs" role="status">
            <CheckIcon aria-hidden className="size-3.5" />
            {texteAdresseConfirmee(etatAdresse.confirmation)}
          </p>
        )}
      </div>
      <Alert role="note">
        <TriangleAlertIcon aria-hidden />
        <AlertTitle>Si un compte existe déjà à cette adresse</AlertTitle>
        <AlertDescription>
          Un compte créé en ligne à cette adresse est supprimé et remplacé par un compte neuf : le lien pour
          définir le mot de passe est alors envoyé à cette adresse, même si la case ci-dessous est décochée.
          Un compte du personnel, ou lié à un autre dossier ou à un pré-dossier en attente, n’est jamais
          supprimé : l’accès est alors refusé avec la raison.
        </AlertDescription>
      </Alert>
      <div className="flex min-h-11 items-start gap-3 md:min-h-8">
        <Checkbox
          id="invitation-portail"
          checked={envoyerInvitation}
          onCheckedChange={(v) => setEnvoyerInvitation(v === true)}
          className="mt-0.5"
        />
        <Label htmlFor="invitation-portail" className="leading-snug font-normal">
          Envoyer par courriel le lien de définition du mot de passe (le lien n’est jamais affiché à l’écran)
        </Label>
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" className="min-h-11 md:min-h-9" onClick={fermer}>
          Annuler
        </Button>
        <Button type="submit" className="min-h-11 md:min-h-9" disabled={envoi}>
          {envoi ? 'Création…' : 'Créer l’accès'}
        </Button>
      </DialogFooter>
    </form>
  );
}

/**
 * T-01 : confirmation de l'adresse d'un dossier venu du portail, avec la personne elle-même. Acte distinct de
 * la création : moyen obligatoire, précision obligatoire pour « Autre moyen » (journalisée), case explicite
 * non cochée par défaut. Rien n'est créé ici.
 */
function FormulaireConfirmationAdresse({
  dossierId,
  courriel,
  autreAdresse,
  erreurLecture,
  fermer,
  surConfirme,
}: {
  dossierId: string;
  courriel: string;
  /** Le courriel de la fiche a changé depuis la dernière confirmation. */
  autreAdresse: boolean;
  /** La confirmation enregistrée n'a pas pu être lue (on propose quand même de confirmer). */
  erreurLecture: string | null;
  fermer: () => void;
  surConfirme: (moyen: MoyenConfirmationAdresse) => void;
}) {
  const id = useId();
  const { enLigne } = useEtatReseau();
  const [moyen, setMoyen] = useState<MoyenConfirmationAdresse | null>(null);
  const [precision, setPrecision] = useState('');
  const [confirme, setConfirme] = useState(false);
  const [tentative, setTentative] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const erreurs = tentative ? erreursConfirmationAdresse({ moyen, precision, confirme }) : {};
  const precisionRequise = moyen === 'autre';

  const confirmer = async () => {
    setTentative(true);
    if (envoi || !enLigne) return;
    if (!moyen || Object.keys(erreursConfirmationAdresse({ moyen, precision, confirme })).length > 0) return;
    setErreur(null);
    setEnvoi(true);
    try {
      await confirmerAdressePortail(corpsConfirmationAdresse(dossierId, courriel, moyen, precision));
      toast.success('Adresse confirmée');
      surConfirme(moyen);
    } catch (e) {
      setErreur(messageErreurConfirmationAdresse(e));
    } finally {
      setEnvoi(false);
    }
  };

  return (
    <form
      noValidate
      className="space-y-4"
      aria-labelledby={`${id}-titre`}
      onSubmit={(e) => {
        e.preventDefault();
        void confirmer();
      }}
    >
      <Alert role="note" id={`${id}-avertissement`}>
        <TriangleAlertIcon aria-hidden />
        <AlertTitle id={`${id}-titre`}>Adresse à confirmer avec la personne</AlertTitle>
        <AlertDescription>
          <p>
            Ce dossier vient d’une pré-demande en ligne : l’adresse courriel de la fiche a été saisie par
            l’auteur de la demande, qui n’est pas forcément la personne. Ne l’utilisez qu’après l’avoir
            confirmée avec la personne elle-même, en personne ou par téléphone à un numéro connu par une autre
            voie.
          </p>
          <p>
            Si elle n’est pas la bonne, corrigez d’abord le courriel dans « Identité et coordonnées » (onglet
            « Identité et foyer »), puis revenez ici.
          </p>
          {autreAdresse && (
            <p>
              Le courriel de la fiche a changé depuis la dernière confirmation : cette adresse est à
              confirmer.
            </p>
          )}
        </AlertDescription>
      </Alert>
      <div className="grid gap-2">
        <Label htmlFor={`${id}-courriel`}>Adresse à confirmer (celle de la fiche)</Label>
        <Input
          id={`${id}-courriel`}
          type="email"
          readOnly
          value={courriel}
          aria-describedby={`${id}-avertissement`}
          className="min-h-11 bg-muted md:min-h-8"
        />
      </div>
      {erreurLecture && (
        <p className="text-muted-foreground text-xs">
          La confirmation déjà enregistrée n’a pas pu être lue ({erreurLecture}). Vous pouvez la refaire.
        </p>
      )}
      <fieldset className="grid gap-2" aria-describedby={erreurs.moyen ? `${id}-moyen-erreur` : undefined}>
        <legend className="mb-1 text-sm font-medium">Moyen de confirmation</legend>
        <RadioGroup
          value={moyen ?? ''}
          onValueChange={(v) => setMoyen(v as MoyenConfirmationAdresse)}
          className="flex flex-col gap-1"
          aria-invalid={!!erreurs.moyen}
        >
          {MOYENS_CONFIRMATION_ADRESSE.map((m) => (
            <div key={m} className="flex min-h-11 items-center gap-2 md:min-h-8">
              <RadioGroupItem id={`${id}-moyen-${m}`} value={m} disabled={envoi} />
              <Label htmlFor={`${id}-moyen-${m}`} className="font-normal">
                {LIBELLES_MOYEN_CONFIRMATION_ADRESSE[m]}
              </Label>
            </div>
          ))}
        </RadioGroup>
        {erreurs.moyen && (
          <p id={`${id}-moyen-erreur`} role="alert" className="text-destructive text-sm">
            {erreurs.moyen}
          </p>
        )}
      </fieldset>
      {precisionRequise && (
        <div className="grid gap-2">
          <Label htmlFor={`${id}-precision`}>Précision</Label>
          <Textarea
            id={`${id}-precision`}
            rows={2}
            maxLength={LONGUEUR_MAX_PRECISION_CONFIRMATION}
            value={precision}
            onChange={(e) => setPrecision(e.target.value)}
            disabled={envoi}
            aria-invalid={!!erreurs.precision}
            aria-describedby={`${id}-precision-aide${erreurs.precision ? ` ${id}-precision-erreur` : ''}`}
          />
          <p id={`${id}-precision-aide`} className="text-muted-foreground text-xs">
            Journalisée : décrivez le moyen sans aucun renseignement personnel (ni numéro, ni adresse).
          </p>
          {erreurs.precision && (
            <p id={`${id}-precision-erreur`} role="alert" className="text-destructive text-sm">
              {erreurs.precision}
            </p>
          )}
        </div>
      )}
      <div className="flex min-h-11 items-start gap-3 md:min-h-8">
        <Checkbox
          id={`${id}-atteste`}
          checked={confirme}
          onCheckedChange={(v) => setConfirme(v === true)}
          className="mt-0.5"
          disabled={envoi}
          aria-invalid={!!erreurs.confirme}
          aria-describedby={erreurs.confirme ? `${id}-atteste-erreur` : undefined}
        />
        <div className="grid gap-1">
          <Label htmlFor={`${id}-atteste`} className="leading-snug font-normal">
            J’ai confirmé cette adresse avec la personne elle-même
          </Label>
          {erreurs.confirme && (
            <p id={`${id}-atteste-erreur`} role="alert" className="text-destructive text-sm">
              {erreurs.confirme}
            </p>
          )}
        </div>
      </div>
      {erreur && (
        <p role="alert" className="text-destructive text-sm">
          {erreur}
        </p>
      )}
      {!enLigne && (
        <p id={`${id}-hors-ligne`} className="text-muted-foreground text-sm">
          {messageErreurApi('hors_ligne')}
        </p>
      )}
      <DialogFooter>
        <Button type="button" variant="outline" className="min-h-11 md:min-h-9" onClick={fermer}>
          Annuler
        </Button>
        <Button
          type="submit"
          className="min-h-11 md:min-h-9"
          disabled={envoi || !enLigne}
          aria-describedby={!enLigne ? `${id}-hors-ligne` : undefined}
        >
          {envoi ? 'Confirmation…' : 'Confirmer l’adresse'}
        </Button>
      </DialogFooter>
    </form>
  );
}
