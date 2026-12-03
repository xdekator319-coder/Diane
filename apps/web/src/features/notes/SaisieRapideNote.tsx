'use client';

import { LIBELLES_MODALITE_NOTE, MODALITES_NOTE, type DossierAvecId, type ModaliteNote } from '@diane/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { LockIcon, MaximizeIcon, SendIcon } from 'lucide-react';
import { useId } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';

import { ZoneDictee } from '@/components/commun';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Textarea } from '@/components/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { useAuth } from '@/lib/auth';
import { estEnLigne } from '@/lib/hors-ligne';

import { creerNote } from './donnees';
import { schemaFormulaireNote, type NoteValidee, type ValeursFormulaireNote } from './schemaFormulaire';

const valeursVides = (): ValeursFormulaireNote => ({
  date: new Date(),
  modalite: 'entretien',
  thematiques: [],
  contenu: '',
  confidentialite: 'equipe',
  cercle: [],
});

export interface SaisieRapideNoteProps {
  dossier: DossierAvecId;
  /** Ouvre le formulaire complet avec la saisie en cours. */
  surOuvrirComplet: (valeurs: Partial<ValeursFormulaireNote>) => void;
}

/**
 * Saisie rapide (terrain, mobile) : modalité, texte ou dictée, confidentialité « moi seul·e ».
 * La note est datée de l'instant de l'enregistrement.
 */
export function SaisieRapideNote({ dossier, surOuvrirComplet }: SaisieRapideNoteProps) {
  const { acteur, profil, peut } = useAuth();
  const idTitre = useId();
  const form = useForm<ValeursFormulaireNote, unknown, NoteValidee>({
    resolver: zodResolver(schemaFormulaireNote),
    defaultValues: valeursVides(),
  });

  if (!acteur) return null;
  const contexteDossier = {
    dossier: { equipeIds: dossier.equipeIds, beneficiaireUid: dossier.beneficiaireUid },
  };

  const enregistrer = (saisie: NoteValidee) => {
    if (!peut('note.ecrire', contexteDossier)) {
      toast.error('Vous n’êtes pas autorisé·e à écrire des notes dans ce dossier.');
      return;
    }
    creerNote({
      dossier,
      saisie: { ...saisie, date: new Date() },
      auteur: { uid: acteur.uid, nom: profil ? `${profil.prenom} ${profil.nom}`.trim() : '' },
      majDernierContact: peut('dossier.modifierBase', contexteDossier),
    });
    toast.success('Note enregistrée', {
      description: estEnLigne() ? undefined : 'Synchronisation au retour du réseau.',
    });
    form.reset(valeursVides());
  };

  const ajouterDictee = (texte: string) => {
    const actuel = form.getValues('contenu') ?? '';
    form.setValue('contenu', actuel ? `${actuel.replace(/\s+$/, '')} ${texte}` : texte, {
      shouldDirty: true,
    });
  };

  return (
    <section aria-labelledby={idTitre} className="bg-card rounded-lg border p-3 sm:p-4">
      <h3 id={idTitre} className="mb-3 text-sm font-semibold">
        Saisie rapide
      </h3>
      <Form {...form}>
        <form onSubmit={form.handleSubmit(enregistrer)} noValidate className="space-y-3">
          <FormField
            control={form.control}
            name="modalite"
            render={({ field }) => (
              <FormItem>
                <FormLabel className="sr-only">Modalité de contact</FormLabel>
                <FormControl>
                  <ToggleGroup
                    type="single"
                    variant="outline"
                    size="sm"
                    spacing={1}
                    className="flex w-full flex-wrap"
                    value={field.value}
                    onValueChange={(v) => v && field.onChange(v as ModaliteNote)}
                    aria-label="Modalité de contact"
                  >
                    {MODALITES_NOTE.map((m) => (
                      <ToggleGroupItem key={m} value={m} className="min-h-11 md:min-h-8">
                        {LIBELLES_MODALITE_NOTE[m]}
                      </ToggleGroupItem>
                    ))}
                  </ToggleGroup>
                </FormControl>
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="contenu"
            render={({ field }) => (
              <FormItem>
                <FormLabel className="sr-only">Contenu de la note</FormLabel>
                <FormControl>
                  <Textarea
                    {...field}
                    rows={3}
                    placeholder="Ce qui s’est passé, ce qui a été convenu…"
                    className="min-h-24 text-base md:text-sm"
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-3">
              <ZoneDictee surTexte={ajouterDictee} />
              <FormField
                control={form.control}
                name="confidentialite"
                render={({ field }) => (
                  <FormItem className="flex min-h-11 flex-row items-center gap-2 md:min-h-8">
                    <FormControl>
                      <Checkbox
                        checked={field.value === 'confidentielle'}
                        onCheckedChange={(c) => field.onChange(c === true ? 'confidentielle' : 'equipe')}
                      />
                    </FormControl>
                    <FormLabel className="flex items-center gap-1 font-normal">
                      <LockIcon aria-hidden className="size-3.5" /> Confidentielle (moi seul·e)
                    </FormLabel>
                  </FormItem>
                )}
              />
            </div>
            <div className="flex w-full gap-2 sm:w-auto">
              <Button
                type="button"
                variant="ghost"
                className="min-h-11 flex-1 sm:flex-none md:min-h-9"
                onClick={() => {
                  const { modalite, contenu, confidentialite } = form.getValues();
                  surOuvrirComplet({ modalite, contenu, confidentialite });
                  form.reset(valeursVides());
                }}
              >
                <MaximizeIcon aria-hidden /> Formulaire complet
              </Button>
              <Button type="submit" className="min-h-11 flex-1 sm:flex-none md:min-h-9">
                <SendIcon aria-hidden /> Enregistrer
              </Button>
            </div>
          </div>
        </form>
      </Form>
    </section>
  );
}
