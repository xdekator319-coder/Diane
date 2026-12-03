'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  CATEGORIES_PARTENAIRE,
  DOMAINES,
  LIBELLES_CATEGORIE_PARTENAIRE,
  LIBELLES_DOMAINE,
} from '@diane/shared';
import { PlusIcon, Trash2Icon } from 'lucide-react';
import { useFieldArray, useForm, type Control, type FieldPath } from 'react-hook-form';
import { toast } from 'sonner';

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
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/lib/auth';

import { creerPartenaire, modifierPartenaire } from '../donnees';
import {
  formulairePartenaireSchema,
  valeursFormulairePartenaire,
  versSaisiePartenaire,
  type FormulairePartenaire as Valeurs,
  type FormulairePartenaireEntree as Entree,
  type PartenaireAvecId,
} from '../logique';

export interface FormulairePartenaireProps {
  ouvert: boolean;
  onOuvertChange: (ouvert: boolean) => void;
  /** Partenaire modifié (absent : création). */
  partenaire?: PartenaireAvecId | null;
  /** Appelé après l'enregistrement (identifiant du partenaire). */
  onEnregistre?: (id: string) => void;
}

/** Création ou modification d'une fiche partenaire. */
export function FormulairePartenaire(props: FormulairePartenaireProps) {
  return (
    <Sheet open={props.ouvert} onOpenChange={props.onOuvertChange}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-xl">
        <SheetHeader>
          <SheetTitle>{props.partenaire ? 'Modifier le partenaire' : 'Nouveau partenaire'}</SheetTitle>
          <SheetDescription>Annuaire partagé par toute l’équipe.</SheetDescription>
        </SheetHeader>
        {props.ouvert && <Contenu key={props.partenaire?.id ?? 'nouveau'} {...props} />}
      </SheetContent>
    </Sheet>
  );
}

type ChampTexte = Extract<
  FieldPath<Entree>,
  | 'nom'
  | 'description'
  | 'criteresAdmissibilite'
  | 'territoire'
  | 'adresse'
  | 'telephone'
  | 'courriel'
  | 'siteWeb'
  | 'horaires'
  | `contacts.${number}.${'nom' | 'fonction' | 'telephone' | 'courriel'}`
>;

function ChampSimple({
  control,
  name,
  libelle,
  multiligne,
  description,
  type = 'text',
  autoComplete = 'off',
}: {
  control: Control<Entree, unknown, Valeurs>;
  name: ChampTexte;
  libelle: string;
  multiligne?: boolean;
  description?: string;
  type?: 'text' | 'tel' | 'email' | 'url';
  autoComplete?: string;
}) {
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem>
          <FormLabel>{libelle}</FormLabel>
          <FormControl>
            {multiligne ? (
              <Textarea
                name={field.name}
                ref={field.ref}
                onBlur={field.onBlur}
                value={String(field.value ?? '')}
                onChange={field.onChange}
                rows={3}
                maxLength={2000}
              />
            ) : (
              <Input
                name={field.name}
                ref={field.ref}
                onBlur={field.onBlur}
                value={String(field.value ?? '')}
                onChange={field.onChange}
                type={type}
                autoComplete={autoComplete}
                className="h-11 md:h-9"
              />
            )}
          </FormControl>
          {description && <FormDescription>{description}</FormDescription>}
          <FormMessage />
        </FormItem>
      )}
    />
  );
}

