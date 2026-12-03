'use client';

import {
  DOMAINES_EVALUATION,
  ECHELLE_INDICATEUR,
  indicateursSchema,
  INDICATEURS,
  LIBELLES_DOMAINE_EVALUATION,
  LIBELLES_ECHELLE_INDICATEUR,
  LIBELLES_INDICATEUR,
  LIBELLES_TYPE_EVALUATION,
  LIBELLES_URGENCE,
  syntheseBesoins,
  TYPES_EVALUATION,
  urgenceGlobale,
  URGENCES,
  type AvecId,
  type DomaineEvaluation,
  type DossierAvecId,
  type Evaluation,
  type EvaluationDomaine,
  type TypeEvaluation,
} from '@diane/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { Timestamp } from 'firebase/firestore';
import { PlusIcon, RefreshCwIcon, XIcon } from 'lucide-react';
import { useState } from 'react';
import { useForm, useWatch, type Control } from 'react-hook-form';
import { toast } from 'sonner';

import { BadgeUrgence } from '@/components/commun';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { dateCivileAujourdhui, versDateCivile, versTimestamp } from '@/lib/dates';

import { ChampCase, ChampDateCivile } from './champs';
import { enregistrerEvaluation } from './donnees';
import { formulaireEvaluationSchema, type ValeursEvaluation } from './formulaires';
import { domainesParDefaut, estLaPlusRecente, ms, nettoyerBesoins, urgencesDepuisDomaines } from './logique';
import { SUGGESTIONS_BESOINS } from './suggestions';

/** Libellé d'un niveau de l'échelle 1 à 5 (vide hors échelle). */
function libelleNiveau(valeur: number): string {
  const niveau = ECHELLE_INDICATEUR.find((n) => n === valeur);
  return niveau ? LIBELLES_ECHELLE_INDICATEUR[niveau] : '';
}

const INDICATEURS_NEUTRES = { stabiliteResidentielle: 3, autonomieFinanciere: 3, insertion: 3, bienEtre: 3 };

function copieDomaines(
  source: Partial<Record<DomaineEvaluation, EvaluationDomaine>> | undefined,
): Record<DomaineEvaluation, EvaluationDomaine> {
  const res = domainesParDefaut();
  for (const d of DOMAINES_EVALUATION) {
    const e = source?.[d];
    if (e)
      res[d] = {
        niveau: e.niveau,
        besoins: [...e.besoins],
        ...(e.commentaire ? { commentaire: e.commentaire } : {}),
      };
  }
  return res;
}

/** Valeurs initiales : évaluation modifiée, sinon la grille la plus récente reprise comme point de départ. */
function valeursInitiales(
  element: AvecId<Evaluation> | null,
  plusRecente: AvecId<Evaluation> | null,
  typeParDefaut: TypeEvaluation,
): ValeursEvaluation {
  if (element) {
    return {
      type: element.type,
      date: versDateCivile(element.date) ?? dateCivileAujourdhui(),
      domaines: copieDomaines(element.domaines),
      avecIndicateurs: !!element.indicateurs,
      indicateurs: element.indicateurs ?? INDICATEURS_NEUTRES,
    };
  }
  return {
    type: typeParDefaut,
    date: dateCivileAujourdhui(),
    domaines: copieDomaines(plusRecente?.domaines),
    avecIndicateurs: typeParDefaut !== 'initiale',
    indicateurs: plusRecente?.indicateurs ?? INDICATEURS_NEUTRES,
  };
}

