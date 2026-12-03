'use client';

import {
  DOMAINES,
  HORIZONS_OBJECTIF,
  LIBELLES_DOMAINE,
  LIBELLES_HORIZON_OBJECTIF,
  LIBELLES_STATUT_OBJECTIF,
  objectifSaisieSchema,
  STATUTS_OBJECTIF,
  type Domaine,
  type HorizonObjectif,
  type StatutObjectif,
} from '@diane/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { SparklesIcon } from 'lucide-react';
import { useId, useState } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';

import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';

import type { ValeursEtape, ValeursObjectif } from './logique';

const schema = objectifSaisieSchema.omit({ ordre: true });
type Valeurs = z.input<typeof schema>;

export interface FormulaireObjectifProps {
  valeursInitiales: ValeursObjectif;
  /** Modification d'un objectif existant (le statut devient modifiable). */
  modification: boolean;
  /** Étapes proposées (suggestion) : l'utilisateur coche celles à créer avec l'objectif. */
  etapesProposees?: ValeursEtape[];
  surValider: (valeurs: ValeursObjectif, etapesRetenues: ValeursEtape[]) => void;
  surAnnuler: () => void;
}

/** Objectif personnalisé, co-construit avec la personne (titre, domaine, horizon, partage). */
export function FormulaireObjectif({
  valeursInitiales,
  modification,
  etapesProposees = [],
  surValider,
  surAnnuler,
}: FormulaireObjectifProps) {
  const idBase = useId();
  const [retenues, setRetenues] = useState<boolean[]>(() => etapesProposees.map(() => true));
  const form = useForm<Valeurs, unknown, z.output<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: valeursInitiales,
  });

  return (
    <Form {...form}>
      <form
        noValidate
        className="space-y-5"
        onSubmit={form.handleSubmit((v) =>
          surValider(
            v,
            etapesProposees.filter((_, i) => retenues[i]),
          ),
        )}
      >
        <FormField
          control={form.control}
          name="titre"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Objectif</FormLabel>
              <FormControl>
                <Input
                  {...field}
                  className="min-h-11 md:min-h-9"
                  placeholder="Ex. : Accéder à un logement stable"
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="description"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Description</FormLabel>
              <FormControl>
                <Textarea {...field} value={field.value ?? ''} rows={3} className="text-base md:text-sm" />
              </FormControl>
              <FormDescription>
                Ce que la personne souhaite atteindre, dans ses mots si possible.
              </FormDescription>
              <FormMessage />
            </FormItem>
          )}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField
            control={form.control}
            name="domaine"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Domaine</FormLabel>
                <Select value={field.value} onValueChange={(v) => field.onChange(v as Domaine)}>
                  <FormControl>
                    <SelectTrigger className="min-h-11 w-full md:min-h-9">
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
          {modification && (
            <FormField
              control={form.control}
              name="statut"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Statut</FormLabel>
                  <Select value={field.value} onValueChange={(v) => field.onChange(v as StatutObjectif)}>
                    <FormControl>
                      <SelectTrigger className="min-h-11 w-full md:min-h-9">
                        <SelectValue />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {STATUTS_OBJECTIF.map((s) => (
                        <SelectItem key={s} value={s}>
                          {LIBELLES_STATUT_OBJECTIF[s]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
          )}
        </div>
        <FormField
          control={form.control}
          name="horizon"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Horizon</FormLabel>
              <FormControl>
                <ToggleGroup
                  type="single"
                  variant="outline"
                  spacing={1}
                  className="flex w-full flex-wrap"
                  value={field.value}
                  onValueChange={(v) => v && field.onChange(v as HorizonObjectif)}
                >
                  {HORIZONS_OBJECTIF.map((h) => (
                    <ToggleGroupItem key={h} value={h} className="min-h-11 flex-1 md:min-h-8">
                      {LIBELLES_HORIZON_OBJECTIF[h]}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="partageBeneficiaire"
          render={({ field }) => (
            <FormItem className="flex flex-row items-start gap-3 rounded-md border p-3">
              <FormControl>
                <Switch checked={field.value} onCheckedChange={field.onChange} className="mt-0.5" />
              </FormControl>
              <div className="space-y-1">
                <FormLabel>Partager avec la personne accompagnée</FormLabel>
                <FormDescription>
                  L’objectif apparaîtra sur son portail (si la consultation du plan y est activée). Retirer le
                  partage retire aussi celui de ses étapes.
                </FormDescription>
              </div>
            </FormItem>
          )}
        />

        {etapesProposees.length > 0 && (
          <fieldset className="space-y-2 rounded-md border border-dashed p-3">
            <legend className="flex items-center gap-1 px-1 text-sm font-medium">
              <SparklesIcon aria-hidden className="size-4" /> Étapes proposées
            </legend>
            <p className="text-muted-foreground text-xs">
              Proposition à valider : décochez les étapes à ne pas créer. Vous pourrez les modifier ensuite.
            </p>
            <ul className="space-y-1">
              {etapesProposees.map((e, i) => {
                const id = `${idBase}-etape-${i}`;
                return (
                  <li key={id} className="flex min-h-11 items-center gap-2 md:min-h-8">
                    <Checkbox
                      id={id}
                      checked={retenues[i] ?? false}
                      onCheckedChange={(c) =>
                        setRetenues((r) => r.map((valeur, j) => (j === i ? c === true : valeur)))
                      }
                    />
                    <Label htmlFor={id} className="font-normal">
                      {e.titre}
                    </Label>
                  </li>
                );
              })}
            </ul>
          </fieldset>
        )}

        <div className="bg-background sticky bottom-0 flex flex-col-reverse gap-2 border-t pt-3 pb-1 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" className="min-h-11 md:min-h-9" onClick={surAnnuler}>
            Annuler
          </Button>
          <Button type="submit" className="min-h-11 md:min-h-9">
            {modification ? 'Enregistrer l’objectif' : 'Ajouter l’objectif'}
          </Button>
        </div>
      </form>
    </Form>
  );
}
