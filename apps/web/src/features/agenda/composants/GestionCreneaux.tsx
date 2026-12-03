'use client';

import {
  CATEGORIES_CRENEAU,
  LIBELLES_CATEGORIE_CRENEAU,
  LIBELLES_STATUT_CRENEAU,
  lieuRendezVousSchema,
  STATUTS_CRENEAU,
  type StatutCreneau,
  type TypeLieuRendezVous,
} from '@diane/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  CalendarPlusIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ClockIcon,
  RotateCcwIcon,
  Trash2Icon,
  XCircleIcon,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';

import {
  AccesRefuse,
  ChampDate,
  Chargement,
  EtatVide,
  nomMembre,
  SelecteurMembreEquipe,
  useConfirmation,
  useMembresEquipe,
} from '@/components/commun';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { useAuth } from '@/lib/auth';
import { traduireErreurFirestore } from '@/lib/firestore';

import {
  changerStatutCreneau,
  chargerOccupations,
  creerCreneaux,
  enDate,
  supprimerCreneaux,
  useCreneauxPeriode,
  useDroitsAgenda,
  useFiltreAgenda,
  useFuseau,
  useSalles,
  type CreneauAvecId,
} from '../donnees';
import { bornesPeriode, grouperParJour, periodeVue } from '../logique/calendrier';
import { filtrerSansConflit } from '../logique/conflits';
import {
  ajouterJours,
  analyserHeure,
  dateCivileDansFuseau,
  formaterDateCivile,
  formaterPlageHoraire,
  instantCivil,
} from '../logique/fuseau';
import { genererSerie, MAX_SEMAINES_SERIE, type CreneauGenere } from '../logique/serie';
import { ChampLieu, erreurLieu } from './ChampLieu';
import { BadgeStatutCreneau, resumeLieu } from './presentation';
import { useMaintenant } from './useMaintenant';

/** Nombre de semaines affichées dans la liste des créneaux. */
const SEMAINES_AFFICHEES = 4;
const TYPES_LIEU_CRENEAU: readonly TypeLieuRendezVous[] = ['salle', 'telephone', 'visio', 'exterieur'];
const ROLES_CRENEAU = ['superadmin', 'admin', 'intervenant', 'accueil'] as const;
const JOURS_SEMAINE = [
  { valeur: 1, libelle: 'Lundi' },
  { valeur: 2, libelle: 'Mardi' },
  { valeur: 3, libelle: 'Mercredi' },
  { valeur: 4, libelle: 'Jeudi' },
  { valeur: 5, libelle: 'Vendredi' },
  { valeur: 6, libelle: 'Samedi' },
  { valeur: 7, libelle: 'Dimanche' },
];

/**
 * Créneaux réservables en ligne par les bénéficiaires (module portail « priseRdv ») :
 * publication unitaire ou en série, annulation, suppression des créneaux non réservés.
 * La réservation elle-même est faite par l'API (`POST /api/portail/reservations`).
 */
