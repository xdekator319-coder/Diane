'use client';

import {
  LIBELLES_CATEGORIE_DOCUMENT,
  LIBELLES_SENSIBILITE_DOCUMENT,
  SENSIBILITE_PAR_CATEGORIE,
  type CategorieDocument,
} from '@diane/shared';
import type { Control } from 'react-hook-form';

import { ChampDate } from '@/components/commun';
import {
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';

import type { PieceValidee, ValeursFormulairePiece } from '../schemaFormulaire';

/**
 * Champs communs : catégorie (limitée aux classes de sensibilité accessibles), note descriptive,
 * date d'expiration, visibilité sur le portail.
 */
export function ChampsMetadonnees({
  control,
  categories,
  mode,
}: {
  control: Control<ValeursFormulairePiece, unknown, PieceValidee>;
  categories: readonly CategorieDocument[];
  /** `demande` : pas de date d'expiration ni de choix de visibilité (toujours visible sur le portail). */
  mode: 'depot' | 'demande' | 'modification';
}) {
  return (
    <>
      <FormField
        control={control}
        name="categorie"
        render={({ field }) => (
          <FormItem>
            <FormLabel>Catégorie</FormLabel>
            <Select value={field.value ?? ''} onValueChange={(v) => field.onChange(v as CategorieDocument)}>
              <FormControl>
                <SelectTrigger className="min-h-11 w-full md:min-h-9">
                  <SelectValue placeholder="Choisir une catégorie" />
                </SelectTrigger>
              </FormControl>
              <SelectContent>
                {categories.map((c) => (
                  <SelectItem key={c} value={c}>
                    {LIBELLES_CATEGORIE_DOCUMENT[c]}
                    <span className="text-muted-foreground">
                      {' '}
                      · {LIBELLES_SENSIBILITE_DOCUMENT[SENSIBILITE_PAR_CATEGORIE[c]]}
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <FormDescription>
              Les pièces « Sensible » (revenus, santé, décisions…) ne sont visibles que par l’équipe du
              dossier et les personnes habilitées.
            </FormDescription>
            <FormMessage />
          </FormItem>
        )}
      />

      <FormField
        control={control}
        name="description"
        render={({ field }) => (
          <FormItem>
            <FormLabel>
              {mode === 'demande'
                ? 'Précisions pour la personne (facultatif)'
                : 'Note descriptive (facultatif)'}
            </FormLabel>
            <FormControl>
              <Textarea {...field} rows={3} maxLength={2000} />
            </FormControl>
            {mode === 'demande' && (
              <FormDescription>
                Ce texte s’affiche sur le portail de la personne avec la demande.
              </FormDescription>
            )}
            <FormMessage />
          </FormItem>
        )}
      />

      {mode !== 'demande' && (
        <FormField
          control={control}
          name="dateExpiration"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Date d’expiration (facultatif)</FormLabel>
              <FormControl>
                <ChampDate
                  value={field.value}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  name={field.name}
                  ref={field.ref}
                />
              </FormControl>
              <FormDescription>
                Pièce d’identité, bail, attestation de droits… Une alerte est émise avant l’échéance.
              </FormDescription>
              <FormMessage />
            </FormItem>
          )}
        />
      )}

      {mode !== 'demande' && (
        <FormField
          control={control}
          name="visiblePortail"
          render={({ field }) => (
            <FormItem className="flex flex-row items-start justify-between gap-4 rounded-lg border p-3">
              <div className="space-y-1">
                <FormLabel>Visible sur le portail de la personne</FormLabel>
                <FormDescription>
                  La personne accompagnée pourra consulter cette pièce depuis son portail.
                </FormDescription>
              </div>
              <FormControl>
                <Switch checked={field.value} onCheckedChange={field.onChange} />
              </FormControl>
            </FormItem>
          )}
        />
      )}
    </>
  );
}
