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
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';

import {
  correctionCourrielFiche,
  LIBELLES_MOTIF_REFUS,
  LONGUEUR_MAX_PRECISION,
  MOTIFS_REFUS,
  type MotifRefus,
} from './regles';

const CLASSE_BOUTON = 'min-h-11 md:min-h-8';

/**
 * Validation : choix obligatoire de la personne référente. Pré-dossier lié à un compte du portail (N-02) :
 * l'adresse de connexion du compte doit être confirmée avec la personne, et la fiche porter exactement cette
 * adresse (les règles refusent la validation sinon) ; elle est corrigée dans la même écriture si besoin.
 */
export function DialogueValidation({
  ouvert,
  numero,
  compteLie = false,
  courrielFiche = null,
  onOuvertChange,
  onValider,
}: {
  ouvert: boolean;
  numero: string;
  /** La demande a été déposée depuis un compte du portail (`beneficiaireUid` renseigné). */
  compteLie?: boolean;
  /** `coordonnees.courriel` actuel de la fiche. */
  courrielFiche?: string | null;
  onOuvertChange: (o: boolean) => void;
  /** `courrielFiche` : adresse à écrire dans la fiche (compte lié, adresse différente), sinon `null`. */
  onValider: (referentId: string, courrielFiche: string | null) => void;
}) {
  const id = useId();
  const [referentId, setReferentId] = useState<string | null>(null);
  const [tentative, setTentative] = useState(false);
  const [courriel, setCourriel] = useState(courrielFiche ?? '');
  const [confirme, setConfirme] = useState(false);
  const analyse = compteLie ? correctionCourrielFiche(courrielFiche, courriel) : null;
  const courrielInvalide = analyse?.invalide === true;
  const correction = analyse && !analyse.invalide ? analyse.correction : null;

  const fermer = (o: boolean) => {
    if (!o) {
      setReferentId(null);
      setTentative(false);
      setCourriel(courrielFiche ?? '');
      setConfirme(false);
    }
    onOuvertChange(o);
  };

  const valider = () => {
    setTentative(true);
    if (!referentId) return;
    if (compteLie && (courrielInvalide || !confirme)) return;
    onValider(referentId, correction);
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
        <div className="flex flex-col gap-4">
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
          {compteLie && (
            <fieldset className="flex flex-col gap-3 rounded-lg border p-3">
              <legend className="px-1 text-sm font-medium">Compte du portail lié à la demande</legend>
              <p className="text-muted-foreground text-sm">
                Cette demande a été déposée depuis un compte du portail : en validant, la personne qui détient
                ce compte accédera au dossier. La validation n’est acceptée que si le courriel de la fiche est
                exactement l’adresse de connexion de ce compte.
              </p>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={`${id}-courriel`}>
                  Adresse de connexion du compte, confirmée avec la personne
                </Label>
                <Input
                  id={`${id}-courriel`}
                  type="email"
                  autoComplete="off"
                  value={courriel}
                  onChange={(e) => {
                    setCourriel(e.target.value);
                    setConfirme(false);
                  }}
                  aria-invalid={tentative && courrielInvalide}
                  aria-describedby={`${id}-courriel-aide`}
                  className="h-11 md:h-9"
                />
                <p id={`${id}-courriel-aide`} className="text-muted-foreground text-xs">
                  Courriel actuel de la fiche : {courrielFiche ? courrielFiche : 'aucun'}. Demandez à la
                  personne l’adresse avec laquelle elle se connecte au portail.
                  {correction && ' La fiche sera corrigée avec cette adresse lors de la validation.'}
                </p>
                {tentative && courrielInvalide && (
                  <p className="text-destructive text-sm" role="alert">
                    Saisissez une adresse courriel valide.
                  </p>
                )}
              </div>
              <div className="flex items-start gap-3">
                <Checkbox
                  id={`${id}-confirme`}
                  checked={confirme}
                  onCheckedChange={(v) => setConfirme(v === true)}
                  aria-invalid={tentative && !confirme}
                  className="mt-0.5"
                />
                <Label htmlFor={`${id}-confirme`} className="font-normal">
                  J’ai confirmé avec la personne que cette adresse est bien la sienne et celle de son compte
                  du portail.
                </Label>
              </div>
              {tentative && !confirme && (
                <p className="text-destructive text-sm" role="alert">
                  Confirmez l’adresse avec la personne avant de valider.
                </p>
              )}
              <p className="text-muted-foreground text-xs">
                Si ce compte n’est pas celui de la personne, ne validez pas : refusez la demande (ou
                fusionnez-la avec son dossier existant, ce qui détache le compte), puis ouvrez-lui le portail
                depuis la fiche avec « Créer l’accès au portail ».
              </p>
            </fieldset>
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
            La demande est close sans ouverture de dossier. Ses rendez-vous à venir sont annulés et leurs
            créneaux libérés. Le motif est consigné au journal d’audit.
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