export function GestionCreneaux() {
  const { acteur } = useAuth();
  const droits = useDroitsAgenda();
  const fuseau = useFuseau();
  const confirmer = useConfirmation();
  const maintenant = useMaintenant();
  const { parUid } = useMembresEquipe();
  const aujourdhui = dateCivileDansFuseau(maintenant, fuseau);
  const [debut, setDebut] = useState<string | null>(null);
  const debutAffiche = debut ?? periodeVue('semaine', aujourdhui).debut;
  const periode = { debut: debutAffiche, finExclue: ajouterJours(debutAffiche, 7 * SEMAINES_AFFICHEES) };
  const bornes = bornesPeriode(periode, fuseau);
  const [intervenant, setIntervenant] = useState<'tous' | 'moi'>(
    acteur?.role === 'intervenant' ? 'moi' : 'tous',
  );
  const [statut, setStatut] = useState<StatutCreneau | 'tous'>('tous');
  const [creation, setCreation] = useState(false);

  const { donnees, chargement, erreur, accesRefuse } = useCreneauxPeriode({
    ...bornes,
    actif: droits.lireRessources,
  });
  const filtres = useMemo(
    () =>
      donnees.filter(
        (c) =>
          (intervenant === 'tous' || c.intervenantId === acteur?.uid) &&
          (statut === 'tous' || c.statut === statut),
      ),
    [donnees, intervenant, statut, acteur?.uid],
  );
  const parJour = grouperParJour(
    filtres.map((c) => ({ c, debut: enDate(c.debut) })),
    fuseau,
  );
  const libresFiltres = filtres.filter((c) => c.statut !== 'reserve');

  if (!droits.lireRessources || accesRefuse) {
    return <AccesRefuse retour={null} description="Vous n’avez pas accès aux créneaux réservables." />;
  }

  const supprimer = async (liste: CreneauAvecId[]) => {
    const ok = await confirmer({
      titre: liste.length > 1 ? `Supprimer ${liste.length} créneaux ?` : 'Supprimer ce créneau ?',
      description: 'Seuls les créneaux non réservés sont supprimés. Cette action est définitive.',
      libelleConfirmer: 'Supprimer',
      destructif: true,
    });
    if (!ok) return;
    const n = supprimerCreneaux(liste);
    toast.success(n > 1 ? `${n} créneaux supprimés` : 'Créneau supprimé');
  };

  return (
    <section aria-labelledby="titre-creneaux" className="flex flex-col gap-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 id="titre-creneaux" className="text-lg font-semibold">
            Créneaux réservables en ligne
          </h2>
          <p className="text-muted-foreground text-sm">
            Plages d’accueil, d’évaluation ou de suivi que les bénéficiaires peuvent réserver depuis le
            portail.
          </p>
        </div>
        {droits.gererCreneaux && (
          <Button className="h-11 md:h-9" onClick={() => setCreation(true)}>
            <CalendarPlusIcon aria-hidden />
            Publier des créneaux
          </Button>
        )}
      </div>

      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="icon"
            className="size-11 md:size-9"
            onClick={() => setDebut(ajouterJours(debutAffiche, -7))}
            aria-label="Semaine précédente"
          >
            <ChevronLeftIcon aria-hidden />
          </Button>
          <Button variant="outline" className="h-11 md:h-9" onClick={() => setDebut(null)}>
            Cette semaine
          </Button>
          <Button
            variant="outline"
            size="icon"
            className="size-11 md:size-9"
            onClick={() => setDebut(ajouterJours(debutAffiche, 7))}
            aria-label="Semaine suivante"
          >
            <ChevronRightIcon aria-hidden />
          </Button>
          <p className="text-sm" aria-live="polite">
            Du {formaterDateCivile(periode.debut, 'long')} au{' '}
            {formaterDateCivile(ajouterJours(periode.finExclue, -1), 'long')}
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <ToggleGroup
            type="single"
            variant="outline"
            spacing={0}
            value={intervenant}
            onValueChange={(v) => v && setIntervenant(v as 'tous' | 'moi')}
            aria-label="Intervenant·e"
          >
            <ToggleGroupItem value="tous" className="h-11 px-3 md:h-9">
              Tous
            </ToggleGroupItem>
            <ToggleGroupItem value="moi" className="h-11 px-3 md:h-9">
              Mes créneaux
            </ToggleGroupItem>
          </ToggleGroup>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="filtre-statut-creneau">Statut</Label>
            <Select value={statut} onValueChange={(v) => setStatut(v as StatutCreneau | 'tous')}>
              <SelectTrigger id="filtre-statut-creneau" className="h-11 w-40 md:h-9">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="tous">Tous</SelectItem>
                {STATUTS_CRENEAU.map((s) => (
                  <SelectItem key={s} value={s}>
                    {LIBELLES_STATUT_CRENEAU[s]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {droits.gererCreneaux && libresFiltres.length > 0 && (
            <Button
              variant="outline"
              className="text-destructive h-11 md:h-9"
              onClick={() => void supprimer(libresFiltres)}
            >
              <Trash2Icon aria-hidden />
              Supprimer les non réservés affichés
            </Button>
          )}
        </div>
      </div>

      {erreur && !accesRefuse && (
        <p role="alert" className="text-destructive text-sm">
          {erreur.message}
        </p>
      )}

      {chargement ? (
        <Chargement variante="lignes" libelle="Chargement des créneaux…" />
      ) : filtres.length === 0 ? (
        <EtatVide
          icone={ClockIcon}
          titre="Aucun créneau sur cette période"
          description={
            droits.gererCreneaux
              ? 'Publiez des créneaux pour permettre la prise de rendez-vous en ligne.'
              : undefined
          }
        />
      ) : (
        <div className="flex flex-col gap-5">
          {[...parJour.entries()].map(([jour, liste]) => (
            <section key={jour} aria-labelledby={`creneaux-${jour}`} className="flex flex-col gap-2">
              <h3 id={`creneaux-${jour}`} className="text-base font-semibold first-letter:uppercase">
                {formaterDateCivile(jour, 'complet')}
              </h3>
              <ul className="flex flex-col gap-2">
                {liste.map(({ c }) => (
                  <li
                    key={c.id}
                    className="bg-card flex flex-col gap-2 rounded-lg border p-3 sm:flex-row sm:items-center"
                  >
                    <span className="font-medium tabular-nums sm:w-40">
                      {formaterPlageHoraire(enDate(c.debut), enDate(c.fin), fuseau)}
                    </span>
                    <span className="min-w-0 flex-1">
                      {LIBELLES_CATEGORIE_CRENEAU[c.categorie]} ·{' '}
                      {parUid.get(c.intervenantId)
                        ? nomMembre(parUid.get(c.intervenantId)!)
                        : c.intervenantNom}
                      <span className="text-muted-foreground block text-sm">{resumeLieu(c.lieu)}</span>
                    </span>
                    <BadgeStatutCreneau statut={c.statut} />
                    {droits.gererCreneaux && c.statut !== 'reserve' && acteur && (
                      <span className="flex gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-11 md:h-8"
                          onClick={() => {
                            changerStatutCreneau(acteur.uid, c, c.statut === 'libre' ? 'annule' : 'libre');
                            toast.success(c.statut === 'libre' ? 'Créneau annulé' : 'Créneau rouvert');
                          }}
                        >
                          {c.statut === 'libre' ? <XCircleIcon aria-hidden /> : <RotateCcwIcon aria-hidden />}
                          {c.statut === 'libre' ? 'Annuler' : 'Rouvrir'}
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="text-destructive size-11 md:size-8"
                          onClick={() => void supprimer([c])}
                          aria-label="Supprimer ce créneau"
                        >
                          <Trash2Icon aria-hidden />
                        </Button>
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

      <Dialog open={creation} onOpenChange={setCreation}>
        <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Publier des créneaux</DialogTitle>
            <DialogDescription>
              Heures de l’organisme. Les créneaux en conflit (intervenant·e ou salle déjà occupés) sont
              ignorés.
            </DialogDescription>
          </DialogHeader>
          {creation && <FormulaireCreneaux aujourdhui={aujourdhui} onFermer={() => setCreation(false)} />}
        </DialogContent>
      </Dialog>
    </section>
  );
}

const REGEX_HEURE = /^([01]\d|2[0-3]):[0-5]\d$/;
const nombre = (min: number, max: number) =>
  z
    .number({ error: 'Indiquez un nombre.' })
    .int('Nombre entier attendu.')
    .min(min, `Minimum : ${min}.`)
    .max(max, `Maximum : ${max}.`);

const schemaCreneaux = z
  .object({
    mode: z.enum(['unique', 'serie']),
    intervenantId: z.string().min(1, 'Choisissez l’intervenant·e.'),
    categorie: z.enum(CATEGORIES_CRENEAU),
    lieu: lieuRendezVousSchema,
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Indiquez une date.'),
    heureDebut: z.string().regex(REGEX_HEURE, 'Heure invalide.'),
    heureFin: z.string().regex(REGEX_HEURE, 'Heure invalide.'),
    semaines: nombre(1, MAX_SEMAINES_SERIE),
    jours: z.array(z.number().int().min(1).max(7)),
    dureeMin: nombre(5, 480),
    pauseMin: nombre(0, 240),
  })
  .superRefine((v, ctx) => {
    const e = erreurLieu(v.lieu);
    if (e) ctx.addIssue({ code: 'custom', path: ['lieu'], message: e });
    const d = analyserHeure(v.heureDebut);
    const f = analyserHeure(v.heureFin);
    if (d !== null && f !== null && f <= d) {
      ctx.addIssue({
        code: 'custom',
        path: ['heureFin'],
        message: 'L’heure de fin doit suivre l’heure de début.',
      });
    }
    if (v.mode === 'serie' && v.jours.length === 0) {
      ctx.addIssue({ code: 'custom', path: ['jours'], message: 'Choisissez au moins un jour.' });
    }
  });
type Saisie = z.input<typeof schemaCreneaux>;
type Valeurs = z.output<typeof schemaCreneaux>;

/** Créneaux décrits par la saisie (unique ou série), ou message d'erreur. */
function creneauxDeLaSaisie(
  v: Saisie,
  fuseau: string,
): { ok: true; creneaux: CreneauGenere[] } | { ok: false; erreur: string } {
  if (v.mode === 'serie') {
    return genererSerie(
      {
        dateDebut: v.date,
        semaines: v.semaines,
        jours: v.jours,
        heureDebut: v.heureDebut,
        heureFin: v.heureFin,
        dureeMin: v.dureeMin,
        pauseMin: v.pauseMin,
      },
      fuseau,
    );
  }
  try {
    const debut = instantCivil(v.date, v.heureDebut, fuseau);
    const fin = instantCivil(v.date, v.heureFin, fuseau);
    if (fin <= debut) return { ok: false, erreur: 'L’heure de fin doit suivre l’heure de début.' };
    return {
      ok: true,
      creneaux: [{ date: v.date, heureDebut: v.heureDebut, heureFin: v.heureFin, debut, fin }],
    };
  } catch {
    return { ok: false, erreur: 'Date ou heures invalides.' };
  }
}

function FormulaireCreneaux({ aujourdhui, onFermer }: { aujourdhui: string; onFermer: () => void }) {
  const { acteur } = useAuth();
  const filtreAgenda = useFiltreAgenda();
  const fuseau = useFuseau();
  const confirmer = useConfirmation();
  const { parUid } = useMembresEquipe();
  const salles = useSalles(true);
  const [envoi, setEnvoi] = useState(false);

  const form = useForm<Saisie, unknown, Valeurs>({
    resolver: zodResolver(schemaCreneaux),
    defaultValues: {
      mode: 'serie',
      intervenantId: acteur?.role === 'intervenant' ? acteur.uid : '',
      categorie: 'accueil',
      lieu: { type: 'salle' },
      date: ajouterJours(aujourdhui, 1),
      heureDebut: '09:00',
      heureFin: '12:00',
      semaines: 4,
      jours: [1, 2, 3, 4, 5],
      dureeMin: 45,
      pauseMin: 15,
    },
  });
  const valeurs = useWatch({ control: form.control }) as Saisie;
  const mode = valeurs.mode;
  const apercu = useMemo(() => creneauxDeLaSaisie(valeurs, fuseau), [valeurs, fuseau]);

  const soumettre = form.handleSubmit(async (v) => {
    if (!acteur) return;
    const resultat = creneauxDeLaSaisie(v, fuseau);
    if (!resultat.ok) {
      form.setError('root', { message: resultat.erreur });
      return;
    }
    const membre = parUid.get(v.intervenantId);
    const salleId = v.lieu.type === 'salle' ? (v.lieu.salleId ?? null) : null;
    setEnvoi(true);
    try {
      const premiers = resultat.creneaux[0]!.debut;
      const derniers = resultat.creneaux[resultat.creneaux.length - 1]!.fin;
      const occupations = await chargerOccupations(premiers, derniers, filtreAgenda);
      const { acceptees, rejetees } = filtrerSansConflit(
        resultat.creneaux.map((c) => ({
          debut: c.debut.getTime(),
          fin: c.fin.getTime(),
          intervenantIds: [v.intervenantId],
          salleId,
          creneau: c,
        })),
        occupations,
      );
      if (acceptees.length === 0) {
        form.setError('root', {
          message: 'Tous ces créneaux sont en conflit avec des rendez-vous ou créneaux existants.',
        });
        return;
      }
      if (rejetees.length > 0) {
        const ok = await confirmer({
          titre: `${rejetees.length} créneau${rejetees.length > 1 ? 'x' : ''} en conflit`,
          description: `Ils seront ignorés. Publier les ${acceptees.length} autre${acceptees.length > 1 ? 's' : ''} ?`,
          libelleConfirmer: 'Publier',
        });
        if (!ok) return;
      }
      creerCreneaux(
        acteur.uid,
        acceptees.map(({ creneau }) => ({
          debut: creneau.debut,
          fin: creneau.fin,
          intervenantId: v.intervenantId,
          intervenantNom: membre ? nomMembre(membre) : '',
          categorie: v.categorie,
          lieu: v.lieu,
        })),
      );
      toast.success(acceptees.length > 1 ? `${acceptees.length} créneaux publiés` : 'Créneau publié');
      onFermer();
    } catch (e) {
      form.setError('root', { message: traduireErreurFirestore(e).message });
    } finally {
      setEnvoi(false);
    }
  });

  return (
    <Form {...form}>
      <form onSubmit={(e) => void soumettre(e)} noValidate className="flex flex-col gap-5">
        <FormField
          control={form.control}
          name="mode"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Publication</FormLabel>
              <FormControl>
                <ToggleGroup
                  type="single"
                  variant="outline"
                  spacing={0}
                  value={field.value}
                  onValueChange={(v) => v && field.onChange(v)}
                >
                  <ToggleGroupItem value="serie" className="h-11 px-4 md:h-9">
                    En série
                  </ToggleGroupItem>
                  <ToggleGroupItem value="unique" className="h-11 px-4 md:h-9">
                    Créneau unique
                  </ToggleGroupItem>
                </ToggleGroup>
              </FormControl>
            </FormItem>
          )}
        />

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField
            control={form.control}
            name="intervenantId"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Intervenant·e</FormLabel>
                <SelecteurMembreEquipe
                  libelle="Intervenant·e"
                  roles={ROLES_CRENEAU}
                  valeur={field.value}
                  onChange={(u) => field.onChange(u ?? '')}
                  className="h-11 w-full md:h-9"
                />
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="categorie"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Catégorie</FormLabel>
                <Select value={field.value} onValueChange={field.onChange}>
                  <FormControl>
                    <SelectTrigger className="h-11 w-full md:h-9">
                      <SelectValue />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent>
                    {CATEGORIES_CRENEAU.map((c) => (
                      <SelectItem key={c} value={c}>
                        {LIBELLES_CATEGORIE_CRENEAU[c]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <FormMessage />
              </FormItem>
            )}
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <FormField
            control={form.control}
            name="date"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{mode === 'serie' ? 'À partir du' : 'Date'}</FormLabel>
                <FormControl>
                  <ChampDate
                    className="h-11 md:h-9"
                    name={field.name}
                    ref={field.ref}
                    onBlur={field.onBlur}
                    value={field.value}
                    onChange={(v) => field.onChange(v ?? '')}
                    min={aujourdhui}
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
                <FormLabel>{mode === 'serie' ? 'Plage : de' : 'Début'}</FormLabel>
                <FormControl>
                  <Input type="time" step={300} className="h-11 md:h-9" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="heureFin"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{mode === 'serie' ? 'à' : 'Fin'}</FormLabel>
                <FormControl>
                  <Input type="time" step={300} className="h-11 md:h-9" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        </div>

        {mode === 'serie' && (
          <>
            <FormField
              control={form.control}
              name="jours"
              render={({ field }) => (
                <FormItem>
                  <fieldset>
                    <legend className="mb-2 text-sm font-medium">Jours de la semaine</legend>
                    <div className="flex flex-wrap gap-x-4 gap-y-2">
                      {JOURS_SEMAINE.map((j) => {
                        const id = `serie-jour-${j.valeur}`;
                        const coche = field.value.includes(j.valeur);
                        return (
                          <div key={j.valeur} className="flex min-h-11 items-center gap-2 md:min-h-8">
                            <Checkbox
                              id={id}
                              checked={coche}
                              onCheckedChange={(c) =>
                                field.onChange(
                                  c === true
                                    ? [...field.value, j.valeur].sort((a, b) => a - b)
                                    : field.value.filter((x) => x !== j.valeur),
                                )
                              }
                            />
                            <Label htmlFor={id} className="font-normal">
                              {j.libelle}
                            </Label>
                          </div>
                        );
                      })}
                    </div>
                  </fieldset>
                  <FormMessage />
                </FormItem>
              )}
            />
            <div className="grid gap-4 sm:grid-cols-3">
              {(
                [
                  { nom: 'dureeMin', libelle: 'Durée d’un créneau (min)' },
                  { nom: 'pauseMin', libelle: 'Battement entre créneaux (min)' },
                  { nom: 'semaines', libelle: `Nombre de semaines (max. ${MAX_SEMAINES_SERIE})` },
                ] as const
              ).map(({ nom, libelle }) => (
                <FormField
                  key={nom}
                  control={form.control}
                  name={nom}
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{libelle}</FormLabel>
                      <FormControl>
                        <Input
                          type="number"
                          inputMode="numeric"
                          className="h-11 md:h-9"
                          name={field.name}
                          ref={field.ref}
                          onBlur={field.onBlur}
                          value={Number.isNaN(field.value) ? '' : field.value}
                          onChange={(e) => field.onChange(e.target.valueAsNumber)}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              ))}
            </div>
          </>
        )}

        <FormField
          control={form.control}
          name="lieu"
          render={({ field, fieldState }) => (
            <FormItem>
              <ChampLieu
                idBase="creneau-lieu"
                valeur={field.value}
                onChange={field.onChange}
                salles={salles.donnees}
                types={TYPES_LIEU_CRENEAU}
                erreur={fieldState.error?.message}
              />
              <FormDescription>
                Le lieu est communiqué au bénéficiaire lors de la réservation.
              </FormDescription>
            </FormItem>
          )}
        />

        <p className="bg-muted rounded-lg p-3 text-sm" aria-live="polite">
          {apercu.ok
            ? `${apercu.creneaux.length} créneau${apercu.creneaux.length > 1 ? 'x' : ''} : du ${formaterDateCivile(apercu.creneaux[0]!.date, 'long')} au ${formaterDateCivile(apercu.creneaux[apercu.creneaux.length - 1]!.date, 'long')}.`
            : apercu.erreur}
        </p>

        {form.formState.errors.root && (
          <p role="alert" className="text-destructive text-sm">
            {form.formState.errors.root.message}
          </p>
        )}

        <DialogFooter>
          <Button type="button" variant="outline" className="h-11 md:h-9" onClick={onFermer}>
            Annuler
          </Button>
          <Button type="submit" className="h-11 md:h-9" disabled={envoi || !apercu.ok}>
            {envoi ? 'Vérification des conflits…' : 'Publier'}
          </Button>
        </DialogFooter>
      </form>
    </Form>
  );
}