/** Grille d'évaluation des cinq domaines (création ou modification d'une évaluation non validée). */
export function DialogueEvaluation({
  dossier,
  uid,
  element,
  evaluations,
  typeParDefaut,
  ouvert,
  surChangementOuvert,
}: {
  dossier: DossierAvecId;
  uid: string;
  /** Évaluation modifiée ; `null` pour une création. */
  element: AvecId<Evaluation> | null;
  /** Toutes les évaluations du dossier (pour savoir si celle-ci est la plus récente). */
  evaluations: readonly AvecId<Evaluation>[];
  typeParDefaut: TypeEvaluation;
  ouvert: boolean;
  surChangementOuvert: (ouvert: boolean) => void;
}) {
  return (
    <Dialog open={ouvert} onOpenChange={surChangementOuvert}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{element ? 'Modifier l’évaluation' : 'Nouvelle évaluation'}</DialogTitle>
          <DialogDescription>
            Pour chaque domaine, indiquez le niveau d’urgence et les besoins repérés. L’urgence globale est
            calculée.
          </DialogDescription>
        </DialogHeader>
        <FormulaireEvaluation
          dossier={dossier}
          uid={uid}
          element={element}
          evaluations={evaluations}
          typeParDefaut={typeParDefaut}
          fermer={() => surChangementOuvert(false)}
        />
      </DialogContent>
    </Dialog>
  );
}

