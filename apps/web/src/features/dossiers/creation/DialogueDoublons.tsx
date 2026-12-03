'use client';

import { nomComplet } from '@diane/shared';
import { AlertTriangleIcon, ExternalLinkIcon } from 'lucide-react';
import Link from 'next/link';
import { useId, useState } from 'react';

import { BadgeStatutDossier, lienFicheDossier } from '@/components/commun';
import { Alert, AlertDescription } from '@/components/ui/alert';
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
import { Textarea } from '@/components/ui/textarea';
import { formaterDate } from '@/lib/dates';

import type { ResultatVerificationDoublons } from './rechercheDoublons';

/** Longueur minimale de la justification d'une création malgré des doublons. */
export const LONGUEUR_MIN_JUSTIFICATION = 10;

export interface DialogueDoublonsProps {
  resultat: ResultatVerificationDoublons | null;
  onAnnuler: () => void;
  /** Création confirmée avec la justification saisie. */
  onCreerQuandMeme: (justification: string) => void;
}

/**
 * Doublons potentiels trouvés avant la création : numéro, nom, date de naissance, statut et motifs.
 * « Ouvrir le dossier existant » ou « Créer quand même » (justification obligatoire, journalisée).
 */
export function DialogueDoublons({ resultat, onAnnuler, onCreerQuandMeme }: DialogueDoublonsProps) {
  const id = useId();
  const [justification, setJustification] = useState('');
  const [tentative, setTentative] = useState(false);
  const ouvert = resultat !== null && resultat.correspondances.length > 0;
  const valide = justification.trim().length >= LONGUEUR_MIN_JUSTIFICATION;

  const fermer = () => {
    setJustification('');
    setTentative(false);
    onAnnuler();
  };

  const confirmer = () => {
    setTentative(true);
    if (!valide) return;
    const j = justification.trim();
    setJustification('');
    setTentative(false);
    onCreerQuandMeme(j);
  };

  return (
    <Dialog open={ouvert} onOpenChange={(o) => !o && fermer()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <AlertTriangleIcon aria-hidden className="size-5" />
            Dossier peut-être déjà existant
          </DialogTitle>
          <DialogDescription>
            {resultat?.correspondances.length === 1
              ? 'Un dossier existant ressemble à la personne saisie.'
              : `${resultat?.correspondances.length ?? 0} dossiers existants ressemblent à la personne saisie.`}{' '}
            Vérifiez avant de créer un nouveau dossier.
          </DialogDescription>
        </DialogHeader>

        {resultat && (resultat.partielle || resultat.limiteeEquipe) && (
          <Alert>
            <AlertDescription>
              {resultat.limiteeEquipe
                ? 'La vérification ne porte que sur les dossiers de vos équipes.'
                : 'Vérification partielle (hors-ligne ou service indisponible) : d’autres dossiers pourraient correspondre.'}
            </AlertDescription>
          </Alert>
        )}

        <ul className="flex flex-col gap-3" aria-label="Dossiers correspondants">
          {resultat?.correspondances.map(({ dossier, score, motifs }) => (
            <li key={dossier.id} className="flex flex-col gap-2 rounded-lg border p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex flex-col">
                  <span className="font-medium">{nomComplet(dossier.identite)}</span>
                  <span className="text-muted-foreground text-sm">
                    <span className="font-mono">{dossier.numero}</span>
                    {dossier.identite.dateNaissance &&
                      ` · né·e le ${formaterDate(dossier.identite.dateNaissance)}`}
                  </span>
                </div>
                <BadgeStatutDossier statut={dossier.statut} />
              </div>
              <p className="text-sm">
                <span className="text-muted-foreground">Ressemblance : </span>
                {score} %<span className="text-muted-foreground"> — </span>
                {motifs.join(' ; ')}
              </p>
              <div>
                <Button asChild variant="outline" className="min-h-11 md:min-h-8">
                  <Link href={lienFicheDossier(dossier.id)}>
                    <ExternalLinkIcon aria-hidden data-icon="inline-start" />
                    Ouvrir le dossier existant
                  </Link>
                </Button>
              </div>
            </li>
          ))}
        </ul>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-justification`}>Justification pour créer quand même</Label>
          <Textarea
            id={`${id}-justification`}
            rows={3}
            maxLength={500}
            value={justification}
            onChange={(e) => setJustification(e.target.value)}
            aria-invalid={tentative && !valide}
            aria-describedby={`${id}-aide${tentative && !valide ? ` ${id}-erreur` : ''}`}
          />
          <p id={`${id}-aide`} className="text-muted-foreground text-xs">
            Obligatoire et journalisée (ex. « Homonyme : date de naissance différente confirmée avec la
            personne »). N’y inscrivez aucun renseignement personnel.
          </p>
          {tentative && !valide && (
            <p id={`${id}-erreur`} className="text-destructive text-sm" role="alert">
              Saisissez une justification d’au moins {LONGUEUR_MIN_JUSTIFICATION} caractères.
            </p>
          )}
        </div>

        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" className="min-h-11 md:min-h-8" onClick={fermer}>
            Revenir au formulaire
          </Button>
          <Button type="button" variant="destructive" className="min-h-11 md:min-h-8" onClick={confirmer}>
            Créer quand même
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
