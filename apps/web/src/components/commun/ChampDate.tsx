'use client';

import type { ComponentProps } from 'react';

import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

export interface ChampDateProps extends Omit<
  ComponentProps<typeof Input>,
  'type' | 'value' | 'defaultValue' | 'onChange'
> {
  /** Date civile `AAAA-MM-JJ` (ou vide). */
  value?: string | null;
  /** Reçoit `AAAA-MM-JJ`, ou `undefined` si le champ est vidé. */
  onChange?: (valeur: string | undefined) => void;
  /** Bornes `AAAA-MM-JJ`. */
  min?: string;
  max?: string;
}

/**
 * Saisie d'une date civile `AAAA-MM-JJ` (sélecteur natif : accessible, clavier, mobile).
 * Compatible react-hook-form :
 * ```tsx
 * <FormField name="dateNaissance" control={form.control} render={({ field }) => (
 *   <FormItem><FormLabel>Date de naissance</FormLabel>
 *     <FormControl><ChampDate {...field} max={dateCivileAujourdhui()} /></FormControl><FormMessage />
 *   </FormItem>)} />
 * ```
 */
export function ChampDate({ value, onChange, className, ...props }: ChampDateProps) {
  return (
    <Input
      type="date"
      inputMode="numeric"
      autoComplete="off"
      {...props}
      value={value ?? ''}
      onChange={(e) => onChange?.(e.target.value === '' ? undefined : e.target.value)}
      className={cn('min-h-11 w-full md:min-h-9 md:w-48', className)}
    />
  );
}