function Contenu({ partenaire, onOuvertChange, onEnregistre }: FormulairePartenaireProps) {
  const { acteur } = useAuth();
  const form = useForm<Entree, unknown, Valeurs>({
    resolver: zodResolver(formulairePartenaireSchema),
    defaultValues: valeursFormulairePartenaire(partenaire),
  });
  const contacts = useFieldArray({ control: form.control, name: 'contacts' });

  const enregistrer = (v: Valeurs) => {
    if (!acteur) return;
    const saisie = versSaisiePartenaire(v);
    let id: string;
    if (partenaire) {
      modifierPartenaire(acteur, partenaire.id, saisie);
      id = partenaire.id;
      toast.success('Fiche partenaire mise à jour');
    } else {
      id = creerPartenaire(acteur, saisie);
      toast.success('Partenaire ajouté à l’annuaire');
    }
    onEnregistre?.(id);
    onOuvertChange(false);
  };

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(enregistrer)} noValidate className="flex flex-col gap-5 px-4 pb-6">
        <ChampSimple
          control={form.control}
          name="nom"
          libelle="Nom de l’organisme"
          autoComplete="organization"
        />

        <FormField
          control={form.control}
          name="categories"
          render={({ field }) => (
            <FormItem>
              <fieldset className="flex flex-col gap-2">
                <legend className="mb-1 text-sm font-medium">Catégories</legend>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {CATEGORIES_PARTENAIRE.map((c) => (
                    <Label key={c} className="flex min-h-11 items-center gap-2 font-normal md:min-h-8">
                      <Checkbox
                        checked={field.value.includes(c)}
                        onCheckedChange={(coche) =>
                          field.onChange(coche ? [...field.value, c] : field.value.filter((x) => x !== c))
                        }
                      />
                      {LIBELLES_CATEGORIE_PARTENAIRE[c]}
                    </Label>
                  ))}
                </div>
              </fieldset>
              <FormMessage />
            </FormItem>
          )}
        />

        <FormField
          control={form.control}
          name="domaines"
          render={({ field }) => (
            <FormItem>
              <fieldset className="flex flex-col gap-2">
                <legend className="mb-1 text-sm font-medium">Domaines d’accompagnement (facultatif)</legend>
                <div className="grid grid-cols-1 gap-2">
                  {DOMAINES.map((d) => (
                    <Label key={d} className="flex min-h-11 items-center gap-2 font-normal md:min-h-8">
                      <Checkbox
                        checked={field.value.includes(d)}
                        onCheckedChange={(coche) =>
                          field.onChange(coche ? [...field.value, d] : field.value.filter((x) => x !== d))
                        }
                      />
                      {LIBELLES_DOMAINE[d]}
                    </Label>
                  ))}
                </div>
              </fieldset>
              <FormMessage />
            </FormItem>
          )}
        />

        <ChampSimple
          control={form.control}
          name="description"
          libelle="Services offerts (facultatif)"
          multiligne
        />
        <ChampSimple
          control={form.control}
          name="criteresAdmissibilite"
          libelle="Critères d’admissibilité (facultatif)"
          multiligne
          description="Âge, territoire, situation, documents requis, délais…"
        />
        <ChampSimple control={form.control} name="horaires" libelle="Horaires (facultatif)" multiligne />
        <ChampSimple control={form.control} name="territoire" libelle="Territoire desservi (facultatif)" />
        <ChampSimple
          control={form.control}
          name="adresse"
          libelle="Adresse (facultatif)"
          multiligne
          autoComplete="street-address"
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <ChampSimple control={form.control} name="telephone" libelle="Téléphone (facultatif)" type="tel" />
          <ChampSimple control={form.control} name="courriel" libelle="Courriel (facultatif)" type="email" />
        </div>
        <ChampSimple
          control={form.control}
          name="siteWeb"
          libelle="Site web (facultatif)"
          type="url"
          description="Adresse complète commençant par https://"
        />

        <fieldset className="flex flex-col gap-3">
          <legend className="mb-1 text-sm font-medium">Personnes-ressources</legend>
          {contacts.fields.length === 0 && (
            <p className="text-muted-foreground text-sm">Aucune personne-ressource pour l’instant.</p>
          )}
          {contacts.fields.map((champ, i) => (
            <div key={champ.id} className="flex flex-col gap-3 rounded-lg border p-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <ChampSimple control={form.control} name={`contacts.${i}.nom`} libelle="Nom" />
                <ChampSimple
                  control={form.control}
                  name={`contacts.${i}.fonction`}
                  libelle="Fonction (facultatif)"
                />
                <ChampSimple
                  control={form.control}
                  name={`contacts.${i}.telephone`}
                  libelle="Téléphone (facultatif)"
                  type="tel"
                />
                <ChampSimple
                  control={form.control}
                  name={`contacts.${i}.courriel`}
                  libelle="Courriel (facultatif)"
                  type="email"
                />
              </div>
              <Button
                type="button"
                variant="ghost"
                className="h-11 self-start md:h-8"
                onClick={() => contacts.remove(i)}
              >
                <Trash2Icon aria-hidden /> Retirer cette personne
              </Button>
            </div>
          ))}
          <Button
            type="button"
            variant="outline"
            className="h-11 self-start md:h-9"
            disabled={contacts.fields.length >= 50}
            onClick={() => contacts.append({ nom: '', fonction: '', telephone: '', courriel: '' })}
          >
            <PlusIcon aria-hidden /> Ajouter une personne-ressource
          </Button>
        </fieldset>

        <FormField
          control={form.control}
          name="actif"
          render={({ field }) => (
            <FormItem>
              <Label className="flex min-h-11 items-center gap-2 font-normal">
                <Checkbox checked={field.value} onCheckedChange={(c) => field.onChange(c === true)} />
                Partenaire actif (proposé pour les nouvelles orientations)
              </Label>
            </FormItem>
          )}
        />

        <div className="flex flex-col gap-2 pt-2 sm:flex-row">
          <Button type="submit" className="h-11 flex-1">
            Enregistrer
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