function FormulaireEvaluation({
  dossier,
  uid,
  element,
  evaluations,
  typeParDefaut,
  fermer,
}: {
  dossier: DossierAvecId;
  uid: string;
  element: AvecId<Evaluation> | null;
  evaluations: readonly AvecId<Evaluation>[];
  typeParDefaut: TypeEvaluation;
  fermer: () => void;
}) {
  const plusRecente =
    [...evaluations].sort((a, b) => ms(b.date) - ms(a.date) || ms(b.creeLe) - ms(a.creeLe))[0] ?? null;
  const form = useForm<ValeursEvaluation>({
    resolver: zodResolver(formulaireEvaluationSchema),
    defaultValues: valeursInitiales(element, plusRecente, typeParDefaut),
  });
  const [syntheseManuelle, setSyntheseManuelle] = useState<string | null>(element?.synthese ?? null);
  const domaines = useWatch({ control: form.control, name: 'domaines' });
  const type = useWatch({ control: form.control, name: 'type' });
  const avecIndicateurs = useWatch({ control: form.control, name: 'avecIndicateurs' });
  const urgence = urgenceGlobale(urgencesDepuisDomaines(domaines)) ?? 'faible';
  const syntheseAuto = syntheseBesoins({ domaines });
  const synthese = syntheseManuelle ?? syntheseAuto;

  const enregistrer = (valeurs: ValeursEvaluation) => {
    const v = formulaireEvaluationSchema.parse(valeurs);
    const date = v.date === dateCivileAujourdhui() ? Timestamp.now() : versTimestamp(v.date);
    if (!date) return;
    const grille = domainesParDefaut();
    for (const d of DOMAINES_EVALUATION) {
      const e = v.domaines[d] ?? { niveau: 'faible' as const, besoins: [] };
      const commentaire = e.commentaire?.trim();
      grille[d] = {
        niveau: e.niveau,
        besoins: nettoyerBesoins(e.besoins),
        ...(commentaire ? { commentaire } : {}),
      };
    }
    enregistrerEvaluation({
      dossier,
      uid,
      id: element?.id,
      donnees: {
        type: v.type,
        date,
        domaines: grille,
        urgenceGlobale: urgenceGlobale(urgencesDepuisDomaines(grille)) ?? 'faible',
        synthese: (syntheseManuelle ?? syntheseBesoins({ domaines: grille })).trim(),
        indicateurs: v.avecIndicateurs ? indicateursSchema.parse(v.indicateurs) : undefined,
      },
      // Seule l'évaluation la plus récente met à jour les urgences du dossier.
      majDossier: estLaPlusRecente(
        { id: element?.id ?? '', dateMs: date.toMillis() },
        evaluations.map((e) => ({ id: e.id, dateMs: ms(e.date) })),
      ),
    });
    toast.success(element ? 'Évaluation modifiée' : 'Évaluation enregistrée');
    fermer();
  };

  const c = form.control;
  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(enregistrer)} noValidate className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-3">
          <FormField
            control={c}
            name="type"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Type *</FormLabel>
                <Select
                  value={field.value}
                  onValueChange={(t) => {
                    field.onChange(t);
                    if (t !== 'initiale') form.setValue('avecIndicateurs', true);
                  }}
                >
                  <FormControl>
                    <SelectTrigger ref={field.ref} className="min-h-11 w-full md:min-h-8">
                      <SelectValue />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent>
                    {TYPES_EVALUATION.map((t) => (
                      <SelectItem key={t} value={t}>
                        {LIBELLES_TYPE_EVALUATION[t]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <FormMessage />
              </FormItem>
            )}
          />
          <ChampDateCivile control={c} name="date" libelle="Date *" max={dateCivileAujourdhui()} />
          <div className="grid content-start gap-2">
            <span className="text-sm font-medium">Urgence globale (calculée)</span>
            <span aria-live="polite">
              <BadgeUrgence urgence={urgence} />
            </span>
          </div>
        </div>

        <div className="space-y-3">
          {DOMAINES_EVALUATION.map((d) => (
            <EditeurDomaine key={d} control={c} domaine={d} />
          ))}
        </div>

        <fieldset className="space-y-3 rounded-lg border p-3">
          <legend className="px-1 text-sm font-semibold">Indicateurs d’évolution (1 à 5)</legend>
          {type === 'initiale' && (
            <ChampCase
              control={c}
              name="avecIndicateurs"
              libelle="Coter les indicateurs (point de départ de la grille comparative)"
            />
          )}
          {type !== 'initiale' && <FormMessageAvecIndicateurs control={c} />}
          {(avecIndicateurs || type !== 'initiale') && (
            <div className="grid gap-4 sm:grid-cols-2">
              {INDICATEURS.map((i) => (
                <FormField
                  key={i}
                  control={c}
                  name={`indicateurs.${i}`}
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{LIBELLES_INDICATEUR[i]}</FormLabel>
                      <FormControl>
                        <RadioGroup
                          value={String(field.value)}
                          onValueChange={(n) => field.onChange(Number(n))}
                          className="flex flex-wrap gap-1"
                        >
                          {ECHELLE_INDICATEUR.map((n) => (
                            <label
                              key={n}
                              htmlFor={`${i}-${n}`}
                              title={LIBELLES_ECHELLE_INDICATEUR[n]}
                              className="has-data-[state=checked]:border-primary has-data-[state=checked]:bg-primary/10 has-focus-visible:ring-ring border-input flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-1 rounded-md border px-2 has-focus-visible:ring-3 md:min-h-8"
                            >
                              <RadioGroupItem
                                id={`${i}-${n}`}
                                value={String(n)}
                                aria-label={`${n} — ${LIBELLES_ECHELLE_INDICATEUR[n]}`}
                                className="sr-only"
                              />
                              <span aria-hidden>{n}</span>
                            </label>
                          ))}
                        </RadioGroup>
                      </FormControl>
                      <p className="text-muted-foreground text-xs">{libelleNiveau(field.value)}</p>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              ))}
            </div>
          )}
        </fieldset>

        <div className="grid gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Label htmlFor="synthese">Synthèse des besoins</Label>
            {syntheseManuelle !== null && (
              <Button
                type="button"
                variant="ghost"
                className="min-h-11 md:min-h-8"
                onClick={() => setSyntheseManuelle(null)}
              >
                <RefreshCwIcon aria-hidden />
                Régénérer automatiquement
              </Button>
            )}
          </div>
          <Textarea
            id="synthese"
            value={synthese}
            onChange={(e) => setSyntheseManuelle(e.target.value)}
            rows={8}
            maxLength={20000}
            aria-describedby="synthese-aide"
          />
          <p id="synthese-aide" className="text-muted-foreground text-xs">
            {syntheseManuelle === null
              ? 'Générée à partir de la grille ; modifiez-la librement.'
              : 'Synthèse modifiée manuellement.'}
          </p>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" className="min-h-11 md:min-h-9" onClick={fermer}>
            Annuler
          </Button>
          <Button type="submit" className="min-h-11 md:min-h-9">
            Enregistrer l’évaluation
          </Button>
        </DialogFooter>
      </form>
    </Form>
  );
}

/** Message d'erreur du champ `avecIndicateurs` (bilan / finale sans indicateurs). */
function FormMessageAvecIndicateurs({ control }: { control: Control<ValeursEvaluation> }) {
  return (
    <FormField
      control={control}
      name="avecIndicateurs"
      render={() => (
        <FormItem>
          <FormMessage />
        </FormItem>
      )}
    />
  );
}

