'use client';

import {
  LIBELLES_GENRE,
  LIBELLES_PREFERENCE_CONTACT,
  LIBELLES_PROVINCE,
  LIBELLES_SITUATION_MATRIMONIALE,
  LIBELLES_TYPE_TELEPHONE,
  type DossierAvecId,
} from '@diane/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { PlusIcon, Trash2Icon } from 'lucide-react';
import { useFieldArray, useForm, useWatch } from 'react-hook-form';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Form } from '@/components/ui/form';
import { dateCivileAujourdhui } from '@/lib/dates';

import { ChampCase, ChampDateCivile, ChampSelection, ChampTexte } from './champs';
import { enregistrerIdentite } from './donnees';
import {
  donneesIdentite,
  formulaireIdentiteSchema,
  valeursIdentite,
  type ValeursIdentite,
} from './formulaires';

/** Modification de l'état civil, des coordonnées et de la situation matrimoniale. */
export function DialogueIdentite({
  dossier,
  uid,
  ouvert,
  surChangementOuvert,
}: {
  dossier: DossierAvecId;
  uid: string;
  ouvert: boolean;
  surChangementOuvert: (ouvert: boolean) => void;
}) {
  return (
    <Dialog open={ouvert} onOpenChange={surChangementOuvert}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Identité et coordonnées</DialogTitle>
          <DialogDescription>Les champs marqués d’un astérisque sont obligatoires.</DialogDescription>
        </DialogHeader>
        <FormulaireIdentite dossier={dossier} uid={uid} fermer={() => surChangementOuvert(false)} />
      </DialogContent>
    </Dialog>
  );
}

function FormulaireIdentite({
  dossier,
  uid,
  fermer,
}: {
  dossier: DossierAvecId;
  uid: string;
  fermer: () => void;
}) {
  const form = useForm<ValeursIdentite>({
    resolver: zodResolver(formulaireIdentiteSchema),
    defaultValues: valeursIdentite(dossier),
  });
  const telephones = useFieldArray({ control: form.control, name: 'telephones' });
  const interpretariat = useWatch({ control: form.control, name: 'interpretariat' });
  const sansDomicile = useWatch({ control: form.control, name: 'sansDomicileFixe' });

  const enregistrer = (v: ValeursIdentite) => {
    const donnees = donneesIdentite(formulaireIdentiteSchema.parse(v));
    enregistrerIdentite({ dossier, uid, ...donnees });
    toast.success('Identité enregistrée');
    fermer();
  };

  const c = form.control;
  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(enregistrer)} noValidate className="space-y-6">
        <fieldset className="grid gap-4 sm:grid-cols-2">
          <legend className="mb-2 text-sm font-semibold">État civil</legend>
          <ChampTexte control={c} name="prenom" libelle="Prénom *" autoComplete="off" />
          <ChampTexte control={c} name="nom" libelle="Nom *" autoComplete="off" />
          <ChampTexte control={c} name="nomUsage" libelle="Nom d’usage" autoComplete="off" />
          <ChampDateCivile
            control={c}
            name="dateNaissance"
            libelle="Date de naissance"
            max={dateCivileAujourdhui()}
          />
          <ChampTexte control={c} name="lieuNaissance" libelle="Lieu de naissance" autoComplete="off" />
          <ChampSelection control={c} name="genre" libelle="Genre" options={LIBELLES_GENRE} facultatif />
          <ChampSelection
            control={c}
            name="situationMatrimoniale"
            libelle="Situation matrimoniale"
            options={LIBELLES_SITUATION_MATRIMONIALE}
            facultatif
          />
          <ChampTexte
            control={c}
            name="langues"
            libelle="Langues parlées"
            description="Séparez les langues par des virgules."
            autoComplete="off"
          />
          <ChampCase
            control={c}
            name="interpretariat"
            libelle="Besoin d’un interprète"
            className="sm:col-span-2"
          />
          {interpretariat && (
            <ChampTexte
              control={c}
              name="langueInterpretariat"
              libelle="Langue d’interprétariat *"
              autoComplete="off"
            />
          )}
        </fieldset>

        <fieldset className="space-y-3">
          <legend className="mb-2 text-sm font-semibold">Téléphones</legend>
          {telephones.fields.length === 0 && <p className="text-muted-foreground text-sm">Aucun numéro.</p>}
          {telephones.fields.map((champ, i) => (
            <div
              key={champ.id}
              className="grid items-start gap-3 rounded-lg border p-3 sm:grid-cols-[1fr_10rem_auto]"
            >
              <ChampTexte
                control={c}
                name={`telephones.${i}.numero`}
                libelle={`Numéro ${i + 1}`}
                type="tel"
                inputMode="tel"
                autoComplete="off"
              />
              <ChampSelection
                control={c}
                name={`telephones.${i}.type`}
                libelle="Type"
                options={LIBELLES_TYPE_TELEPHONE}
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-11 self-end md:size-8"
                onClick={() => telephones.remove(i)}
                aria-label={`Retirer le numéro ${i + 1}`}
              >
                <Trash2Icon aria-hidden />
              </Button>
              <ChampCase
                control={c}
                name={`telephones.${i}.principal`}
                libelle="Numéro principal"
                className="sm:col-span-3"
              />
            </div>
          ))}
          {telephones.fields.length < 10 && (
            <Button
              type="button"
              variant="outline"
              className="min-h-11 md:min-h-8"
              onClick={() =>
                telephones.append({ numero: '', type: 'mobile', principal: telephones.fields.length === 0 })
              }
            >
              <PlusIcon aria-hidden />
              Ajouter un numéro
            </Button>
          )}
        </fieldset>

        <fieldset className="grid gap-4 sm:grid-cols-2">
          <legend className="mb-2 text-sm font-semibold">Coordonnées</legend>
          <ChampTexte
            control={c}
            name="courriel"
            libelle="Courriel"
            type="email"
            inputMode="email"
            autoComplete="off"
          />
          <ChampSelection
            control={c}
            name="preferenceContact"
            libelle="Moyen de contact préféré"
            options={LIBELLES_PREFERENCE_CONTACT}
            facultatif
          />
          <ChampCase
            control={c}
            name="sansDomicileFixe"
            libelle="Sans domicile fixe"
            className="sm:col-span-2"
          />
          {sansDomicile && (
            <ChampTexte
              control={c}
              name="adresseDomiciliation"
              libelle="Adresse de domiciliation"
              description="Adresse où la personne peut recevoir son courrier."
              className="sm:col-span-2"
              autoComplete="off"
            />
          )}
          <ChampTexte
            control={c}
            name="adresse.ligne1"
            libelle="Adresse"
            className="sm:col-span-2"
            autoComplete="off"
          />
          <ChampTexte
            control={c}
            name="adresse.ligne2"
            libelle="Complément d’adresse"
            className="sm:col-span-2"
            autoComplete="off"
          />
          <ChampTexte control={c} name="adresse.ville" libelle="Ville" autoComplete="off" />
          <ChampSelection
            control={c}
            name="adresse.province"
            libelle="Province"
            options={LIBELLES_PROVINCE}
          />
          <ChampTexte control={c} name="adresse.codePostal" libelle="Code postal" autoComplete="off" />
        </fieldset>

        <DialogFooter>
          <Button type="button" variant="outline" className="min-h-11 md:min-h-9" onClick={fermer}>
            Annuler
          </Button>
          <Button type="submit" className="min-h-11 md:min-h-9">
            Enregistrer
          </Button>
        </DialogFooter>
      </form>
    </Form>
  );
}
