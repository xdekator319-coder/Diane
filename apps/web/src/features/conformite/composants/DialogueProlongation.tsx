'use client';

import { useId, useState } from 'react';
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
import { Textarea } from '@/components/ui/textarea';
import { journaliser } from '@/lib/audit';
import { useActeur } from '@/lib/auth';
import { dateCivileAujourdhui, formaterDate } from '@/lib/dates';
import { champsModification, modifierDocument, nouveauLot, refs, validerLot } from '@/lib/firestore';

import { ajouterAnnees, ajouterJours, validerProlongation } from '../logique';

export interface DossierAProlonger {
  id: string;
  numero: string;
  echeance: string;
}

/**
 * Prolongation de la durée de conservation (superadmin : champ `conservationJusquau` autorisé par les règles),
 * avec justification obligatoire consignée dans le journal d'audit (même lot d'écriture).
 */
export function DialogueProlongation({
  dossier,
  surFermeture,
}: {
  dossier: DossierAProlonger | null;
  surFermeture: () => void;
}) {
  const acteur = useActeur();
  const idDate = useId();
  const idJustification = useId();
  const aujourdhui = dateCivileAujourdhui();
  const [date, setDate] = useState<string | undefined>(undefined);
  const [justification, setJustification] = useState('');
  const [tentative, setTentative] = useState(false);

  if (!dossier) return null;
  const proposition =
    ajouterAnnees(dossier.echeance > aujourdhui ? dossier.echeance : aujourdhui, 1) ?? undefined;
  const valeurDate = date ?? proposition;
  const erreurs = validerProlongation({
    nouvelleEcheance: valeurDate,
    echeanceActuelle: dossier.echeance,
    aujourdhui,
    justification,
  });

  const fermer = () => {
    setDate(undefined);
    setJustification('');
    setTentative(false);
    surFermeture();
  };

  const enregistrer = () => {
    setTentative(true);
    if (erreurs.nouvelleEcheance || erreurs.justification || !valeurDate) return;
    const lot = nouveauLot();
    modifierDocument(
      refs.dossier(dossier.id),
      { conservationJusquau: valeurDate, ...champsModification(acteur.uid) },
      { lot },
    );
    journaliser(
      {
        action: 'modification',
        cible: { type: 'dossier', id: dossier.id, dossierId: dossier.id },
        details: `Prolongation de la conservation du ${dossier.echeance} au ${valeurDate}. Justification : ${justification.trim()}`,
      },
      lot,
    );
    void validerLot(lot, { messageErreur: 'La prolongation n’a pas pu être enregistrée.' });
    toast.success(
      `Conservation du dossier ${dossier.numero} prolongée jusqu’au ${formaterDate(valeurDate)}.`,
    );
    fermer();
  };

  return (
    <Dialog open onOpenChange={(ouvert) => (!ouvert ? fermer() : undefined)}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Prolonger la conservation du dossier {dossier.numero}</DialogTitle>
          <DialogDescription>
            Échéance actuelle : {formaterDate(dossier.echeance)}. Une prolongation doit être justifiée
            (recours en cours, obligation légale, demande de la personne…) ; la justification est consignée au
            journal d’audit.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={idDate}>Nouvelle échéance</Label>
          <ChampDate
            id={idDate}
            value={valeurDate}
            onChange={setDate}
            min={ajouterJours(aujourdhui, 1) ?? undefined}
            className="h-11 md:h-9"
            aria-invalid={tentative && !!erreurs.nouvelleEcheance}
            aria-describedby={tentative && erreurs.nouvelleEcheance ? `${idDate}-erreur` : undefined}
          />
          {tentative && erreurs.nouvelleEcheance ? (
            <p id={`${idDate}-erreur`} className="text-destructive text-sm">
              {erreurs.nouvelleEcheance}
            </p>
          ) : null}
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={idJustification}>Justification</Label>
          <Textarea
            id={idJustification}
            value={justification}
            onChange={(e) => setJustification(e.target.value)}
            maxLength={1500}
            aria-invalid={tentative && !!erreurs.justification}
            aria-describedby={tentative && erreurs.justification ? `${idJustification}-erreur` : undefined}
          />
          {tentative && erreurs.justification ? (
            <p id={`${idJustification}-erreur`} className="text-destructive text-sm">
              {erreurs.justification}
            </p>
          ) : null}
        </div>
        <DialogFooter>
          <Button variant="outline" className="h-11 md:h-9" onClick={fermer}>
            Annuler
          </Button>
          <Button className="h-11 md:h-9" onClick={enregistrer}>
            Prolonger
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