/** Un domaine de la grille : niveau, besoins (suggestions cliquables + saisie libre), commentaire. */
function EditeurDomaine({
  control,
  domaine,
}: {
  control: Control<ValeursEvaluation>;
  domaine: DomaineEvaluation;
}) {
  const [saisie, setSaisie] = useState('');
  const libelle = LIBELLES_DOMAINE_EVALUATION[domaine];
  return (
    <fieldset className="space-y-3 rounded-lg border p-3">
      <legend className="px-1 text-sm font-semibold">{libelle}</legend>
      <FormField
        control={control}
        name={`domaines.${domaine}.niveau`}
        render={({ field }) => (
          <FormItem className="max-w-xs">
            <FormLabel>Niveau d’urgence</FormLabel>
            <Select value={field.value} onValueChange={field.onChange}>
              <FormControl>
                <SelectTrigger ref={field.ref} className="min-h-11 w-full md:min-h-8">
                  <SelectValue />
                </SelectTrigger>
              </FormControl>
              <SelectContent>
                {URGENCES.map((u) => (
                  <SelectItem key={u} value={u}>
                    {LIBELLES_URGENCE[u]}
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
        name={`domaines.${domaine}.besoins`}
        render={({ field }) => {
          const besoins = field.value;
          const ajouter = (b: string) => {
            const t = b.trim();
            if (t) field.onChange(nettoyerBesoins([...besoins, t]));
          };
          const suggestions = SUGGESTIONS_BESOINS[domaine].filter(
            (s) => !besoins.some((b) => b.toLocaleLowerCase('fr-CA') === s.toLocaleLowerCase('fr-CA')),
          );
          return (
            <FormItem>
              <FormLabel>Besoins repérés</FormLabel>
              {besoins.length > 0 ? (
                <ul className="flex flex-wrap gap-2" aria-label={`Besoins retenus — ${libelle}`}>
                  {besoins.map((b) => (
                    <li key={b}>
                      <Button
                        type="button"
                        variant="secondary"
                        className="min-h-11 md:min-h-8"
                        onClick={() => field.onChange(besoins.filter((x) => x !== b))}
                        aria-label={`Retirer le besoin « ${b} »`}
                      >
                        {b}
                        <XIcon aria-hidden />
                      </Button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-muted-foreground text-sm">Aucun besoin retenu.</p>
              )}
              {suggestions.length > 0 && (
                <div className="space-y-1">
                  <p className="text-muted-foreground text-xs">Suggestions :</p>
                  <ul className="flex flex-wrap gap-2">
                    {suggestions.map((s) => (
                      <li key={s}>
                        <Button
                          type="button"
                          variant="outline"
                          className="min-h-11 border-dashed md:min-h-8"
                          onClick={() => ajouter(s)}
                          aria-label={`Ajouter le besoin « ${s} »`}
                        >
                          <PlusIcon aria-hidden />
                          {s}
                        </Button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <div className="flex gap-2">
                <Input
                  value={saisie}
                  onChange={(e) => setSaisie(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      ajouter(saisie);
                      setSaisie('');
                    }
                  }}
                  maxLength={300}
                  placeholder="Autre besoin…"
                  aria-label={`Autre besoin — ${libelle}`}
                  className="min-h-11 md:min-h-8"
                />
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11 md:min-h-8"
                  onClick={() => {
                    ajouter(saisie);
                    setSaisie('');
                  }}
                  disabled={!saisie.trim()}
                >
                  Ajouter
                </Button>
              </div>
              <FormMessage />
            </FormItem>
          );
        }}
      />
      <FormField
        control={control}
        name={`domaines.${domaine}.commentaire`}
        render={({ field }) => (
          <FormItem>
            <FormLabel>Commentaire</FormLabel>
            <FormControl>
              <Textarea
                name={field.name}
                ref={field.ref}
                value={field.value ?? ''}
                onChange={field.onChange}
                onBlur={field.onBlur}
                rows={2}
                maxLength={2000}
              />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />
    </fieldset>
  );
}
