'use client';

import type { DocumentDossierAvecId } from '@diane/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/lib/auth';

import { refuserPiece } from '../donnees';
import { schemaRefus, type ValeursRefus } from '../schemaFormulaire';

/** Refus d'une pièce déposée, avec un motif communiqué à la personne. */
export function DialogueRefus({
  dossierId,
  piece,
  ouvert,
  surChangementOuvert,
}: {
  dossierId: string;
  piece: DocumentDossierAvecId;
  ouvert: boolean;
  surChangementOuvert: (ouvert: boolean) => void;
}) {
  const { acteur } = useAuth();
  const form = useForm<ValeursRefus>({ resolver: zodResolver(schemaRefus), defaultValues: { motif: '' } });

  const refuser = ({ motif }: ValeursRefus) => {
    if (!acteur) return;
    refuserPiece(dossierId, piece, acteur.uid, motif);
    toast.success('Pièce refusée', {
      description: piece.visiblePortail ? 'Le motif est visible sur le portail de la personne.' : undefined,
    });
    surChangementOuvert(false);
  };

  return (
    <Dialog open={ouvert} onOpenChange={surChangementOuvert}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Refuser la pièce</DialogTitle>
          <DialogDescription>« {piece.nom} »</DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(refuser)} noValidate className="space-y-4">
            <FormField
              control={form.control}
              name="motif"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Motif du refus</FormLabel>
                  <FormControl>
                    <Textarea
                      {...field}
                      rows={3}
                      maxLength={500}
                      placeholder="Ex. : document illisible, date dépassée…"
                    />
                  </FormControl>
                  <FormDescription>
                    Rédigez-le pour la personne : il s’affiche avec la pièce, qu’elle pourra déposer de
                    nouveau.
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                className="min-h-11 md:min-h-9"
                onClick={() => surChangementOuvert(false)}
              >
                Annuler
              </Button>
              <Button type="submit" variant="destructive" className="min-h-11 md:min-h-9">
                Refuser la pièce
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
