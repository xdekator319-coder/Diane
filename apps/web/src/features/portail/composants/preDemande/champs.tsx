'use client';

import { useId, type ComponentProps, type ReactNode } from 'react';

import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';

/** Erreurs d'une étape : chemin du champ → message. */
export type Erreurs = Record<string, string>;

function Aide({ id, aide, erreur }: { id: string; aide?: ReactNode; erreur?: string }) {
  return (
    <>
      {aide && (
        <p id={`${id}-aide`} className="text-sm text-muted-foreground">
          {aide}
        </p>
      )}
      {erreur && (
        <p id={`${id}-erreur`} className="text-sm font-medium text-destructive">
          {erreur}
        </p>
      )}
    </>
  );
}

function decrit(id: string, aide: unknown, erreur: unknown): string | undefined {
  return [erreur ? `${id}-erreur` : null, aide ? `${id}-aide` : null].filter(Boolean).join(' ') || undefined;
}

/** Champ texte libellé, avec aide et message d'erreur reliés au champ. */
export function ChampTexte({
  libelle,
  valeur,
  onChange,
  erreur,
  aide,
  facultatif = false,
  multiligne = false,
  className,
  ...props
}: {
  libelle: string;
  valeur: string;
  onChange: (v: string) => void;
  erreur?: string;
  aide?: ReactNode;
  facultatif?: boolean;
  multiligne?: boolean;
  className?: string;
} & Omit<ComponentProps<'input'>, 'value' | 'onChange' | 'className'>) {
  const id = useId();
  const commun = {
    id,
    value: valeur,
    'aria-invalid': erreur ? true : undefined,
    'aria-describedby': decrit(id, aide, erreur),
    'aria-required': facultatif ? undefined : true,
  };
  return (
    <div className={cn('space-y-1.5', className)}>
      <Label htmlFor={id} className="text-base">
        {libelle}
        {facultatif && <span className="font-normal text-muted-foreground"> (facultatif)</span>}
      </Label>
      {multiligne ? (
        <Textarea
          {...commun}
          rows={4}
          maxLength={props.maxLength}
          className="text-base"
          onChange={(e) => onChange(e.target.value)}
        />
      ) : (
        <Input {...props} {...commun} className="h-12 text-base" onChange={(e) => onChange(e.target.value)} />
      )}
      <Aide id={id} aide={aide} erreur={erreur} />
    </div>
  );
}

/** Liste déroulante native (la plus simple à utiliser sur un téléphone). */
export function ChampListe<V extends string>({
  libelle,
  valeur,
  onChange,
  options,
  erreur,
  aide,
  facultatif = false,
  libelleVide = 'Choisir…',
}: {
  libelle: string;
  valeur: V | '';
  onChange: (v: V | '') => void;
  options: readonly { valeur: V; libelle: string }[];
  erreur?: string;
  aide?: ReactNode;
  facultatif?: boolean;
  libelleVide?: string;
}) {
  const id = useId();
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-base">
        {libelle}
        {facultatif && <span className="font-normal text-muted-foreground"> (facultatif)</span>}
      </Label>
      <select
        id={id}
        value={valeur}
        aria-invalid={erreur ? true : undefined}
        aria-describedby={decrit(id, aide, erreur)}
        className="h-12 w-full rounded-md border border-input bg-background px-3 text-base focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none aria-invalid:border-destructive"
        onChange={(e) => onChange(e.target.value as V | '')}
      >
        <option value="">{libelleVide}</option>
        {options.map((o) => (
          <option key={o.valeur} value={o.valeur}>
            {o.libelle}
          </option>
        ))}
      </select>
      <Aide id={id} aide={aide} erreur={erreur} />
    </div>
  );
}

