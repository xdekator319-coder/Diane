'use client';

/**
 * Enveloppe react-hook-form (API « Form » classique de shadcn/ui).
 * Le registre actuel (style radix-nova) ne fournit plus `form` : remplacé par `field`.
 * Ce fichier rétablit l'API connue (Form, FormField, FormItem, FormLabel, FormControl,
 * FormDescription, FormMessage) en s'appuyant sur `Label` et `Slot` de radix-ui.
 * Les deux approches (`form` et `field`) sont utilisables.
 */
import * as React from 'react';
import { Slot } from 'radix-ui';
import {
  Controller,
  FormProvider,
  useFormContext,
  useFormState,
  type ControllerProps,
  type FieldPath,
  type FieldValues,
} from 'react-hook-form';
import { cn } from 'cn';

import { Label } from '@/components/ui/label';

const Form = FormProvider;

type FormFieldContextValue<
  TFieldValues extends FieldValues = FieldValues,
  TName extends FieldPath<TFieldValues> = FieldPath<TFieldValues>,
> = {
  name: TName;
};

const FormFieldContext = React.createContext<FormFieldContextValue | null>(null);

function FormField<
  TFieldValues extends FieldValues = FieldValues,
  TName extends FieldPath<TFieldValues> = FieldPath<TFieldValues>,
  TTransformedValues = TFieldValues,
>({ ...props }: ControllerProps<TFieldValues, TName, TTransformedValues>) {
  return (
    <FormFieldContext.Provider value={{ name: props.name }}>
      <Controller {...props} />
    </FormFieldContext.Provider>
  );
}

type FormItemContextValue = {
  id: string;
  /** Présence effective d'un libellé et d'une description (évite les références ARIA vers des éléments absents). */
  presents: { libelle: boolean; description: boolean };
  signaler: (cle: 'libelle' | 'description', present: boolean) => void;
};

const FormItemContext = React.createContext<FormItemContextValue | null>(null);

function useFormField() {
  const fieldContext = React.useContext(FormFieldContext);
  const itemContext = React.useContext(FormItemContext);
  const { getFieldState } = useFormContext();
  const formState = useFormState({ name: fieldContext?.name });

  if (!fieldContext) {
    throw new Error('useFormField doit être utilisé dans <FormField>.');
  }
  if (!itemContext) {
    throw new Error('useFormField doit être utilisé dans <FormItem>.');
  }

  const fieldState = getFieldState(fieldContext.name, formState);
  const { id, presents, signaler } = itemContext;

  return {
    id,
    presents,
    signaler,
    name: fieldContext.name,
    formItemId: `${id}-form-item`,
    formLabelId: `${id}-form-item-libelle`,
    formDescriptionId: `${id}-form-item-description`,
    formMessageId: `${id}-form-item-message`,
    ...fieldState,
  };
}

function FormItem({ className, ...props }: React.ComponentProps<'div'>) {
  const id = React.useId();
  const [presents, setPresents] = React.useState({ libelle: false, description: false });
  const signaler = React.useCallback((cle: 'libelle' | 'description', present: boolean) => {
    setPresents((p) => (p[cle] === present ? p : { ...p, [cle]: present }));
  }, []);
  const valeur = React.useMemo(() => ({ id, presents, signaler }), [id, presents, signaler]);

  return (
    <FormItemContext.Provider value={valeur}>
      <div data-slot="form-item" className={cn('grid gap-2', className)} {...props} />
    </FormItemContext.Provider>
  );
}

function FormLabel({ className, ...props }: React.ComponentProps<typeof Label>) {
  const { error, formItemId, formLabelId, signaler } = useFormField();
  React.useEffect(() => {
    signaler('libelle', true);
    return () => signaler('libelle', false);
  }, [signaler]);

  return (
    <Label
      data-slot="form-label"
      data-error={!!error}
      className={cn('data-[error=true]:text-destructive', className)}
      id={formLabelId}
      htmlFor={formItemId}
      {...props}
    />
  );
}

function FormControl({ ...props }: React.ComponentProps<typeof Slot.Root>) {
  const { error, formItemId, formLabelId, formDescriptionId, formMessageId, presents } = useFormField();
  // `<label for>` ne nomme pas une `div` (groupe radio, bascules) : `aria-labelledby` nomme tout contrôle (WCAG 1.3.1, 4.1.2).
  const libelle = presents.libelle && !props['aria-label'] ? formLabelId : undefined;
  const decrit =
    [presents.description ? formDescriptionId : null, error?.message ? formMessageId : null]
      .filter(Boolean)
      .join(' ') || undefined;

  return (
    <Slot.Root
      data-slot="form-control"
      id={formItemId}
      aria-labelledby={libelle}
      aria-describedby={decrit}
      aria-invalid={!!error}
      {...props}
    />
  );
}

function FormDescription({ className, ...props }: React.ComponentProps<'p'>) {
  const { formDescriptionId, signaler } = useFormField();
  React.useEffect(() => {
    signaler('description', true);
    return () => signaler('description', false);
  }, [signaler]);

  return (
    <p
      data-slot="form-description"
      id={formDescriptionId}
      className={cn('text-muted-foreground text-sm', className)}
      {...props}
    />
  );
}

function FormMessage({ className, ...props }: React.ComponentProps<'p'>) {
  const { error, formMessageId } = useFormField();
  const body = error ? String(error?.message ?? '') : props.children;

  if (!body) {
    return null;
  }

  return (
    <p
      data-slot="form-message"
      id={formMessageId}
      role="alert"
      className={cn('text-destructive text-sm', className)}
      {...props}
    >
      {body}
    </p>
  );
}

export { useFormField, Form, FormItem, FormLabel, FormControl, FormDescription, FormMessage, FormField };
