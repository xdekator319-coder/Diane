'use client';

import { reponseAccesPortailSchema, type DossierAvecId, type ReponseAccesPortail } from '@diane/shared';
import { CopyIcon, TriangleAlertIcon } from 'lucide-react';
import { useState } from 'react';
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
import { appelApi } from '@/lib/api';

import {
  bilanAccesPortail,
  courrielAccesPortail,
  messageErreurAccesPortail,
  statutPermetAccesPortail,
} from './accesPortail';

/**
 * Création du compte du portail bénéficiaire : `POST /api/portail/acces`.
 * L'adresse est toujours celle de la fiche (N-15) : la changer est un acte distinct, sur la fiche.
 * Un compte existant n'est jamais réutilisé (R-03, R-07) : un compte créé en ligne à cette adresse est supprimé
 * et remplacé par un compte neuf. Le lien de définition du mot de passe n'est affiché qu'en développement
 * (émulateur) ; en production il part uniquement par courriel.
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

function Contenu({ dossier, fermer }: { dossier: DossierAvecId; fermer: () => void }) {
  // N-15 : adresse de la fiche, non modifiable ici.
  const courriel = courrielAccesPortail(dossier.coordonnees.courriel);
  const statutOk = statutPermetAccesPortail(dossier.statut);
  const [envoyerInvitation, setEnvoyerInvitation] = useState(true);
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [resultat, setResultat] = useState<ReponseAccesPortail | null>(null);

  const creer = async () => {
    if (!courriel || !statutOk) return;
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
