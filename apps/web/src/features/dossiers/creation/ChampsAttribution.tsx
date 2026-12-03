'use client';

import { InfoIcon } from 'lucide-react';
import { useFormContext } from 'react-hook-form';

import { SelecteurMembreEquipe } from '@/components/commun';
import { Alert, AlertDescription } from '@/components/ui/alert';
import {
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';

import type { ChoixInclusion, FormulaireDossier, ModeAttribution } from './formulaire';

const LIBELLES_INCLUSION: Record<ChoixInclusion, string> = {
  referent: 'Je serai la personne référente du dossier',
  membre: 'Je fais partie de l’équipe, sans être référent·e',
  aucun: 'Ne pas m’inscrire (attribution faite plus tard par la coordination)',
};

/**
 * Référent·e et équipe initiale, selon ce que les règles permettent au rôle (voir `modeAttribution`).
 * `inclusionObligatoire` : l'intervenant sans partage d'équipe perdrait l'accès au dossier s'il ne s'y inscrivait pas.
 */
export function ChampsAttribution({
  mode,
  inclusionObligatoire,
}: {
  mode: ModeAttribution;
  inclusionObligatoire: boolean;
}) {
  const { control } = useFormContext<FormulaireDossier>();

  if (mode === 'aucune') {
    return (
      <Alert>
        <InfoIcon aria-hidden />
        <AlertDescription>
          La personne référente sera attribuée par la coordination après l’ouverture du dossier.
        </AlertDescription>
      </Alert>
    );
  }

  if (mode === 'soi') {
    return (
      <FormField
        control={control}
        name="attribution.inclusion"
        render={({ field }) => (
          <FormItem>
            <fieldset>
              <legend className="mb-2 text-sm font-medium">Votre rôle dans ce dossier</legend>
              <RadioGroup value={field.value} onValueChange={field.onChange} className="flex flex-col gap-2">
                {(Object.keys(LIBELLES_INCLUSION) as ChoixInclusion[])
                  .filter((c) => !(inclusionObligatoire && c === 'aucun'))
                  .map((c) => (
                    <div key={c} className="flex min-h-11 items-center gap-2 md:min-h-8">
                      <RadioGroupItem id={`inclusion-${c}`} value={c} />
                      <Label htmlFor={`inclusion-${c}`} className="font-normal">
                        {LIBELLES_INCLUSION[c]}
                      </Label>
                    </div>
                  ))}
              </RadioGroup>
            </fieldset>
            <FormDescription>
              Vous ne pouvez inscrire que vous-même ; d’autres membres pourront être ajoutés par la
              coordination.
            </FormDescription>
            <FormMessage />
          </FormItem>
        )}
      />
    );
  }

  return (
    <div className="flex flex-col gap-4 md:max-w-md">
      <FormField
        control={control}
        name="attribution.referentId"
        render={({ field }) => (
          <FormItem>
            <FormLabel>Personne référente (facultatif)</FormLabel>
            <FormControl>
              <SelecteurMembreEquipe
                libelle="Personne référente"
                roles={['intervenant', 'admin', 'superadmin']}
                placeholder="Aucune pour l’instant"
                valeur={field.value}
                onChange={field.onChange}
              />
            </FormControl>
            {mode === 'referent' && (
              <FormDescription>L’équipe du dossier sera composée de la personne référente.</FormDescription>
            )}
            <FormMessage />
          </FormItem>
        )}
      />
      {mode === 'libre' && (
        <FormField
          control={control}
          name="attribution.equipeIds"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Autres membres de l’équipe (facultatif)</FormLabel>
              <FormControl>
                <SelecteurMembreEquipe
                  multiple
                  libelle="Membres de l’équipe"
                  roles={['intervenant', 'admin', 'superadmin']}
                  placeholder="Aucun"
                  valeur={field.value}
                  onChange={field.onChange}
                />
              </FormControl>
              <FormDescription>La personne référente fait toujours partie de l’équipe.</FormDescription>
              <FormMessage />
            </FormItem>
          )}
        />
      )}
    </div>
  );
}
