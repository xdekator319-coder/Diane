'use client';

import {
  CONFIDENTIALITES_NOTE,
  DOMAINES,
  LIBELLES_CONFIDENTIALITE_NOTE,
  LIBELLES_DOMAINE,
  LIBELLES_MODALITE_NOTE,
  MODALITES_NOTE,
  type ConfidentialiteNote,
  type Domaine,
  type DossierAvecId,
  type ModaliteNote,
} from '@diane/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { format } from 'date-fns';
import { LockIcon, UsersIcon } from 'lucide-react';
import { createContext, useContext, useId, useMemo, type ReactNode } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { toast } from 'sonner';

import { ZoneDictee } from '@/components/commun';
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
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { useAuth } from '@/lib/auth';
import { versDate } from '@/lib/dates';
import { estEnLigne } from '@/lib/hors-ligne';
import { cn } from '@/lib/utils';

import { creerNote, modifierNote } from './donnees';
import { type NoteAvecId } from './logique';
import { schemaFormulaireNote, type NoteValidee, type ValeursFormulaireNote } from './schemaFormulaire';
import { SelecteurCercle } from './SelecteurCercle';

// ---------------------------------------------------------------------------
// Point d'extension (assistante Ari) : contexte du formulaire
// ---------------------------------------------------------------------------

/** Accès au formulaire de note pour un composant placé dans `actionsSupplementaires`. */
export interface ContexteFormulaireNote {
  /** Contenu actuel du champ « Contenu ». */
  contenu: string;
  /** Confidentialité choisie dans le formulaire (une note confidentielle n'est jamais transmise à Ari). */
  confidentialite: ConfidentialiteNote;
  /** Remplace le contenu (ex. version structurée proposée par Ari, que l'humain relit avant d'enregistrer). */
  definirContenu: (texte: string) => void;
  /** Marque la note comme rédigée avec l'aide d'Ari (`brouillonAri: true`). */
  marquerBrouillonAri: () => void;
}

const ContexteNote = createContext<ContexteFormulaireNote | null>(null);

/** À appeler dans un composant rendu via `actionsSupplementaires` du `FormulaireNote`. */
export function useFormulaireNote(): ContexteFormulaireNote {
  const c = useContext(ContexteNote);
  if (!c)
    throw new Error('useFormulaireNote() doit être utilisé dans <FormulaireNote actionsSupplementaires>.');
  return c;
}

// ---------------------------------------------------------------------------

const FORMAT_DATE_HEURE = "yyyy-MM-dd'T'HH:mm";
const DUREES_RAPIDES = [15, 30, 45, 60, 90] as const;

export interface FormulaireNoteProps {
  dossier: DossierAvecId;
  /** Note à modifier (auteur, dans les 24 h). Absente : création. */
  note?: NoteAvecId;
  /** Valeurs de départ d'une création (saisie rapide, complément…). */
  valeursInitiales?: Partial<ValeursFormulaireNote>;
  /** Contenu de départ (prioritaire sur `valeursInitiales.contenu`), ex. texte structuré par Ari. */
  contenuInitial?: string;
  /** Emplacement d'actions complémentaires près du contenu (ex. « Structurer avec Ari »). */
  actionsSupplementaires?: ReactNode;
  surTermine: (noteId: string) => void;
  surAnnuler: () => void;
}

/** Valeurs par défaut : maintenant, entretien, note d'équipe. */
function valeursDepart(
  note: NoteAvecId | undefined,
  initiales: Partial<ValeursFormulaireNote> | undefined,
  contenuInitial: string | undefined,
): ValeursFormulaireNote {
  if (note) {
    return {
      date: versDate(note.date) ?? new Date(),
      dureeMin: note.dureeMin,
      modalite: note.modalite,
      thematiques: [...note.thematiques],
      contenu: note.contenu,
      confidentialite: note.confidentialite,
      cercle: note.cercle.filter((u) => u !== note.auteurId),
      brouillonAri: note.brouillonAri,
    };
  }
  return {
    date: new Date(),
    modalite: 'entretien',
    thematiques: [],
    confidentialite: 'equipe',
    cercle: [],
    ...initiales,
    contenu: contenuInitial ?? initiales?.contenu ?? '',
  };
}

/**
 * Formulaire complet de note (création ou modification) : date et heure, durée, modalité, thématiques,
 * contenu (dictée vocale), confidentialité et cercle.
 */
