'use client';

import { reponseEffacerDossierSchema, type RequeteEffacerDossier } from '@diane/shared';
import { TriangleAlertIcon } from 'lucide-react';
import { useId, useState } from 'react';
import { toast } from 'sonner';

import { useConfirmation } from '@/components/commun';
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
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { Textarea } from '@/components/ui/textarea';
import { ErreurApi, appelApi } from '@/lib/api';

import { confirmationNumeroValide, effacerJusquaFin, type ProgressionEffacement } from '../logique';

export interface DossierAEffacer {
  id: string;
  numero: string;
}

/**
 * Droit à l'effacement : effacement définitif (superadmin) avec double confirmation (ressaisie du
 * numéro puis confirmation finale), motif obligatoire, et reprise automatique tant que l'API répond
 * `{ termine: false }` (progression affichée). L'API journalise chaque passe (`effacement`).
 */
export function DialogueEffacement({
  dossier,
  surFermeture,
  surTermine,
}: {
  dossier: DossierAEffacer | null;
  surFermeture: () => void;
  surTermine: (id: string) => void;
}) {
  const idMotif = useId();
  const idNumero = useId();
  const confirmer = useConfirmation();
  const [motif, setMotif] = useState('');
  const [numero, setNumero] = useState('');
  const [tentative, setTentative] = useState(false);
  const [progression, setProgression] = useState<ProgressionEffacement | null>(null);
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  const reinitialiser = () => {
    setMotif('');
    setNumero('');
    setTentative(false);
    setProgression(null);
    setErreur(null);
  };
  const fermer = () => {
    if (enCours) return;
    reinitialiser();
    surFermeture();
  };

  if (!dossier) return null;
  const numeroOk = confirmationNumeroValide(numero, dossier.numero);
  const motifOk = motif.trim().length > 0 && motif.trim().length <= 2000;

  const lancer = async () => {
    setTentative(true);
    if (!numeroOk || !motifOk) return;
    const ok = await confirmer({
      titre: `Effacer définitivement le dossier ${dossier.numero} ?`,
      description:
        'Le dossier, toutes ses sous-collections (notes, évaluations, plan, messages…), ses rendez-vous, ses tâches et ses fichiers seront supprimés sans possibilité de récupération. Le compte du portail éventuel sera désactivé. Seule la trace de l’effacement subsistera dans le journal d’audit.',
      libelleConfirmer: 'Effacer définitivement',
      destructif: true,
    });
    if (!ok) return;
    setEnCours(true);
    setErreur(null);
    const corps: RequeteEffacerDossier = { confirmationNumero: numero.trim(), motif: motif.trim() };
    try {
      const fin = await effacerJusquaFin(
        () =>
          appelApi('DELETE', `/admin/dossiers/${encodeURIComponent(dossier.id)}`, {
            corps,
            schema: reponseEffacerDossierSchema,
          }),
        setProgression,
      );
      if (fin.termine) {
        toast.success(
          `Dossier ${dossier.numero} effacé : ${fin.documentsSupprimes} document(s) et ${fin.fichiersSupprimes} fichier(s) supprimés.`,
        );
        reinitialiser();
        surTermine(dossier.id);
      } else {
        setErreur(
          'L’effacement n’a pas pu être terminé (le serveur ne progresse plus). Les éléments déjà supprimés le restent : relancez l’effacement pour le reprendre.',
        );
      }
    } catch (e) {
      setErreur(
        `${e instanceof ErreurApi ? e.message : 'L’effacement a échoué.'} Les éléments déjà supprimés le restent : vous pouvez relancer l’effacement pour le reprendre.`,
      );
    } finally {
      setEnCours(false);
    }
  };

  return (
    <Dialog open onOpenChange={(ouvert) => (!ouvert ? fermer() : undefined)}>
      <DialogContent
        className="sm:max-w-lg"
        onEscapeKeyDown={(e) => (enCours ? e.preventDefault() : undefined)}
        onPointerDownOutside={(e) => (enCours ? e.preventDefault() : undefined)}
      >
        <DialogHeader>
          <DialogTitle>Effacement définitif du dossier {dossier.numero}</DialogTitle>
          <DialogDescription>
            Droit à l’effacement : à n’utiliser que lorsque la loi le permet (aucune obligation de
            conservation en cours, demande de la personne ou fin de la durée de conservation).
          </DialogDescription>
        </DialogHeader>

        <Alert variant="destructive">
          <TriangleAlertIcon aria-hidden />
          <AlertTitle>Action irréversible</AlertTitle>
          <AlertDescription>Aucune sauvegarde n’est conservée par l’application.</AlertDescription>
        </Alert>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor={idMotif}>Motif de l’effacement</Label>
          <Textarea
            id={idMotif}
            value={motif}
            onChange={(e) => setMotif(e.target.value)}
            disabled={enCours}
            maxLength={2000}
            aria-invalid={tentative && !motifOk}
            aria-describedby={tentative && !motifOk ? `${idMotif}-erreur` : undefined}
            placeholder="Ex. : demande écrite de la personne reçue le …, durée de conservation échue"
          />
          {tentative && !motifOk ? (
            <p id={`${idMotif}-erreur`} className="text-destructive text-sm">
              Le motif est obligatoire.
            </p>
          ) : null}
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={idNumero}>
            Pour confirmer, saisissez le numéro du dossier :{' '}
            <span className="font-mono">{dossier.numero}</span>
          </Label>
          <Input
            id={idNumero}
            value={numero}
            onChange={(e) => setNumero(e.target.value)}
            disabled={enCours}
            autoComplete="off"
            spellCheck={false}
            className="h-11 font-mono md:h-9"
            aria-invalid={tentative && !numeroOk}
            aria-describedby={tentative && !numeroOk ? `${idNumero}-erreur` : undefined}
          />
          {tentative && !numeroOk ? (
            <p id={`${idNumero}-erreur`} className="text-destructive text-sm">
              Le numéro saisi ne correspond pas au dossier.
            </p>
          ) : null}
        </div>

        {progression || enCours ? (
          <div className="flex flex-col gap-2" aria-live="polite">
            <Progress value={progression?.termine ? 100 : null} aria-label="Progression de l’effacement" />
            <p className="text-muted-foreground text-sm">
              {progression
                ? `Passe ${progression.passes} : ${progression.documentsSupprimes} document(s) et ${progression.fichiersSupprimes} fichier(s) supprimés${progression.termine ? ' — terminé.' : ', effacement en cours…'}`
                : 'Effacement en cours…'}
            </p>
          </div>
        ) : null}
        {erreur ? (
          <Alert variant="destructive" role="alert">
            <AlertDescription>{erreur}</AlertDescription>
          </Alert>
        ) : null}

        <DialogFooter>
          <Button variant="outline" className="h-11 md:h-9" onClick={fermer} disabled={enCours}>
            Annuler
          </Button>
          <Button
            variant="destructive"
            className="h-11 md:h-9"
            onClick={() => void lancer()}
            disabled={enCours}
          >
            {enCours
              ? 'Effacement en cours…'
              : progression
                ? 'Reprendre l’effacement'
                : 'Effacer définitivement'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
