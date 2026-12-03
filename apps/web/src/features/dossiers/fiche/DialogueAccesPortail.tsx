'use client';

import {
  adresseCourrielSchema,
  reponseAccesPortailSchema,
  type DossierAvecId,
  type ReponseAccesPortail,
} from '@diane/shared';
import { CopyIcon } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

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
import { appelApi, ErreurApi } from '@/lib/api';

/**
 * Création (ou liaison) du compte du portail bénéficiaire : `POST /api/portail/acces`.
 * Le lien de définition du mot de passe n'est affiché qu'en développement (émulateur) ; en production il
 * part uniquement par courriel.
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
            modules activés par l’organisme.
          </DialogDescription>
        </DialogHeader>
        <Contenu dossier={dossier} fermer={() => surChangementOuvert(false)} />
      </DialogContent>
    </Dialog>
  );
}

function Contenu({ dossier, fermer }: { dossier: DossierAvecId; fermer: () => void }) {
  const [courriel, setCourriel] = useState(dossier.coordonnees.courriel ?? '');
  const [envoyerInvitation, setEnvoyerInvitation] = useState(true);
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [resultat, setResultat] = useState<ReponseAccesPortail | null>(null);

  const creer = async () => {
    const analyse = adresseCourrielSchema.safeParse(courriel);
    if (!analyse.success) {
      setErreur(analyse.error.issues[0]?.message ?? 'Adresse courriel invalide.');
      return;
    }
    setErreur(null);
    setEnvoi(true);
    try {
      const r = await appelApi('POST', '/portail/acces', {
        corps: { dossierId: dossier.id, courriel: analyse.data, envoyerInvitation },
        schema: reponseAccesPortailSchema,
      });
      setResultat(r);
      toast.success(r.existant ? 'Compte existant lié au dossier' : 'Accès au portail créé');
    } catch (e) {
      setErreur(e instanceof ErreurApi ? e.message : 'L’accès n’a pas pu être créé.');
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
        <p role="status">
          {resultat.existant
            ? 'Le compte existant a été lié à ce dossier.'
            : resultat.courrielEnvoye
              ? `Un courriel a été envoyé à ${courriel}.`
              : 'Le compte a été créé. Aucun courriel n’a été envoyé : envoyez l’invitation plus tard depuis la gestion des comptes.'}
        </p>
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
        <Label htmlFor="courriel-portail">Courriel de la personne *</Label>
        <Input
          id="courriel-portail"
          type="email"
          inputMode="email"
          autoComplete="off"
          value={courriel}
          onChange={(e) => setCourriel(e.target.value)}
          aria-invalid={!!erreur}
          aria-describedby={erreur ? 'courriel-portail-erreur' : undefined}
          className="min-h-11 md:min-h-8"
        />
        {erreur && (
          <p id="courriel-portail-erreur" role="alert" className="text-destructive text-sm">
            {erreur}
          </p>
        )}
      </div>
      <div className="flex min-h-11 items-start gap-3 md:min-h-8">
        <Checkbox
          id="invitation-portail"
          checked={envoyerInvitation}
          onCheckedChange={(v) => setEnvoyerInvitation(v === true)}
          className="mt-0.5"
        />
        <Label htmlFor="invitation-portail" className="leading-snug font-normal">
          Envoyer l’invitation par courriel (le lien n’est jamais affiché à l’écran)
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
