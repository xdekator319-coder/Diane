'use client';

import type { CategorieDocument, DocumentDossierAvecId, DossierAvecId } from '@diane/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { InfoIcon } from 'lucide-react';
import { useForm, type DefaultValues } from 'react-hook-form';
import { toast } from 'sonner';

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
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/lib/auth';

import { creerPiece, modifierPiece } from '../donnees';
import { schemaFormulairePiece, type PieceValidee, type ValeursFormulairePiece } from '../schemaFormulaire';
import { ChampsMetadonnees } from './ChampsMetadonnees';

export type ModeMetadonnees = { type: 'demande' } | { type: 'modification'; piece: DocumentDossierAvecId };

function valeursDepart(mode: ModeMetadonnees): DefaultValues<ValeursFormulairePiece> {
  if (mode.type === 'demande') return { pieces: [{ nom: '' }], description: '', visiblePortail: true };
  const { piece } = mode;
  return {
    pieces: [{ nom: piece.nom }],
    categorie: piece.categorie,
    description: piece.description ?? '',
    dateExpiration: piece.dateExpiration,
    visiblePortail: piece.visiblePortail,
  };
}

/**
 * Demande d'une pièce à la personne (statut `demande`, visible sur son portail) ou modification des
 * métadonnées d'une pièce (renommer, reclasser dans les classes permises, note, échéance, visibilité).
 */
export function DialogueMetadonnees({
  dossier,
  mode,
  categories,
  depotPortailActif,
  ouvert,
  surChangementOuvert,
}: {
  dossier: DossierAvecId;
  mode: ModeMetadonnees;
  categories: readonly CategorieDocument[];
  /** Module `depotPieces` du portail actif (sinon la personne ne pourra pas déposer la pièce demandée). */
  depotPortailActif: boolean;
  ouvert: boolean;
  surChangementOuvert: (ouvert: boolean) => void;
}) {
  const { acteur } = useAuth();
  const form = useForm<ValeursFormulairePiece, unknown, PieceValidee>({
    resolver: zodResolver(schemaFormulairePiece),
    defaultValues: valeursDepart(mode),
  });

  const enregistrer = (v: PieceValidee) => {
    if (!acteur) return;
    const saisie = {
      nom: v.pieces[0]!.nom,
      categorie: v.categorie,
      description: v.description,
      dateExpiration: v.dateExpiration,
      visiblePortail: v.visiblePortail,
    };
    if (mode.type === 'demande') {
      creerPiece(dossier.id, acteur.uid, saisie, 'demande', { beneficiaireUid: dossier.beneficiaireUid });
      toast.success('Pièce demandée', { description: 'La demande apparaît sur le portail de la personne.' });
    } else {
      modifierPiece(dossier.id, mode.piece, acteur.uid, saisie);
      toast.success('Pièce modifiée');
    }
    surChangementOuvert(false);
  };

  const demande = mode.type === 'demande';
  const sansPortail = demande && (dossier.beneficiaireUid === null || !depotPortailActif);

  return (
    <Dialog open={ouvert} onOpenChange={surChangementOuvert}>
      <DialogContent className="max-h-[95dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{demande ? 'Demander une pièce' : 'Modifier la pièce'}</DialogTitle>
          <DialogDescription>
            {demande
              ? 'La personne verra la demande sur son portail et pourra y déposer le fichier.'
              : 'Renommez, reclassez ou complétez les informations de la pièce.'}
          </DialogDescription>
        </DialogHeader>

        {sansPortail && (
          <Alert>
            <InfoIcon aria-hidden />
            <AlertDescription>
              {dossier.beneficiaireUid === null
                ? 'La personne n’a pas encore d’accès au portail : la demande y sera visible dès son ouverture. Vous pourrez aussi téléverser la pièce vous-même.'
                : 'Le dépôt de pièces sur le portail est actuellement désactivé : la personne verra la demande, mais ne pourra pas déposer le fichier en ligne.'}
            </AlertDescription>
          </Alert>
        )}

        <Form {...form}>
          <form onSubmit={form.handleSubmit(enregistrer)} noValidate className="space-y-4">
            <FormField
              control={form.control}
              name="pieces.0.nom"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{demande ? 'Pièce demandée' : 'Nom de la pièce'}</FormLabel>
                  <FormControl>
                    <Input
                      {...field}
                      maxLength={200}
                      className="min-h-11 md:min-h-9"
                      placeholder={demande ? 'Ex. : avis de cotisation 2026' : undefined}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <ChampsMetadonnees control={form.control} categories={categories} mode={mode.type} />
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                className="min-h-11 md:min-h-9"
                onClick={() => surChangementOuvert(false)}
              >
                Annuler
              </Button>
              <Button type="submit" className="min-h-11 md:min-h-9">
                {demande ? 'Envoyer la demande' : 'Enregistrer'}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
