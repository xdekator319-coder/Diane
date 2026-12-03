'use client';

/**
 * Champs de formulaire réutilisés par la fiche (react-hook-form + composants shadcn) : libellé associé,
 * description, message d'erreur annoncé, zones tactiles ≥ 44 px sur mobile.
 */
import type { ComponentProps, ReactNode } from 'react';
import type { Control, FieldPathByValue, FieldValues } from 'react-hook-form';

import { ChampDate } from '@/components/commun';
import { Checkbox } from '@/components/ui/checkbox';
import {
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';

interface Base<T extends FieldValues, V> {
  control: Control<T>;
  name: FieldPathByValue<T, V>;
  libelle: string;
  description?: ReactNode;
  className?: string;
  disabled?: boolean;
}

export function ChampTexte<T extends FieldValues>({
  control,
  name,
  libelle,
  description,
  className,
  disabled,
  ...input
}: Base<T, string> &
  Pick<ComponentProps<typeof Input>, 'type' | 'autoComplete' | 'inputMode' | 'placeholder' | 'maxLength'>) {
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem className={className}>
          <FormLabel>{libelle}</FormLabel>
          <FormControl>
            <Input
              {...input}
              name={field.name}
              ref={field.ref}
              value={String(field.value ?? '')}
              onChange={field.onChange}
              onBlur={field.onBlur}
              disabled={disabled}
              className="min-h-11 md:min-h-8"
            />
          </FormControl>
          {description && <FormDescription>{description}</FormDescription>}
          <FormMessage />
        </FormItem>
      )}
    />
  );
}

export function ChampZoneTexte<T extends FieldValues>({
  control,
  name,
  libelle,
  description,
  className,
  disabled,
  lignes = 3,
  maxLength,
  placeholder,
}: Base<T, string> & { lignes?: number; maxLength?: number; placeholder?: string }) {
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem className={className}>
          <FormLabel>{libelle}</FormLabel>
          <FormControl>
            <Textarea
              name={field.name}
              ref={field.ref}
              value={String(field.value ?? '')}
              onChange={field.onChange}
              onBlur={field.onBlur}
              rows={lignes}
              maxLength={maxLength}
              placeholder={placeholder}
              disabled={disabled}
            />
          </FormControl>
          {description && <FormDescription>{description}</FormDescription>}
          <FormMessage />
        </FormItem>
      )}
    />
  );
}

/** Liste déroulante ; `facultatif` ajoute l'option « Non précisé » (valeur `''`). */
export function ChampSelection<T extends FieldValues>({
  control,
  name,
  libelle,
  description,
  className,
  disabled,
  options,
  facultatif,
}: Base<T, string> & { options: Readonly<Record<string, string>>; facultatif?: boolean }) {
  const AUCUN = '__aucun__';
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem className={className}>
          <FormLabel>{libelle}</FormLabel>
          <Select
            value={String(field.value ?? '') || (facultatif ? AUCUN : '')}
            onValueChange={(v) => field.onChange(v === AUCUN ? '' : v)}
            disabled={disabled}
          >
            <FormControl>
              <SelectTrigger ref={field.ref} onBlur={field.onBlur} className="min-h-11 w-full md:min-h-8">
                <SelectValue placeholder="Choisir…" />
              </SelectTrigger>
            </FormControl>
            <SelectContent>
              {facultatif && <SelectItem value={AUCUN}>Non précisé</SelectItem>}
              {Object.entries(options).map(([valeur, texte]) => (
                <SelectItem key={valeur} value={valeur}>
                  {texte}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {description && <FormDescription>{description}</FormDescription>}
          <FormMessage />
        </FormItem>
      )}
    />
  );
}

/** Case à cocher avec libellé à droite (zone cliquable élargie). */
export function ChampCase<T extends FieldValues>({
  control,
  name,
  libelle,
  description,
  className,
  disabled,
}: Base<T, boolean>) {
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem className={cn('flex min-h-11 flex-row items-start gap-3 md:min-h-8', className)}>
          <FormControl>
            <Checkbox
              ref={field.ref}
              checked={field.value === true}
              onCheckedChange={(v) => field.onChange(v === true)}
              onBlur={field.onBlur}
              disabled={disabled}
              className="mt-0.5"
            />
          </FormControl>
          <div className="grid gap-1">
            <FormLabel className="leading-snug font-normal">{libelle}</FormLabel>
            {description && <FormDescription>{description}</FormDescription>}
            <FormMessage />
          </div>
        </FormItem>
      )}
    />
  );
}

/** Date civile `AAAA-MM-JJ` (`''` = vide). */
export function ChampDateCivile<T extends FieldValues>({
  control,
  name,
  libelle,
  description,
  className,
  disabled,
  min,
  max,
}: Base<T, string> & { min?: string; max?: string }) {
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem className={className}>
          <FormLabel>{libelle}</FormLabel>
          <FormControl>
            <ChampDate
              name={field.name}
              ref={field.ref}
              value={String(field.value ?? '')}
              onChange={(v) => field.onChange(v ?? '')}
              onBlur={field.onBlur}
              min={min}
              max={max}
              disabled={disabled}
              className="min-h-11 md:min-h-8"
            />
          </FormControl>
          {description && <FormDescription>{description}</FormDescription>}
          <FormMessage />
        </FormItem>
      )}
    />
  );
}