/** Choix unique sous forme de grandes cases. */
export function ChoixUnique<V extends string>({
  legende,
  valeur,
  onChange,
  options,
  erreur,
  facultatif = false,
  colonnes = 2,
}: {
  legende: string;
  valeur: V | '';
  onChange: (v: V) => void;
  options: readonly { valeur: V; libelle: string; description?: string }[];
  erreur?: string;
  facultatif?: boolean;
  colonnes?: 1 | 2 | 3;
}) {
  const id = useId();
  return (
    <fieldset className="space-y-2" aria-describedby={erreur ? `${id}-erreur` : undefined}>
      <legend className="text-base font-medium">
        {legende}
        {facultatif && <span className="font-normal text-muted-foreground"> (facultatif)</span>}
      </legend>
      <RadioGroup
        value={valeur}
        onValueChange={(v) => onChange(v as V)}
        className={cn('grid gap-2', colonnes === 2 && 'sm:grid-cols-2', colonnes === 3 && 'sm:grid-cols-3')}
      >
        {options.map((o) => (
          <Label
            key={o.valeur}
            className="flex min-h-12 cursor-pointer items-start gap-3 rounded-lg border p-3 font-normal has-[[data-state=checked]]:border-primary has-[[data-state=checked]]:bg-primary/5"
          >
            <RadioGroupItem value={o.valeur} className="mt-0.5" />
            <span>
              <span className="block text-base">{o.libelle}</span>
              {o.description && <span className="block text-sm text-muted-foreground">{o.description}</span>}
            </span>
          </Label>
        ))}
      </RadioGroup>
      <Aide id={id} erreur={erreur} />
    </fieldset>
  );
}

/** Choix multiples sous forme de grandes cases à cocher. */
export function ChoixMultiples<V extends string>({
  legende,
  valeurs,
  onChange,
  options,
  erreur,
  aide,
  colonnes = 2,
}: {
  legende: string;
  valeurs: readonly V[];
  onChange: (v: V[]) => void;
  options: readonly { valeur: V; libelle: string; description?: string }[];
  erreur?: string;
  aide?: ReactNode;
  colonnes?: 1 | 2;
}) {
  const id = useId();
  const basculer = (v: V, coche: boolean) =>
    onChange(coche ? [...valeurs.filter((x) => x !== v), v] : valeurs.filter((x) => x !== v));
  return (
    <fieldset className="space-y-2" aria-describedby={decrit(id, aide, erreur)}>
      <legend className="text-base font-medium">{legende}</legend>
      <Aide id={id} aide={aide} />
      <div className={cn('grid gap-2', colonnes === 2 && 'sm:grid-cols-2')}>
        {options.map((o) => (
          <Label
            key={o.valeur}
            className="flex min-h-12 cursor-pointer items-start gap-3 rounded-lg border p-3 font-normal has-[[data-state=checked]]:border-primary has-[[data-state=checked]]:bg-primary/5"
          >
            <Checkbox
              className="mt-0.5 size-5"
              checked={valeurs.includes(o.valeur)}
              onCheckedChange={(c) => basculer(o.valeur, c === true)}
            />
            <span>
              <span className="block text-base">{o.libelle}</span>
              {o.description && <span className="block text-sm text-muted-foreground">{o.description}</span>}
            </span>
          </Label>
        ))}
      </div>
      <Aide id={id} erreur={erreur} />
    </fieldset>
  );
}

/** Case à cocher seule, avec un libellé lisible. */
export function CaseACocher({
  libelle,
  coche,
  onChange,
  erreur,
  description,
}: {
  libelle: ReactNode;
  coche: boolean;
  onChange: (v: boolean) => void;
  erreur?: string;
  description?: ReactNode;
}) {
  const id = useId();
  return (
    <div className="space-y-1">
      <div className="flex items-start gap-3">
        <Checkbox
          id={id}
          className="mt-0.5 size-6"
          checked={coche}
          aria-invalid={erreur ? true : undefined}
          aria-describedby={decrit(id, description, erreur)}
          onCheckedChange={(c) => onChange(c === true)}
        />
        <Label htmlFor={id} className="text-base leading-snug font-normal">
          {libelle}
        </Label>
      </div>
      <div className="pl-9">
        <Aide id={id} aide={description} erreur={erreur} />
      </div>
    </div>
  );
}
