'use client';

import {
  DOMAINES,
  GENRES,
  LIBELLES_DOMAINE,
  LIBELLES_GENRE,
  LIBELLES_PREFERENCE_CONTACT,
  LIBELLES_PROVINCE,
  LIBELLES_SITUATION_MATRIMONIALE,
  LIBELLES_TYPE_TELEPHONE,
  PREFERENCES_CONTACT,
  PROVINCES,
  SITUATIONS_MATRIMONIALES,
  TYPES_TELEPHONE,
  type Domaine,
} from '@diane/shared';
import { PlusIcon, Trash2Icon } from 'lucide-react';
import { useFieldArray, useFormContext, useWatch } from 'react-hook-form';

import { ChampDate } from '@/components/commun';
import { Button } from '@/components/ui/button';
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
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { dateCivileAujourdhui } from '@/lib/dates';

import { ChampListeTextes } from './ChampListeTextes';
import type { FormulaireDossier } from './formulaire';

const CLASSE_CHAMP = 'min-h-11 md:min-h-9';
/** Valeur technique de l'option « non précisé » des listes facultatives (Radix interdit la valeur vide). */
const AUCUN = '__aucun__';

const LANGUES_SUGGEREES = [
  'Français',
  'Anglais',
  'Espagnol',
  'Arabe',
  'Créole haïtien',
  'Mandarin',
  'Portugais',
  'Persan',
  'Tagalog',
  'Ukrainien',
  'Russe',
  'Langue des signes québécoise',
] as const;

interface ListeFacultativeProps<V extends string> {
  id?: string;
  valeur: V | '';
  onChange: (v: V | '') => void;
  options: readonly V[];
  libelles: Record<V, string>;
  libelleAucun?: string;
}

