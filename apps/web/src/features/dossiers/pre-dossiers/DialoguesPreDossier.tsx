'use client';

import { useId, useState } from 'react';

import { SelecteurMembreEquipe } from '@/components/commun';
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';

import { LIBELLES_MOTIF_REFUS, LONGUEUR_MAX_PRECISION, MOTIFS_REFUS, type MotifRefus } from './regles';

const CLASSE_BOUTON = 'min-h-11 md:min-h-8';

/** Validation : choix obligatoire de la personne référente. */
export function DialogueValidation({
  ouvert,
  numero,
  onOuvertChange,
  onValider,
}: {
  ouvert: boolean;
  numero: string;
  onOuvertChange: (o: boolean) => void;
  onValider: (referentId: string) => void;
}) {
  const id = useId();
  const [referentId, setReferentId] = useState<string | null>(null);
  const [tentative, setTentative] = useState(false);

  const fermer = (o: boolean) => {
    if (!o) {
      setReferentId(null);
      setTentative(false);
    }
    onOuvertChange(o);
  };

  const valider = () => {
    setTentative(true);
    if (!referentId) return;
    onValider(referentId);
    fermer(false);
  };

  return (
    <Dialog open={ouvert} onOpenChange={fermer}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Valider le pré-dossier {numero}</DialogTitle>
          <DialogDescription>
            Le dossier devient actif et la personne référente choisie est ajoutée à son équipe. Elle en est
            avisée par une notification.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-referent`}>Personne référente</Label>
          <SelecteurMembreEquipe
            id={`${id}-referent`}
            libelle="Personne référente"
            roles={['intervenant', 'admin', 'superadmin']}
            valeur={referentId}
            onChange={setReferentId}
            aria-invalid={tentative && !referentId}
          />
          {tentative && !referentId && (
            <p className="text-destructive text-sm" role="alert">
              Choisissez la personne référente du dossier.
            </p>
          )}
        </div>
        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" className={CLASSE_BOUTON} onClick={() => fermer(false)}>
            Annuler
          </Button>
          <Button type="button" className={CLASSE_BOUTON} onClick={valider}>
            Valider l’ouverture
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Refus : motif normalisé obligatoire, précision facultative (journalisée). */
export function DialogueRefus({
  ouvert,
  numero,
  onOuvertChange,
  onRefuser,
}: {
  ouvert: boolean;
  numero: string;
  onOuvertChange: (o: boolean) => void;
  onRefuser: (motif: MotifRefus, precision: string) => void;
}) {
  const id = useId();
  const [motif, setMotif] = useState<MotifRefus | null>(null);
  const [precision, setPrecision] = useState('');
  const [tentative, setTentative] = useState(false);
  const precisionRequise = motif === 'autre';
  const valide = motif !== null && (!precisionRequise || precision.trim().length > 0);

  const fermer = (o: boolean) => {
    if (!o) {
      setMotif(null);
      setPrecision('');
      setTentative(false);
    }
    onOuvertChange(o);
  };

  const refuser = () => {
    setTentative(true);
    if (!valide || !motif) return;
    onRefuser(motif, precision);
    fermer(false);
  };

  return (
    <Dialog open={ouvert} onOpenChange={fermer}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Refuser le pré-dossier {numero}</DialogTitle>
          <DialogDescription>
            La demande est close sans ouverture de dossier. Le motif est consigné au journal d’audit.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-motif`}>Motif du refus</Label>
            <Select value={motif ?? undefined} onValueChange={(v) => setMotif(v as MotifRefus)}>
              <SelectTrigger
                id={`${id}-motif`}
                className="min-h-11 w-full md:min-h-9"
                aria-invalid={tentative && motif === null}
              >
                <SelectValue placeholder="Choisir un motif" />
              </SelectTrigger>
              <SelectContent>
                {MOTIFS_REFUS.map((m) => (
                  <SelectItem key={m} value={m}>
                    {LIBELLES_MOTIF_REFUS[m]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {tentative && motif === null && (
              <p className="text-destructive text-sm" role="alert">
                Choisissez un motif.
              </p>
            )}
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-precision`}>Précision{precisionRequise ? '' : ' (facultatif)'}</Label>
            <Textarea
              id={`${id}-precision`}
              rows={3}
              maxLength={LONGUEUR_MAX_PRECISION}
              value={precision}
              onChange={(e) => setPrecision(e.target.value)}
              aria-invalid={tentative && precisionRequise && !precision.trim()}
              aria-describedby={`${id}-precision-aide`}
            />
            <p id={`${id}-precision-aide`} className="text-muted-foreground text-xs">
              Journalisée : n’y inscrivez aucun renseignement personnel.
            </p>
            {tentative && precisionRequise && !precision.trim() && (
              <p className="text-destructive text-sm" role="alert">
                Précisez le motif.
              </p>
            )}
          </div>
        </div>
        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" className={CLASSE_BOUTON} onClick={() => fermer(false)}>
            Annuler
          </Button>
          <Button type="button" variant="destructive" className={CLASSE_BOUTON} onClick={refuser}>
            Refuser la demande
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