export function FormulaireNote({
  dossier,
  note,
  valeursInitiales,
  contenuInitial,
  actionsSupplementaires,
  surTermine,
  surAnnuler,
}: FormulaireNoteProps) {
  const { acteur, profil, peut } = useAuth();
  const idAide = useId();
  const form = useForm<ValeursFormulaireNote, unknown, NoteValidee>({
    resolver: zodResolver(schemaFormulaireNote),
    defaultValues: valeursDepart(note, valeursInitiales, contenuInitial),
  });
  const confidentialite = useWatch({ control: form.control, name: 'confidentialite' });
  const contenu = useWatch({ control: form.control, name: 'contenu' });

  const contexte = useMemo<ContexteFormulaireNote>(
    () => ({
      contenu: contenu ?? '',
      confidentialite: confidentialite ?? 'equipe',
      definirContenu: (texte) => form.setValue('contenu', texte, { shouldDirty: true, shouldValidate: true }),
      marquerBrouillonAri: () => form.setValue('brouillonAri', true, { shouldDirty: true }),
    }),
    [contenu, confidentialite, form],
  );

  if (!acteur) return null;

  const enregistrer = (saisie: NoteValidee) => {
    const contexteDossier = {
      dossier: { equipeIds: dossier.equipeIds, beneficiaireUid: dossier.beneficiaireUid },
    };
    if (note) {
      if (!peut('note.ecrire', { ...contexteDossier, note })) {
        toast.error('Le délai de modification de 24 heures est dépassé.', {
          description: 'Ajoutez plutôt un complément à cette note.',
        });
        return;
      }
      modifierNote({ dossierId: dossier.id, noteId: note.id, saisie, uid: acteur.uid });
      toast.success('Note modifiée', {
        description: estEnLigne() ? undefined : 'Synchronisation au retour du réseau.',
      });
      surTermine(note.id);
      return;
    }
    if (!peut('note.ecrire', contexteDossier)) {
      toast.error('Vous n’êtes pas autorisé·e à écrire des notes dans ce dossier.');
      return;
    }
    const nom = profil ? `${profil.prenom} ${profil.nom}`.trim() : '';
    const id = creerNote({
      dossier,
      saisie,
      auteur: { uid: acteur.uid, nom },
      majDernierContact: peut('dossier.modifierBase', contexteDossier),
    });
    toast.success('Note enregistrée', {
      description: estEnLigne() ? undefined : 'Synchronisation au retour du réseau.',
    });
    surTermine(id);
  };

  const ajouterDictee = (texte: string) => {
    const actuel = form.getValues('contenu') ?? '';
    form.setValue('contenu', actuel ? `${actuel.replace(/\s+$/, '')} ${texte}` : texte, {
      shouldDirty: true,
      shouldValidate: form.formState.isSubmitted,
    });
  };

  return (
    <ContexteNote.Provider value={contexte}>
      <Form {...form}>
        <form onSubmit={form.handleSubmit(enregistrer)} noValidate className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              control={form.control}
              name="date"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Date et heure</FormLabel>
                  <FormControl>
                    <Input
                      type="datetime-local"
                      className="min-h-11 md:min-h-9"
                      max={format(new Date(), FORMAT_DATE_HEURE)}
                      name={field.name}
                      ref={field.ref}
                      onBlur={field.onBlur}
                      value={
                        field.value instanceof Date && !Number.isNaN(field.value.getTime())
                          ? format(field.value, FORMAT_DATE_HEURE)
                          : ''
                      }
                      onChange={(e) => {
                        const d = e.target.value ? new Date(e.target.value) : undefined;
                        field.onChange(d && !Number.isNaN(d.getTime()) ? d : undefined);
                      }}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="modalite"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Modalité de contact</FormLabel>
                  <Select value={field.value} onValueChange={(v) => field.onChange(v as ModaliteNote)}>
                    <FormControl>
                      <SelectTrigger className="min-h-11 w-full md:min-h-9">
                        <SelectValue />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {MODALITES_NOTE.map((m) => (
                        <SelectItem key={m} value={m}>
                          {LIBELLES_MODALITE_NOTE[m]}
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
            name="dureeMin"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Durée (minutes)</FormLabel>
                <div className="flex flex-wrap items-center gap-2">
                  <FormControl>
                    <Input
                      type="number"
                      inputMode="numeric"
                      min={0}
                      max={1440}
                      step={5}
                      className="min-h-11 w-28 md:min-h-9"
                      name={field.name}
                      ref={field.ref}
                      onBlur={field.onBlur}
                      value={field.value ?? ''}
                      onChange={(e) =>
                        field.onChange(e.target.value === '' ? undefined : Number(e.target.value))
                      }
                    />
                  </FormControl>
                  <div className="flex flex-wrap gap-1" role="group" aria-label="Durées fréquentes">
                    {DUREES_RAPIDES.map((d) => (
                      <Button
                        key={d}
                        type="button"
                        size="sm"
                        variant={field.value === d ? 'secondary' : 'outline'}
                        aria-pressed={field.value === d}
                        className="min-h-11 md:min-h-8"
                        onClick={() => field.onChange(field.value === d ? undefined : d)}
                      >
                        {d} min
                      </Button>
                    ))}
                  </div>
                </div>
                <FormDescription>Facultatif.</FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="thematiques"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Thématiques abordées</FormLabel>
                <FormControl>
                  <ToggleGroup
                    type="multiple"
                    variant="outline"
                    spacing={1}
                    className="flex w-full flex-wrap"
                    value={field.value}
                    onValueChange={(v) => field.onChange(DOMAINES.filter((d: Domaine) => v.includes(d)))}
                  >
                    {DOMAINES.map((d) => (
                      <ToggleGroupItem
                        key={d}
                        value={d}
                        className="min-h-11 md:min-h-8"
                        aria-label={LIBELLES_DOMAINE[d]}
                      >
                        {LIBELLES_DOMAINE[d]}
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
            name="contenu"
            render={({ field }) => (
              <FormItem>
                <div className="flex flex-wrap items-end justify-between gap-2">
                  <FormLabel>Contenu de la note</FormLabel>
                  <div className="flex flex-wrap items-center gap-2">
                    {actionsSupplementaires}
                    <ZoneDictee surTexte={ajouterDictee} libelle="Dicter la note" />
                  </div>
                </div>
                <FormControl>
                  <Textarea
                    {...field}
                    rows={8}
                    className="min-h-40 text-base md:text-sm"
                    aria-describedby={idAide}
                  />
                </FormControl>
                <FormDescription id={idAide}>
                  Faits observés, échanges, démarches convenues. La dictée vocale peut transiter par un
                  service en ligne du navigateur : évitez d’y dicter des renseignements identifiants.
                </FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="confidentialite"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Confidentialité</FormLabel>
                <FormControl>
                  <RadioGroup
                    value={field.value}
                    onValueChange={field.onChange}
                    className="grid gap-2 sm:grid-cols-2"
                  >
                    {CONFIDENTIALITES_NOTE.map((c) => {
                      const Icone = c === 'equipe' ? UsersIcon : LockIcon;
                      return (
                        <label
                          key={c}
                          className={cn(
                            'flex min-h-11 cursor-pointer items-center gap-3 rounded-md border p-3 text-sm',
                            field.value === c &&
                              (c === 'confidentielle'
                                ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/40'
                                : 'border-primary bg-primary/5'),
                          )}
                        >
                          <RadioGroupItem value={c} />
                          <Icone aria-hidden className="size-4 shrink-0" />
                          <span>{LIBELLES_CONFIDENTIALITE_NOTE[c]}</span>
                        </label>
                      );
                    })}
                  </RadioGroup>
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          {confidentialite === 'confidentielle' && (
            <FormField
              control={form.control}
              name="cercle"
              render={({ field }) => (
                <FormItem>
                  <SelecteurCercle
                    equipeIds={dossier.equipeIds}
                    auteurId={note?.auteurId ?? acteur.uid}
                    valeur={field.value}
                    onChange={field.onChange}
                  />
                  <FormMessage />
                </FormItem>
              )}
            />
          )}

          <div className="bg-background sticky bottom-0 flex flex-col-reverse gap-2 border-t pt-3 pb-1 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" className="min-h-11 md:min-h-9" onClick={surAnnuler}>
              Annuler
            </Button>
            <Button type="submit" className="min-h-11 md:min-h-9">
              {note ? 'Enregistrer les modifications' : 'Enregistrer la note'}
            </Button>
          </div>
        </form>
      </Form>
    </ContexteNote.Provider>
  );
}