/** Liste déroulante dont la valeur vide est représentée par une option « non précisé ». */
function ListeFacultative<V extends string>({
  id,
  valeur,
  onChange,
  options,
  libelles,
  libelleAucun = 'Non précisé',
  ...aria
}: ListeFacultativeProps<V> & { 'aria-describedby'?: string; 'aria-invalid'?: boolean }) {
  return (
    <Select
      value={valeur === '' ? AUCUN : valeur}
      onValueChange={(v) => onChange(v === AUCUN ? '' : (v as V))}
    >
      <SelectTrigger id={id} className={`${CLASSE_CHAMP} w-full`} {...aria}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={AUCUN}>{libelleAucun}</SelectItem>
        {options.map((o) => (
          <SelectItem key={o} value={o}>
            {libelles[o]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

// ---------------------------------------------------------------------------
// État civil
// ---------------------------------------------------------------------------

/** Nom, prénom et date de naissance ; en ouverture complète : nom d'usage, lieu, genre, langues, interprétariat. */
export function ChampsEtatCivil({ complet }: { complet: boolean }) {
  const { control } = useFormContext<FormulaireDossier>();
  const interpretariat = useWatch({ control, name: 'interpretariat' });

  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
      <FormField
        control={control}
        name="nom"
        render={({ field }) => (
          <FormItem>
            <FormLabel>Nom</FormLabel>
            <FormControl>
              <Input autoComplete="off" className={CLASSE_CHAMP} aria-required {...field} />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />
      <FormField
        control={control}
        name="prenom"
        render={({ field }) => (
          <FormItem>
            <FormLabel>Prénom</FormLabel>
            <FormControl>
              <Input autoComplete="off" className={CLASSE_CHAMP} aria-required {...field} />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />
      {complet && (
        <FormField
          control={control}
          name="nomUsage"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Nom d’usage (facultatif)</FormLabel>
              <FormControl>
                <Input autoComplete="off" className={CLASSE_CHAMP} {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
      )}
      <FormField
        control={control}
        name="dateNaissance"
        render={({ field }) => (
          <FormItem>
            <FormLabel>Date de naissance (facultatif)</FormLabel>
            <FormControl>
              <ChampDate
                name={field.name}
                ref={field.ref}
                onBlur={field.onBlur}
                value={field.value}
                onChange={(v) => field.onChange(v ?? '')}
                max={dateCivileAujourdhui()}
                min="1900-01-01"
              />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />
      {complet && (
        <>
          <FormField
            control={control}
            name="lieuNaissance"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Lieu de naissance (facultatif)</FormLabel>
                <FormControl>
                  <Input autoComplete="off" className={CLASSE_CHAMP} {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={control}
            name="genre"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Genre (facultatif)</FormLabel>
                <FormControl>
                  <ListeFacultative
                    valeur={field.value}
                    onChange={field.onChange}
                    options={GENRES}
                    libelles={LIBELLES_GENRE}
                    libelleAucun="Non renseigné"
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={control}
            name="langues"
            render={({ field }) => (
              <FormItem className="md:col-span-2">
                <FormLabel>Langues parlées</FormLabel>
                <FormControl>
                  <ChampListeTextes
                    valeur={field.value}
                    onChange={field.onChange}
                    suggestions={LANGUES_SUGGEREES}
                    libelleListe="Langues ajoutées"
                    libelleRetrait={(v) => `Retirer la langue ${v}`}
                  />
                </FormControl>
                <FormDescription>Saisissez une langue puis appuyez sur Entrée.</FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={control}
            name="interpretariat"
            render={({ field }) => (
              <FormItem className="flex flex-row items-center gap-2 md:col-span-2">
                <FormControl>
                  <Checkbox checked={field.value} onCheckedChange={(v) => field.onChange(v === true)} />
                </FormControl>
                <FormLabel className="font-normal">Besoin d’un service d’interprétariat</FormLabel>
              </FormItem>
            )}
          />
          {interpretariat && (
            <FormField
              control={control}
              name="langueInterpretariat"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Langue d’interprétariat</FormLabel>
                  <FormControl>
                    <Input autoComplete="off" className={CLASSE_CHAMP} {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          )}
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Coordonnées
// ---------------------------------------------------------------------------

function TelephoneUnique() {
  const { control } = useFormContext<FormulaireDossier>();
  return (
    <FormField
      control={control}
      name="telephones.0.numero"
      render={({ field }) => (
        <FormItem>
          <FormLabel>Téléphone (facultatif)</FormLabel>
          <FormControl>
            <Input type="tel" inputMode="tel" autoComplete="off" className={CLASSE_CHAMP} {...field} />
          </FormControl>
          <FormMessage />
        </FormItem>
      )}
    />
  );
}

function ListeTelephones() {
  const { control, setValue, getValues } = useFormContext<FormulaireDossier>();
  const { fields, append, remove } = useFieldArray({ control, name: 'telephones' });

  const definirPrincipal = (index: number) => {
    getValues('telephones').forEach((_, i) =>
      setValue(`telephones.${i}.principal`, i === index, { shouldDirty: true }),
    );
  };

  return (
    <fieldset className="flex flex-col gap-3 md:col-span-2">
      <legend className="mb-2 text-sm font-medium">Téléphones</legend>
      {fields.length === 0 && <p className="text-muted-foreground text-sm">Aucun numéro.</p>}
      {fields.map((f, i) => (
        <div
          key={f.id}
          className="grid grid-cols-1 gap-2 rounded-lg border p-3 sm:grid-cols-[1fr_12rem_auto]"
        >
          <FormField
            control={control}
            name={`telephones.${i}.numero`}
            render={({ field }) => (
              <FormItem>
                <FormLabel>Numéro {i + 1}</FormLabel>
                <FormControl>
                  <Input type="tel" inputMode="tel" autoComplete="off" className={CLASSE_CHAMP} {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={control}
            name={`telephones.${i}.type`}
            render={({ field }) => (
              <FormItem>
                <FormLabel>Type du numéro {i + 1}</FormLabel>
                <Select value={field.value} onValueChange={field.onChange}>
                  <FormControl>
                    <SelectTrigger className={`${CLASSE_CHAMP} w-full`}>
                      <SelectValue />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent>
                    {TYPES_TELEPHONE.map((t) => (
                      <SelectItem key={t} value={t}>
                        {LIBELLES_TYPE_TELEPHONE[t]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormItem>
            )}
          />
          <div className="flex items-end gap-2">
            <FormField
              control={control}
              name={`telephones.${i}.principal`}
              render={({ field }) => (
                <FormItem className="flex min-h-11 flex-row items-center gap-2 md:min-h-9">
                  <FormControl>
                    <Checkbox
                      checked={field.value}
                      onCheckedChange={(v) => v === true && definirPrincipal(i)}
                    />
                  </FormControl>
                  <FormLabel className="font-normal">Principal</FormLabel>
                </FormItem>
              )}
            />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-11 md:size-9"
              onClick={() => remove(i)}
              aria-label={`Retirer le numéro ${i + 1}`}
            >
              <Trash2Icon aria-hidden />
            </Button>
          </div>
        </div>
      ))}
      {fields.length < 10 && (
        <div>
          <Button
            type="button"
            variant="outline"
            className={CLASSE_CHAMP}
            onClick={() => append({ numero: '', type: 'mobile', principal: fields.length === 0 })}
          >
            <PlusIcon aria-hidden data-icon="inline-start" />
            Ajouter un numéro
          </Button>
        </div>
      )}
    </fieldset>
  );
}

/** Téléphone(s), mention « sans domicile fixe » ; en ouverture complète : courriel, adresse, domiciliation, préférence. */
export function ChampsCoordonnees({ complet }: { complet: boolean }) {
  const { control } = useFormContext<FormulaireDossier>();
  const sdf = useWatch({ control, name: 'sansDomicileFixe' });

  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
      {complet ? <ListeTelephones /> : <TelephoneUnique />}
      {complet && (
        <FormField
          control={control}
          name="courriel"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Adresse courriel (facultatif)</FormLabel>
              <FormControl>
                <Input
                  type="email"
                  inputMode="email"
                  autoComplete="off"
                  className={CLASSE_CHAMP}
                  {...field}
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
      )}
      <FormField
        control={control}
        name="sansDomicileFixe"
        render={({ field }) => (
          <FormItem className="flex flex-row items-center gap-2 md:col-span-2">
            <FormControl>
              <Checkbox checked={field.value} onCheckedChange={(v) => field.onChange(v === true)} />
            </FormControl>
            <FormLabel className="font-normal">Sans domicile fixe</FormLabel>
          </FormItem>
        )}
      />
      {complet && !sdf && (
        <fieldset className="grid grid-cols-1 gap-4 md:col-span-2 md:grid-cols-2">
          <legend className="mb-2 text-sm font-medium">Adresse postale actuelle (facultatif)</legend>
          <FormField
            control={control}
            name="adresse.ligne1"
            render={({ field }) => (
              <FormItem className="md:col-span-2">
                <FormLabel>Numéro et rue</FormLabel>
                <FormControl>
                  <Input autoComplete="off" className={CLASSE_CHAMP} {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={control}
            name="adresse.ligne2"
            render={({ field }) => (
              <FormItem className="md:col-span-2">
                <FormLabel>Appartement, bureau (facultatif)</FormLabel>
                <FormControl>
                  <Input autoComplete="off" className={CLASSE_CHAMP} {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={control}
            name="adresse.ville"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Ville</FormLabel>
                <FormControl>
                  <Input autoComplete="off" className={CLASSE_CHAMP} {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={control}
            name="adresse.province"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Province ou territoire</FormLabel>
                <Select value={field.value} onValueChange={field.onChange}>
                  <FormControl>
                    <SelectTrigger className={`${CLASSE_CHAMP} w-full`}>
                      <SelectValue />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent>
                    {PROVINCES.map((p) => (
                      <SelectItem key={p} value={p}>
                        {LIBELLES_PROVINCE[p]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={control}
            name="adresse.codePostal"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Code postal</FormLabel>
                <FormControl>
                  <Input autoComplete="off" className={`${CLASSE_CHAMP} uppercase md:w-40`} {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        </fieldset>
      )}
      {complet && (
        <>
          <FormField
            control={control}
            name="adresseDomiciliation"
            render={({ field }) => (
              <FormItem className="md:col-span-2">
                <FormLabel>Adresse de domiciliation administrative (facultatif)</FormLabel>
                <FormControl>
                  <Textarea rows={2} {...field} />
                </FormControl>
                <FormDescription>
                  Adresse où la personne reçoit son courrier (organisme, proche…).
                </FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={control}
            name="preferenceContact"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Préférence de contact</FormLabel>
                <FormControl>
                  <ListeFacultative
                    valeur={field.value}
                    onChange={field.onChange}
                    options={PREFERENCES_CONTACT}
                    libelles={LIBELLES_PREFERENCE_CONTACT}
                    libelleAucun="Aucune préférence"
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Situation et domaines
// ---------------------------------------------------------------------------

/** Domaines d'accompagnement concernés ; en ouverture complète : situation matrimoniale. */
export function ChampsSituation({ complet }: { complet: boolean }) {
  const { control } = useFormContext<FormulaireDossier>();
  return (
    <div className="flex flex-col gap-4">
      {complet && (
        <FormField
          control={control}
          name="situationMatrimoniale"
          render={({ field }) => (
            <FormItem className="md:max-w-sm">
              <FormLabel>Situation matrimoniale</FormLabel>
              <FormControl>
                <ListeFacultative
                  valeur={field.value}
                  onChange={field.onChange}
                  options={SITUATIONS_MATRIMONIALES}
                  libelles={LIBELLES_SITUATION_MATRIMONIALE}
                  libelleAucun="Non renseignée"
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
      )}
      <FormField
        control={control}
        name="domaines"
        render={({ field }) => {
          const basculer = (d: Domaine, coche: boolean) =>
            field.onChange(coche ? [...field.value, d] : field.value.filter((x) => x !== d));
          return (
            <FormItem>
              <fieldset className="flex flex-col gap-2">
                <legend className="mb-1 text-sm font-medium">Domaine(s) d’accompagnement concerné(s)</legend>
                {DOMAINES.map((d) => (
                  <div key={d} className="flex min-h-11 items-center gap-2 md:min-h-8">
                    <Checkbox
                      id={`domaine-${d}`}
                      checked={field.value.includes(d)}
                      onCheckedChange={(v) => basculer(d, v === true)}
                    />
                    <Label htmlFor={`domaine-${d}`} className="font-normal">
                      {LIBELLES_DOMAINE[d]}
                    </Label>
                  </div>
                ))}
              </fieldset>
              <FormMessage />
            </FormItem>
          );
        }}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Choix d'un mode (saisie rapide / ouverture complète) — boutons radio accessibles
// ---------------------------------------------------------------------------

export type ModeSaisie = 'rapide' | 'complete';

export function ChoixModeSaisie({
  valeur,
  onChange,
}: {
  valeur: ModeSaisie;
  onChange: (m: ModeSaisie) => void;
}) {
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-medium">Type d’ouverture</legend>
      <RadioGroup
        value={valeur}
        onValueChange={(v) => onChange(v as ModeSaisie)}
        className="grid grid-cols-1 gap-2 sm:grid-cols-2"
      >
        <Label
          htmlFor="mode-rapide"
          className="has-[[data-state=checked]]:border-primary flex cursor-pointer items-start gap-3 rounded-lg border p-3 font-normal"
        >
          <RadioGroupItem id="mode-rapide" value="rapide" className="mt-0.5" />
          <span className="flex flex-col gap-0.5">
            <span className="font-medium">Saisie rapide</span>
            <span className="text-muted-foreground text-sm">
              Premier contact à l’accueil : l’essentiel en une minute.
            </span>
          </span>
        </Label>
        <Label
          htmlFor="mode-complete"
          className="has-[[data-state=checked]]:border-primary flex cursor-pointer items-start gap-3 rounded-lg border p-3 font-normal"
        >
          <RadioGroupItem id="mode-complete" value="complete" className="mt-0.5" />
          <span className="flex flex-col gap-0.5">
            <span className="font-medium">Ouverture complète</span>
            <span className="text-muted-foreground text-sm">
              État civil, coordonnées, situation et attribution, étape par étape.
            </span>
          </span>
        </Label>
      </RadioGroup>
    </fieldset>
  );
}
