'use client';

import { DownloadIcon } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

import { ChampDate } from '@/components/commun';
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
import { useAuth } from '@/lib/auth';
import { traduireErreurFirestore } from '@/lib/firestore';

import { chargerMesRendezVous, useFuseau } from '../donnees';
import { TITRE_ICS } from '../logique/ical';
import { ajouterJours, analyserDate, debutJour, ecartJours } from '../logique/fuseau';
import { exporterIcs } from '../telechargement';

const MAX_JOURS = 366;

export interface DialogueExportProps {
  ouvert: boolean;
  onOuvertChange: (ouvert: boolean) => void;
  /** Période proposée (dates civiles, fin incluse). */
  du: string;
  au: string;
}

/** Export iCalendar de « mon agenda » (rendez-vous où je suis intervenant·e) sur une période. */
export function DialogueExport({ ouvert, onOuvertChange, du, au }: DialogueExportProps) {
  return (
    <Dialog open={ouvert} onOpenChange={onOuvertChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Exporter mon agenda</DialogTitle>
          <DialogDescription>
            Fichier iCalendar (.ics) à importer dans votre agenda (Outlook, Google, Apple…). Par
            confidentialité, il ne contient que « {TITRE_ICS} », les heures et un lieu générique : ni nom, ni
            dossier, ni motif.
          </DialogDescription>
        </DialogHeader>
        {ouvert && <Formulaire du={du} au={au} onFermer={() => onOuvertChange(false)} />}
      </DialogContent>
    </Dialog>
  );
}

function Formulaire({
  du: duInitial,
  au: auInitial,
  onFermer,
}: {
  du: string;
  au: string;
  onFermer: () => void;
}) {
  const { acteur } = useAuth();
  const fuseau = useFuseau();
  const [du, setDu] = useState(duInitial);
  const [au, setAu] = useState(auInitial);
  const [envoi, setEnvoi] = useState(false);

  const valide = !!analyserDate(du) && !!analyserDate(au);
  const ecart = valide ? ecartJours(du, au) : -1;
  const erreur = !valide
    ? 'Indiquez les deux dates.'
    : ecart < 0
      ? 'La date de fin doit suivre la date de début.'
      : ecart >= MAX_JOURS
        ? 'La période est limitée à un an.'
        : null;

  const exporter = async () => {
    if (!acteur || erreur) return;
    setEnvoi(true);
    try {
      const liste = await chargerMesRendezVous(
        acteur.uid,
        debutJour(du, fuseau),
        debutJour(ajouterJours(au, 1), fuseau),
      );
      if (liste.length === 0) {
        toast.info('Aucun rendez-vous à exporter sur cette période.');
        return;
      }
      exporterIcs(liste, `${du}_${au}`);
      toast.success(`${liste.length} rendez-vous exporté${liste.length > 1 ? 's' : ''}`);
      onFermer();
    } catch (e) {
      toast.error('L’export a échoué.', { description: traduireErreurFirestore(e).message });
    } finally {
      setEnvoi(false);
    }
  };

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void exporter();
      }}
      className="flex flex-col gap-4"
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="export-du">Du</Label>
          <ChampDate id="export-du" className="h-11 md:h-9" value={du} onChange={(v) => setDu(v ?? '')} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="export-au">Au (inclus)</Label>
          <ChampDate
            id="export-au"
            className="h-11 md:h-9"
            value={au}
            onChange={(v) => setAu(v ?? '')}
            min={du || undefined}
          />
        </div>
      </div>
      {erreur && (
        <p role="alert" className="text-destructive text-sm">
          {erreur}
        </p>
      )}
      <DialogFooter>
        <Button type="button" variant="outline" className="h-11 md:h-9" onClick={onFermer}>
          Annuler
        </Button>
        <Button type="submit" className="h-11 md:h-9" disabled={!!erreur || envoi}>
          <DownloadIcon aria-hidden />
          {envoi ? 'Préparation…' : 'Télécharger'}
        </Button>
      </DialogFooter>
    </form>
  );
}
