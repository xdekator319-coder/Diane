'use client';

import type { ReponseRetraitAccesPortail } from '@diane/shared';
import { TriangleAlertIcon } from 'lucide-react';
import { useId, useState } from 'react';

import { SelecteurMembreEquipe } from '@/components/commun';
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { courrielAccesPortail } from '@/features/dossiers/fiche/accesPortail';

import {
  ErreurValidationPreDossier,
  LIBELLES_MOTIF_REFUS,
  LONGUEUR_MAX_PRECISION,
  messageErreurValidationCompte,
  MOTIFS_REFUS,
  type MotifRefus,
} from './regles';

const CLASSE_BOUTON = 'min-h-11 md:min-h-8';

/**
 * Validation : choix obligatoire de la personne référente.
 *
 * Pré-dossier lié à un compte du portail (R-01) : le compte créé en ligne n'est jamais conservé. La validation
 * le supprime (API), puis enregistre la validation. Chaque étape échouée laisse le dialogue ouvert avec un
 * message et un nouvel essai possible (le retrait est idempotent ; un retrait déjà obtenu est repassé pour le
 * bilan).
 *
 * T-01 : la validation n'ouvre jamais le portail. Pour une demande venue du portail (avec ou sans compte
 * encore lié), l'adresse courriel de la fiche a été saisie par l'auteur de la demande : le dialogue le dit et
 * renvoie à la fiche, où l'adresse est confirmée avec la personne avant « Créer l'accès au portail ».
 * À monter seulement quand il est ouvert : `compteLie` est figé à l'ouverture (le retrait le fait passer à faux).
 */
export function DialogueValidation({
  numero,
  compteLie: compteLieInitial = false,
  venuDuPortail = false,
  courrielFiche = null,
  onFermer,
  onValider,
  onValiderAvecCompte,
}: {
  numero: string;
  /** La demande a été déposée depuis un compte du portail (`beneficiaireUid` renseigné). */
  compteLie?: boolean;
  /** `dossier.canal === 'portail'` : coordonnées saisies en ligne par l'auteur de la demande. */
  venuDuPortail?: boolean;
  /** `coordonnees.courriel` actuel de la fiche. */
  courrielFiche?: string | null;
  onFermer: () => void;
  /** Validation directe (sans compte lié). */
  onValider: (referentId: string) => void;
  /**
   * Validation avec compte lié : rejette une `ErreurValidationPreDossier` si l'étape a ou b échoue.
   * `retraitPrecedent` : retrait obtenu lors d'un essai précédent (cumul du bilan).
   */
  onValiderAvecCompte: (
    referentId: string,
    retraitPrecedent: ReponseRetraitAccesPortail | null,
  ) => Promise<void>;
}) {
  const id = useId();
  const [compteLie] = useState(compteLieInitial);
  const [referentId, setReferentId] = useState<string | null>(null);
  const [tentative, setTentative] = useState(false);
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [retraitPrecedent, setRetraitPrecedent] = useState<ReponseRetraitAccesPortail | null>(null);
  const courriel = courrielAccesPortail(courrielFiche);
  const avertirAdresse = venuDuPortail || compteLie;

  const fermer = (o: boolean) => {
    if (!o && !enCours) onFermer();
  };

  const valider = async () => {
    setTentative(true);
    if (!referentId || enCours) return;
    if (!compteLie) {
      onValider(referentId);
      onFermer();
      return;
    }
    setErreur(null);
    setEnCours(true);
    try {
      await onValiderAvecCompte(referentId, retraitPrecedent);
    } catch (e) {
      if (e instanceof ErreurValidationPreDossier) {
        setRetraitPrecedent(e.retrait);
        setErreur(messageErreurValidationCompte(e.etape, e.origine));
      } else {
        setErreur('Erreur inattendue : le pré-dossier n’a pas été validé. Réessayez.');
      }
    } finally {
      setEnCours(false);
    }
  };

  return (
    <Dialog open onOpenChange={fermer}>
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
              <legend className="px-1 text-sm font-medium">Compte du portail créé avec la demande</legend>
              <p className="text-sm">
                Cette demande a été déposée depuis un compte créé en ligne : rien ne garantit qu’il appartient
                à la personne. En validant, ce compte sera <strong>supprimé</strong>.
              </p>
              <ul className="text-muted-foreground flex list-disc flex-col gap-1 pl-5 text-sm">
                <li>Les réservations faites en ligne avec ce compte seront annulées (créneaux libérés).</li>
                <li>
                  Les pièces déposées avec ce compte seront masquées au portail et marquées « provenance non
                  vérifiée » : relisez-les avec la personne.
                </li>
                <li>
                  Les messages écrits avec ce compte restent dans le dossier : relisez-les avec la personne.
                </li>
                <li>
                  Le consentement saisi en ligne sera remis à « absent » : recueillez-le auprès de la
                  personne.
                </li>
              </ul>
            </fieldset>
          )}
          {avertirAdresse && (
            <Alert role="note" id={`${id}-adresse`}>
              <TriangleAlertIcon aria-hidden />
              <AlertTitle>Adresse courriel à confirmer avec la personne</AlertTitle>
              <AlertDescription>
                <p>
                  L’adresse courriel de la fiche
                  {courriel ? (
                    <>
                      {' '}
                      (<strong className="break-all">{courriel}</strong>)
                    </>
                  ) : null}{' '}
                  a été saisie en ligne par l’auteur de la demande, qui n’est pas forcément la personne. La
                  validation n’ouvre pas le portail.
                </p>
                <p>
                  Après la validation, confirmez cette adresse avec la personne elle-même (en personne, ou par
                  téléphone à un numéro connu par une autre voie), puis ouvrez le portail depuis la fiche («
                  Créer l’accès au portail »).
                </p>
              </AlertDescription>
            </Alert>
          )}
          {erreur && (
            <Alert variant="destructive" role="alert">
              <TriangleAlertIcon aria-hidden />
              <AlertTitle>La validation n’est pas terminée</AlertTitle>
              <AlertDescription>{erreur}</AlertDescription>
            </Alert>
          )}
          {enCours && (
            <p className="flex items-center gap-2 text-sm" role="status" aria-live="polite">
              <Spinner aria-hidden />
              Retrait du compte et validation en cours…
            </p>
          )}
        </div>
        <DialogFooter className="gap-2">
          <Button
            type="button"
            variant="outline"
            className={CLASSE_BOUTON}
            onClick={() => fermer(false)}
            disabled={enCours}
          >
            Annuler
          </Button>
          <Button
            type="button"
            className={CLASSE_BOUTON}
            onClick={() => void valider()}
            disabled={enCours}
            aria-describedby={avertirAdresse ? `${id}-adresse` : undefined}
          >
            {!compteLie ? 'Valider l’ouverture' : erreur ? 'Réessayer' : 'Supprimer le compte et valider'}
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
