'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  CATEGORIES_TACHE,
  DOMAINES,
  LIBELLES_CATEGORIE_TACHE,
  LIBELLES_DOMAINE,
  LIBELLES_TYPE_TACHE,
  nomComplet,
  type CategorieTache,
  type TypeTache,
} from '@diane/shared';
import { ShieldAlertIcon, XIcon } from 'lucide-react';
import { useId, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { toast } from 'sonner';

import {
  ChampDate,
  nomMembre,
  SelecteurMembreEquipe,
  useMembresEquipe,
  useRechercheDossiers,
} from '@/components/commun';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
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
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/lib/auth';
import { dateCivileAujourdhui } from '@/lib/dates';

import { creerTache } from '../donnees';
import {
  construireTache,
  formulaireTacheSchema,
  rolesAssignables,
  valeursInitialesTache,
  type ContraintesCreation,
  type FormulaireTache as ValeursTache,
  type FormulaireTacheEntree,
} from '../logique';

const AUCUN = '__aucun';
/** Catégories proposées pour une mission bénévole (l'administratif reste réservé aux tâches). */
const CATEGORIES_MISSION: CategorieTache[] = ['distribution', 'accompagnement', 'atelier', 'autre'];
const LIBELLES_CATEGORIE_MISSION: Partial<Record<CategorieTache, string>> = {
  accompagnement: 'Accompagnement physique',
};

export interface FormulaireTacheProps {
  ouvert: boolean;
  onOuvertChange: (ouvert: boolean) => void;
  contraintes: ContraintesCreation;
  /** Type proposé à l'ouverture. */
  typeInitial?: TypeTache;
}

/** Création d'une tâche ou d'une mission bénévole (panneau latéral). */
export function FormulaireTache(props: FormulaireTacheProps) {
  return (
    <Sheet open={props.ouvert} onOpenChange={props.onOuvertChange}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-xl">
        <SheetHeader>
          <SheetTitle>Nouvelle tâche ou mission</SheetTitle>
          <SheetDescription>Les personnes assignées reçoivent une notification.</SheetDescription>
        </SheetHeader>
        {props.ouvert && <ContenuFormulaire {...props} />}
      </SheetContent>
    </Sheet>
  );
}

function ContenuFormulaire({ contraintes, typeInitial, onOuvertChange }: FormulaireTacheProps) {
  const { acteur, peut } = useAuth();
  const { parUid } = useMembresEquipe();
  const type0 =
    typeInitial && contraintes.types.includes(typeInitial) ? typeInitial : (contraintes.types[0] ?? 'tache');
  const pole0 = contraintes.poles?.length === 1 ? contraintes.poles[0]! : '';
  const form = useForm<FormulaireTacheEntree, unknown, ValeursTache>({
    resolver: zodResolver(formulaireTacheSchema),
    defaultValues: valeursInitialesTache(type0, pole0),
  });
  const type = useWatch({ control: form.control, name: 'type' });
  const mission = type === 'mission_benevole';
  const lienDossierPermis = contraintes.lienDossier && !mission && peut('dossier.lireBase');
  const polesProposes = contraintes.poles ?? [...DOMAINES];

  const enregistrer = (v: ValeursTache) => {
    if (!acteur) return;
    const r = construireTache(v, contraintes, (uid) => {
      const m = parUid.get(uid);
      return m ? nomMembre(m) : '';
    });
    if (!r.ok) {
      toast.error(r.erreur);
      return;
    }
    creerTache(acteur, r.tache, (uid) => parUid.get(uid)?.role);
    toast.success(mission ? 'Mission créée' : 'Tâche créée', {
      description: `${r.tache.assigneIds.length} personne(s) notifiée(s).`,
    });
    onOuvertChange(false);
  };

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(enregistrer)} noValidate className="flex flex-col gap-5 px-4 pb-6">
        {contraintes.types.length > 1 && (
          <FormField
            control={form.control}
            name="type"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Type</FormLabel>
                <FormControl>
                  <RadioGroup
                    value={field.value}
                    onValueChange={(v) => {
                      // Changement de type : on ne garde que les champs communs (les assignés changent de rôle).
                      const { titre, lieu, consignes, pole } = form.getValues();
                      form.reset({ ...valeursInitialesTache(v as TypeTache, pole), titre, lieu, consignes });
                    }}
                    className="grid gap-2 sm:grid-cols-2"
                  >
                    {contraintes.types.map((t) => (
                      <Label
                        key={t}
                        className="flex min-h-11 items-center gap-2 rounded-lg border p-3 font-normal"
                      >
                        <RadioGroupItem value={t} />
                        {LIBELLES_TYPE_TACHE[t]}
                      </Label>
                    ))}
                  </RadioGroup>
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        )}

        {mission && (
          <Alert>
            <ShieldAlertIcon aria-hidden />
            <AlertTitle>Informations pratiques uniquement</AlertTitle>
            <AlertDescription>
              Le bénévole voit le titre, la date, le lieu et les consignes. N’y recopiez aucune donnée du
              dossier (historique social, évaluations, pièces, notes). Si nécessaire, indiquez seulement le
              prénom de la personne à accompagner.
            </AlertDescription>
          </Alert>
        )}

        <FormField
          control={form.control}
          name="titre"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Titre</FormLabel>
              <FormControl>
                <Input {...field} maxLength={200} className="h-11 md:h-9" autoComplete="off" />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        <FormField
          control={form.control}
          name="categorie"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{mission ? 'Catégorie' : 'Catégorie (facultatif)'}</FormLabel>
              <Select
                value={field.value === '' ? AUCUN : field.value}
                onValueChange={(v) => field.onChange(v === AUCUN ? '' : v)}
              >
                <FormControl>
                  <SelectTrigger className="h-11 w-full md:h-9">
                    <SelectValue placeholder="Choisir…" />
                  </SelectTrigger>
                </FormControl>
                <SelectContent>
                  {!mission && <SelectItem value={AUCUN}>Aucune</SelectItem>}
                  {mission && <SelectItem value={AUCUN}>Choisir…</SelectItem>}
                  {(mission ? CATEGORIES_MISSION : [...CATEGORIES_TACHE]).map((c) => (
                    <SelectItem key={c} value={c}>
                      {(mission && LIBELLES_CATEGORIE_MISSION[c]) || LIBELLES_CATEGORIE_TACHE[c]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FormMessage />
            </FormItem>
          )}
        />

        {!mission && (
          <FormField
            control={form.control}
            name="description"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Description (facultatif)</FormLabel>
                <FormControl>
                  <Textarea {...field} maxLength={2000} rows={3} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        )}

        {mission ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              control={form.control}
              name="dateDebut"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Date</FormLabel>
                  <FormControl>
                    <ChampDate
                      value={field.value}
                      onChange={(v) => field.onChange(v ?? '')}
                      min={dateCivileAujourdhui()}
                      className="md:w-full"
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="heureDebut"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Heure (facultatif)</FormLabel>
                  <FormControl>
                    <Input {...field} type="time" className="h-11 md:h-9" />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>
        ) : (
          <FormField
            control={form.control}
            name="echeance"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Échéance (facultatif)</FormLabel>
                <FormControl>
                  <ChampDate value={field.value} onChange={(v) => field.onChange(v ?? '')} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        )}

        <FormField
          control={form.control}
          name="lieu"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Lieu {mission ? '' : '(facultatif)'}</FormLabel>
              <FormControl>
                <Input
                  {...field}
                  maxLength={200}
                  className="h-11 md:h-9"
                  placeholder="Ex. : entrepôt, 2e étage"
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        <FormField
          control={form.control}
          name="consignes"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Consignes {mission ? '' : 'pratiques (facultatif)'}</FormLabel>
              <FormControl>
                <Textarea {...field} maxLength={2000} rows={4} />
              </FormControl>
              <FormDescription>
                {mission
                  ? 'Ce qu’il faut savoir pour la mission : heure d’arrivée, matériel, point de rencontre, prénom de la personne à accompagner si nécessaire.'
                  : 'Visibles par toutes les personnes assignées.'}
              </FormDescription>
              <FormMessage />
            </FormItem>
          )}
        />

        <FormField
          control={form.control}
          name="assigneIds"
          render={({ field, fieldState }) => (
            <FormItem>
              <FormLabel>{mission ? 'Bénévoles' : 'Personnes assignées'}</FormLabel>
              <FormControl>
                <SelecteurMembreEquipe
                  multiple
                  libelle={mission ? 'Bénévoles' : 'Personnes assignées'}
                  roles={rolesAssignables(type)}
                  valeur={field.value}
                  onChange={field.onChange}
                  aria-invalid={fieldState.invalid}
                />
              </FormControl>
              {field.value.length > 0 && (
                <FormDescription>
                  {field.value.map((uid) => (parUid.get(uid) ? nomMembre(parUid.get(uid)!) : uid)).join(', ')}
                </FormDescription>
              )}
              <FormMessage />
            </FormItem>
          )}
        />

        <FormField
          control={form.control}
          name="pole"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{contraintes.poleObligatoire ? 'Pôle' : 'Pôle (facultatif)'}</FormLabel>
              <Select
                value={field.value === '' ? AUCUN : field.value}
                onValueChange={(v) => field.onChange(v === AUCUN ? '' : v)}
              >
                <FormControl>
                  <SelectTrigger className="h-11 w-full md:h-9">
                    <SelectValue placeholder="Choisir…" />
                  </SelectTrigger>
                </FormControl>
                <SelectContent>
                  <SelectItem value={AUCUN}>{contraintes.poleObligatoire ? 'Choisir…' : 'Aucun'}</SelectItem>
                  {polesProposes.map((d) => (
                    <SelectItem key={d} value={d}>
                      {LIBELLES_DOMAINE[d]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {contraintes.poleObligatoire && (
                <FormDescription>
                  Vous pouvez assigner des tâches logistiques de vos pôles uniquement.
                </FormDescription>
              )}
              <FormMessage />
            </FormItem>
          )}
        />

        {lienDossierPermis && (
          <FormField
            control={form.control}
            name="dossierId"
            render={({ field }) => <ChoixDossier valeur={field.value} onChange={field.onChange} />}
          />
        )}

        <div className="flex flex-col gap-2 pt-2 sm:flex-row">
          <Button type="submit" className="h-11 flex-1">
            Créer et notifier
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

/** Lien facultatif d'une tâche à un dossier (recherche ; aucune donnée du dossier n'est copiée). */
function ChoixDossier({ valeur, onChange }: { valeur: string; onChange: (id: string) => void }) {
  const [saisie, setSaisie] = useState('');
  const [libelle, setLibelle] = useState('');
  const { resultats, chargement } = useRechercheDossiers(saisie, !valeur);
  const idChamp = useId();

  if (valeur) {
    return (
      <div className="flex flex-col gap-2">
        <span className="text-sm font-medium">Dossier lié</span>
        <div className="flex items-center justify-between gap-2 rounded-lg border p-2">
          <span className="truncate text-sm">{libelle || 'Dossier sélectionné'}</span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              onChange('');
              setLibelle('');
            }}
          >
            <XIcon aria-hidden /> Retirer
          </Button>
        </div>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={idChamp}>Dossier lié (facultatif)</Label>
      <Input
        id={idChamp}
        value={saisie}
        onChange={(e) => setSaisie(e.target.value)}
        placeholder="Nom, numéro de dossier…"
        autoComplete="off"
        className="h-11 md:h-9"
      />
      <p className="text-muted-foreground text-xs">
        Le lien permet d’ouvrir le dossier depuis la tâche ; aucune donnée du dossier n’est copiée dans la
        tâche.
      </p>
      {saisie.trim().length >= 2 && (
        <ul className="flex flex-col gap-1" aria-live="polite" aria-busy={chargement}>
          {resultats.map((d) => (
            <li key={d.id}>
              <Button
                type="button"
                variant="outline"
                className="h-11 w-full justify-start md:h-9"
                onClick={() => {
                  onChange(d.id);
                  setLibelle(`${d.numero} — ${nomComplet(d.identite)}`);
                  setSaisie('');
                }}
              >
                <span className="truncate">
                  {d.numero} — {nomComplet(d.identite)}
                </span>
              </Button>
            </li>
          ))}
          {!chargement && resultats.length === 0 && (
            <li className="text-muted-foreground text-sm">Aucun dossier trouvé.</li>
          )}
        </ul>
      )}
    </div>
  );
}
