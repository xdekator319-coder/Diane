'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { DOMAINES, LIBELLES_DOMAINE, type DossierAvecId } from '@diane/shared';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';

import { ChampDate } from '@/components/commun';
import { Button } from '@/components/ui/button';
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import { SelecteurPartenaire } from '@/features/partenaires';
import { useAuth } from '@/lib/auth';
import { dateCivileAujourdhui } from '@/lib/dates';

import { creerOrientation } from '../donnees';
import {
  domaineSuggere,
  formulaireOrientationSchema,
  type FormulaireOrientation as Valeurs,
} from '../logique';

export interface FormulaireOrientationProps {
  dossier: DossierAvecId;
  ouvert: boolean;
  onOuvertChange: (ouvert: boolean) => void;
  /** Appelé avec l'identifiant de l'orientation créée. */
  onCree: (id: string) => void;
}

/** Nouvelle orientation vers un partenaire de l'annuaire. */
export function FormulaireOrientation(props: FormulaireOrientationProps) {
  return (
    <Sheet open={props.ouvert} onOpenChange={props.onOuvertChange}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-xl">
        <SheetHeader>
          <SheetTitle>Nouvelle orientation</SheetTitle>
          <SheetDescription>
            La fiche de liaison se prépare ensuite, après vérification du consentement.
          </SheetDescription>
        </SheetHeader>
        {props.ouvert && <Contenu {...props} />}
      </SheetContent>
    </Sheet>
  );
}

function Contenu({ dossier, onOuvertChange, onCree }: FormulaireOrientationProps) {
  const { acteur } = useAuth();
  const aujourdhui = dateCivileAujourdhui();
  const form = useForm<Valeurs>({
    resolver: zodResolver(formulaireOrientationSchema),
    defaultValues: {
      partenaireId: '',
      partenaireNom: '',
      domaine: domaineSuggere([], dossier.domaines),
      motif: '',
      dateEnvoi: aujourdhui,
    },
  });

  const enregistrer = (v: Valeurs) => {
    if (!acteur) return;
    const [a, m, j] = v.dateEnvoi.split('-').map(Number);
    const id = creerOrientation(acteur, dossier.id, {
      partenaireId: v.partenaireId,
      partenaireNom: v.partenaireNom,
      motif: v.motif,
      domaine: v.domaine,
      dateEnvoi: new Date(a!, m! - 1, j!, 12),
    });
    toast.success('Orientation enregistrée', { description: v.partenaireNom });
    onOuvertChange(false);
    onCree(id);
  };

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(enregistrer)} noValidate className="flex flex-col gap-5 px-4 pb-6">
        <FormField
          control={form.control}
          name="partenaireId"
          render={({ field, fieldState }) => (
            <FormItem>
              <SelecteurPartenaire
                libelle="Partenaire de l’annuaire"
                valeur={field.value || null}
                invalide={fieldState.invalid}
                onChange={(p) => {
                  field.onChange(p.id);
                  form.setValue('partenaireNom', p.nom);
                  form.setValue('domaine', domaineSuggere(p.domaines, dossier.domaines));
                }}
              />
              <FormMessage />
            </FormItem>
          )}
        />

        <FormField
          control={form.control}
          name="domaine"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Domaine</FormLabel>
              <Select value={field.value} onValueChange={field.onChange}>
                <FormControl>
                  <SelectTrigger className="h-11 w-full md:h-9">
                    <SelectValue />
                  </SelectTrigger>
                </FormControl>
                <SelectContent>
                  {DOMAINES.map((d) => (
                    <SelectItem key={d} value={d}>
                      {LIBELLES_DOMAINE[d]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FormMessage />
            </FormItem>
          )}
        />

        <FormField
          control={form.control}
          name="motif"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Motif de l’orientation</FormLabel>
              <FormControl>
                <Textarea {...field} rows={5} maxLength={5000} />
              </FormControl>
              <FormDescription>
                Décrivez la demande faite au partenaire. Ce motif peut être repris dans la fiche de liaison.
              </FormDescription>
              <FormMessage />
            </FormItem>
          )}
        />

        <FormField
          control={form.control}
          name="dateEnvoi"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Date d’envoi</FormLabel>
              <FormControl>
                <ChampDate value={field.value} onChange={(v) => field.onChange(v ?? '')} max={aujourdhui} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        <div className="flex flex-col gap-2 pt-2 sm:flex-row">
          <Button type="submit" className="h-11 flex-1">
            Enregistrer l’orientation
          </Button>
          <Button
            type="button"
            variant="outline"
            className="h-11 flex-1"
            onClick={() => onOuvertChange(false)}
          >
            Annuler
          </Button>
        </div>
      </form>
    </Form>
  );
}
