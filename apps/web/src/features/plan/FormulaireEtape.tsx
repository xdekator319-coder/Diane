'use client';

import {
  etapeSaisieSchema,
  LIBELLES_STATUT_ETAPE,
  LIBELLES_TYPE_RESPONSABLE_ETAPE,
  STATUTS_ETAPE,
  TYPES_RESPONSABLE_ETAPE,
  type StatutEtape,
  type TypeResponsableEtape,
} from '@diane/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm, useWatch } from 'react-hook-form';
import type { z } from 'zod';

import { ChampDate, nomMembre, SelecteurMembreEquipe, useMembresEquipe } from '@/components/commun';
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
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';

import type { ValeursEtape } from './logique';

const schema = etapeSaisieSchema.omit({ objectifId: true, ordre: true });
type Valeurs = z.input<typeof schema>;

/** Rôles proposés selon le type de responsable « membre ». */
const ROLES_RESPONSABLE = {
  intervenant: ['intervenant', 'admin', 'superadmin', 'accueil'],
  benevole: ['benevole'],
} as const;

export interface FormulaireEtapeProps {
  valeursInitiales: ValeursEtape;
  modification: boolean;
  /** L'objectif parent est partagé : sinon, l'étape ne peut pas l'être. */
  objectifPartage: boolean;
  surValider: (valeurs: ValeursEtape) => void;
  surAnnuler: () => void;
}

/** Étape actionnable : responsable, échéance cible, ressources nécessaires, statut, partage. */
export function FormulaireEtape({
  valeursInitiales,
  modification,
  objectifPartage,
  surValider,
  surAnnuler,
}: FormulaireEtapeProps) {
  const { parUid } = useMembresEquipe();
  const form = useForm<Valeurs, unknown, z.output<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: {
      ...valeursInitiales,
      partageBeneficiaire: objectifPartage && valeursInitiales.partageBeneficiaire,
    },
  });
  const type = useWatch({ control: form.control, name: 'responsableType' });

  return (
    <Form {...form}>
      <form noValidate className="space-y-5" onSubmit={form.handleSubmit(surValider)}>
        <FormField
          control={form.control}
          name="titre"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Action à réaliser</FormLabel>
              <FormControl>
                <Input
                  {...field}
                  className="min-h-11 md:min-h-9"
                  placeholder="Ex. : Déposer la demande de logement social"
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
              <FormLabel>Précisions</FormLabel>
              <FormControl>
                <Textarea {...field} value={field.value ?? ''} rows={2} className="text-base md:text-sm" />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField
            control={form.control}
            name="responsableType"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Responsable</FormLabel>
                <Select
                  value={field.value}
                  onValueChange={(v) => {
                    field.onChange(v as TypeResponsableEtape);
                    form.setValue('responsableId', undefined);
                    form.setValue('responsableNom', undefined);
                  }}
                >
                  <FormControl>
                    <SelectTrigger className="min-h-11 w-full md:min-h-9">
                      <SelectValue />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent>
                    {TYPES_RESPONSABLE_ETAPE.map((t) => (
                      <SelectItem key={t} value={t}>
                        {LIBELLES_TYPE_RESPONSABLE_ETAPE[t]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <FormMessage />
              </FormItem>
            )}
          />
          {(type === 'intervenant' || type === 'benevole') && (
            <FormField
              control={form.control}
              name="responsableId"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{type === 'intervenant' ? 'Membre de l’équipe' : 'Bénévole'}</FormLabel>
                  <SelecteurMembreEquipe
                    libelle={
                      type === 'intervenant' ? 'Membre de l’équipe responsable' : 'Bénévole responsable'
                    }
                    roles={ROLES_RESPONSABLE[type]}
                    placeholder="Non attribué"
                    valeur={field.value}
                    onChange={(uid) => {
                      field.onChange(uid ?? undefined);
                      const membre = uid ? parUid.get(uid) : undefined;
                      form.setValue('responsableNom', membre ? nomMembre(membre) : undefined);
                    }}
                  />
                  <FormMessage />
                </FormItem>
              )}
            />
          )}
          {type === 'partenaire' && (
            <FormField
              control={form.control}
              name="responsableNom"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Partenaire</FormLabel>
                  <FormControl>
                    <Input
                      {...field}
                      value={field.value ?? ''}
                      className="min-h-11 md:min-h-9"
                      placeholder="Organisme ou personne-ressource"
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          )}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField
            control={form.control}
            name="echeance"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Échéance cible</FormLabel>
                <FormControl>
                  <ChampDate
                    name={field.name}
                    ref={field.ref}
                    onBlur={field.onBlur}
                    value={field.value}
                    onChange={field.onChange}
                    className="md:w-full"
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="statut"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Statut</FormLabel>
                <Select value={field.value} onValueChange={(v) => field.onChange(v as StatutEtape)}>
                  <FormControl>
                    <SelectTrigger className="min-h-11 w-full md:min-h-9">
                      <SelectValue />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent>
                    {STATUTS_ETAPE.map((s) => (
                      <SelectItem key={s} value={s}>
                        {LIBELLES_STATUT_ETAPE[s]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <FormMessage />
              </FormItem>
            )}
          />
        </div>
        <FormField
          control={form.control}
          name="ressources"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Ressources nécessaires</FormLabel>
              <FormControl>
                <Textarea
                  {...field}
                  value={field.value ?? ''}
                  rows={2}
                  className="text-base md:text-sm"
                  placeholder="Documents, transport, interprète, budget…"
                />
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
                <Switch
                  checked={field.value}
                  onCheckedChange={field.onChange}
                  disabled={!objectifPartage}
                  className="mt-0.5"
                />
              </FormControl>
              <div className="space-y-1">
                <FormLabel>Partager avec la personne accompagnée</FormLabel>
                <FormDescription>
                  {objectifPartage
                    ? 'L’étape apparaîtra sur son portail avec l’objectif.'
                    : 'Partagez d’abord l’objectif pour pouvoir partager ses étapes.'}
                </FormDescription>
              </div>
            </FormItem>
          )}
        />
        <div className="bg-background sticky bottom-0 flex flex-col-reverse gap-2 border-t pt-3 pb-1 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" className="min-h-11 md:min-h-9" onClick={surAnnuler}>
            Annuler
          </Button>
          <Button type="submit" className="min-h-11 md:min-h-9">
            {modification ? 'Enregistrer l’étape' : 'Ajouter l’étape'}
          </Button>
        </div>
      </form>
    </Form>
  );
}
