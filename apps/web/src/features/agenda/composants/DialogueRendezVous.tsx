'use client';

import {
  CATEGORIES_RDV,
  LIBELLES_CATEGORIE_RDV,
  LIBELLES_STATUT_RDV,
  LIBELLES_TYPE_RDV,
  lieuRendezVousSchema,
  nomComplet,
  STATUTS_RDV,
  TYPES_RDV,
  type AvecId,
  type Dossier,
} from '@diane/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { AlertTriangleIcon, FolderOpenIcon, LinkIcon, UserMinusIcon, XIcon } from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';

import {
  ChampDate,
  lienFicheDossier,
  nomMembre,
  RechercheDossier,
  SelecteurMembreEquipe,
  useConfirmation,
  useMembresEquipe,
} from '@/components/commun';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/lib/auth';
import { refs, useDocument } from '@/lib/firestore';

import {
  creerRendezVous,
  enDate,
  modifierRendezVous,
  ONGLET_RENDEZ_VOUS,
  useFuseau,
  useOccupations,
  useSalles,
  type DonneesRendezVous,
  type RendezVousAvecId,
} from '../donnees';
import { detecterConflits } from '../logique/conflits';
import {
  analyserHeure,
  dateCivileDansFuseau,
  formaterPlageHoraire,
  heureDansFuseau,
  heureDepuisMinutes,
  instantCivil,
} from '../logique/fuseau';
import { ChampLieu, erreurLieu } from './ChampLieu';

const REGEX_HEURE = /^([01]\d|2[0-3]):[0-5]\d$/;
const ROLES_INTERVENANTS = ['superadmin', 'admin', 'intervenant', 'accueil'] as const;

const schema = z
  .object({
    titre: z.string().trim().min(1, 'Indiquez un titre.').max(200, '200 caractères au maximum.'),
    type: z.enum(TYPES_RDV),
    categorie: z.enum(CATEGORIES_RDV),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Indiquez une date.'),
    heureDebut: z.string().regex(REGEX_HEURE, 'Heure invalide.'),
    heureFin: z.string().regex(REGEX_HEURE, 'Heure invalide.'),
    intervenantIds: z.array(z.string()).max(50, '50 intervenant·es au maximum.'),
    lieu: lieuRendezVousSchema,
    statut: z.enum(STATUTS_RDV),
    visiblePortail: z.boolean(),
    notesLogistiques: z.string().trim().max(2000, '2 000 caractères au maximum.'),
  })
  .superRefine((v, ctx) => {
    const d = analyserHeure(v.heureDebut);
    const f = analyserHeure(v.heureFin);
    if (d !== null && f !== null && f <= d) {
      ctx.addIssue({
        code: 'custom',
        path: ['heureFin'],
        message: 'L’heure de fin doit suivre l’heure de début.',
      });
    }
    const e = erreurLieu(v.lieu);
    if (e) ctx.addIssue({ code: 'custom', path: ['lieu'], message: e });
  });

type Saisie = z.input<typeof schema>;
type Valeurs = z.output<typeof schema>;

/** Dossier lié à un rendez-vous individuel (instantané au moment du choix). */
interface DossierLie {
  id: string;
  numero?: string;
  nom?: string;
  beneficiaireUid: string | null;
}

function dossierLieDepuis(d: AvecId<Dossier>): DossierLie {
  return {
    id: d.id,
    numero: d.numero,
    nom: nomComplet(d.identite),
    beneficiaireUid: d.beneficiaireUid ?? null,
  };
}

export interface DialogueRendezVousProps {
  ouvert: boolean;
  onOuvertChange: (ouvert: boolean) => void;
  /** Rendez-vous modifié (absent : création). */
  rendezVous?: RendezVousAvecId | null;
  /** Dossier pré-lié (création depuis la fiche dossier). */
  dossierInitial?: AvecId<Dossier> | null;
  /** Date (`AAAA-MM-JJ`) et heure (`HH:MM`) proposées à la création. */
  dateInitiale?: string;
  heureInitiale?: string;
}

/** Création / modification d'un rendez-vous individuel ou collectif. */
export function DialogueRendezVous(props: DialogueRendezVousProps) {
  return (
    <Dialog open={props.ouvert} onOpenChange={props.onOuvertChange}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{props.rendezVous ? 'Modifier le rendez-vous' : 'Nouveau rendez-vous'}</DialogTitle>
          <DialogDescription>
            Heures de l’organisme. N’inscrivez aucun motif ni information clinique : ils relèvent des notes du
            dossier.
          </DialogDescription>
        </DialogHeader>
        {props.ouvert && <FormulaireRendezVous {...props} />}
      </DialogContent>
    </Dialog>
  );
}

function valeursInitiales(p: DialogueRendezVousProps, fuseau: string, uidParDefaut: string | null): Saisie {
  const r = p.rendezVous;
  if (r) {
    const debut = enDate(r.debut);
    return {
      titre: r.titre,
      type: r.type,
      categorie: r.categorie,
      date: dateCivileDansFuseau(debut, fuseau),
      heureDebut: heureDansFuseau(debut, fuseau),
      heureFin: heureDansFuseau(enDate(r.fin), fuseau),
      intervenantIds: [...r.intervenantIds],
      lieu: { ...r.lieu },
      statut: r.statut,
      visiblePortail: r.visiblePortail,
      notesLogistiques: r.notesLogistiques ?? '',
    };
  }
  const maintenant = new Date();
  const heureProchaine = Math.min(
    23 * 60,
    (Math.floor(analyserHeure(heureDansFuseau(maintenant, fuseau))! / 60) + 1) * 60,
  );
  const debutMin = p.heureInitiale ? (analyserHeure(p.heureInitiale) ?? heureProchaine) : heureProchaine;
  return {
    titre: LIBELLES_CATEGORIE_RDV.suivi,
    type: 'individuel',
    categorie: 'suivi',
    date: p.dateInitiale ?? dateCivileDansFuseau(maintenant, fuseau),
    heureDebut: heureDepuisMinutes(debutMin),
    heureFin: heureDepuisMinutes(Math.min(debutMin + 60, 23 * 60 + 59)),
    intervenantIds: uidParDefaut ? [uidParDefaut] : [],
    lieu: { type: 'salle' },
    statut: 'planifie',
    visiblePortail: !!p.dossierInitial?.beneficiaireUid,
    notesLogistiques: '',
  };
}

function FormulaireRendezVous(p: DialogueRendezVousProps) {
  const { acteur, peut } = useAuth();
  // La recherche de dossier exige la lecture des dossiers (sinon les règles refusent la requête).
  const rechercheDossierPermise = peut('dossier.lireBase');
  const fuseau = useFuseau();
  const confirmer = useConfirmation();
  const { parUid } = useMembresEquipe();
  const salles = useSalles(true);
  const r = p.rendezVous ?? null;

  const form = useForm<Saisie, unknown, Valeurs>({
    resolver: zodResolver(schema),
    defaultValues: valeursInitiales(p, fuseau, acteur?.role === 'intervenant' ? acteur.uid : null),
  });

  const [dossierLie, setDossierLie] = useState<DossierLie | null>(() => {
    if (p.dossierInitial) return dossierLieDepuis(p.dossierInitial);
    if (r?.dossierId) {
      return {
        id: r.dossierId,
        numero: r.dossierNumero,
        nom: r.beneficiaireNom,
        beneficiaireUid: r.beneficiaireUid,
      };
    }
    return null;
  });
  const [participants, setParticipants] = useState<string[]>(() => {
    const ids = [...(r?.participantsDossierIds ?? [])];
    if (!r && p.dossierInitial) ids.push(p.dossierInitial.id);
    return ids;
  });
  const [libellesParticipants, setLibellesParticipants] = useState<Record<string, string>>(() =>
    p.dossierInitial
      ? { [p.dossierInitial.id]: `${nomComplet(p.dossierInitial.identite)} (${p.dossierInitial.numero})` }
      : {},
  );
  const [recherche, setRecherche] = useState(false);

  const [type, categorie, date, heureDebut, heureFin, lieu, intervenantIds, titre] = useWatch({
    control: form.control,
    name: ['type', 'categorie', 'date', 'heureDebut', 'heureFin', 'lieu', 'intervenantIds', 'titre'],
  });

  // Instants absolus de la saisie (null si incomplète).
  const plage = useMemo(() => {
    try {
      const debut = instantCivil(date, heureDebut, fuseau);
      const fin = instantCivil(date, heureFin, fuseau);
      return fin > debut ? { debut, fin } : null;
    } catch {
      return null;
    }
  }, [date, heureDebut, heureFin, fuseau]);

  const { occupations } = useOccupations({
    debut: plage?.debut ?? null,
    fin: plage?.fin ?? null,
    actif: true,
  });
  const conflits = useMemo(
    () =>
      plage
        ? detecterConflits(
            {
              ...(r ? { id: r.id } : {}),
              debut: plage.debut.getTime(),
              fin: plage.fin.getTime(),
              intervenantIds,
              salleId: lieu.type === 'salle' ? (lieu.salleId ?? null) : null,
            },
            occupations,
          )
        : { salle: [], intervenants: [] },
    [plage, r, intervenantIds, lieu, occupations],
  );
  const plageOccupation = (o: { debut: number; fin: number }) =>
    formaterPlageHoraire(new Date(o.debut), new Date(o.fin), fuseau);

  const beneficiaireUid = type === 'individuel' ? (dossierLie?.beneficiaireUid ?? null) : null;

  const choisirDossier = (d: AvecId<Dossier>) => {
    if (type === 'collectif') {
      setParticipants((l) => (l.includes(d.id) ? l : [...l, d.id]));
      setLibellesParticipants((m) => ({ ...m, [d.id]: `${nomComplet(d.identite)} (${d.numero})` }));
    } else {
      setDossierLie(dossierLieDepuis(d));
      form.setValue('visiblePortail', !!d.beneficiaireUid);
    }
  };

  const changerCategorie = (nouvelle: Valeurs['categorie']) => {
    // Le titre suit la catégorie tant qu'il n'a pas été personnalisé.
    if (titre === LIBELLES_CATEGORIE_RDV[categorie]) form.setValue('titre', LIBELLES_CATEGORIE_RDV[nouvelle]);
    if (nouvelle === 'atelier') form.setValue('type', 'collectif');
  };

  const soumettre = form.handleSubmit(async (v) => {
    if (!acteur) return;
    const debut = instantCivil(v.date, v.heureDebut, fuseau);
    const fin = instantCivil(v.date, v.heureFin, fuseau);
    if (conflits.salle.length > 0) {
      form.setError('lieu', {
        message:
          'Cette salle est déjà réservée sur ce créneau : choisissez une autre salle ou une autre heure.',
      });
      return;
    }
    if (v.type === 'collectif' && participants.length === 0) {
      const ok = await confirmer({
        titre: 'Atelier sans participant ?',
        description: 'Aucun dossier participant n’est inscrit. Vous pourrez en ajouter plus tard.',
        libelleConfirmer: 'Enregistrer quand même',
      });
      if (!ok) return;
    }
    if (conflits.intervenants.length > 0) {
      const ok = await confirmer({
        titre: 'Intervenant·e déjà occupé·e',
        description:
          'Au moins une personne a déjà un rendez-vous ou un créneau publié sur cette plage. Enregistrer malgré tout ?',
        libelleConfirmer: 'Enregistrer malgré tout',
      });
      if (!ok) return;
    }
    const individuel = v.type === 'individuel' && dossierLie;
    const donnees: DonneesRendezVous = {
      titre: v.titre,
      type: v.type,
      categorie: v.categorie,
      debut,
      fin,
      dossierId: individuel ? dossierLie.id : null,
      ...(individuel && dossierLie.numero ? { dossierNumero: dossierLie.numero } : {}),
      ...(individuel && dossierLie.nom ? { beneficiaireNom: dossierLie.nom } : {}),
      beneficiaireUid: individuel ? dossierLie.beneficiaireUid : null,
      ...(v.type === 'collectif' ? { participantsDossierIds: participants } : {}),
      intervenantIds: v.intervenantIds,
      lieu: v.lieu,
      statut: v.statut,
      visiblePortail: v.visiblePortail,
      notesLogistiques: v.notesLogistiques,
    };
    if (r) {
      modifierRendezVous(acteur.uid, r.id, donnees);
      toast.success('Rendez-vous modifié');
    } else {
      creerRendezVous(acteur.uid, donnees);
      toast.success('Rendez-vous enregistré');
    }
    p.onOuvertChange(false);
  });

  return (
    <>
      <Form {...form}>
        <form onSubmit={(e) => void soumettre(e)} noValidate className="flex flex-col gap-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              control={form.control}
              name="type"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Type</FormLabel>
                  <Select value={field.value} onValueChange={field.onChange}>
                    <FormControl>
                      <SelectTrigger className="h-11 w-full md:h-9">
                        <SelectValue />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {TYPES_RDV.map((t) => (
                        <SelectItem key={t} value={t}>
                          {LIBELLES_TYPE_RDV[t]}
                          {t === 'collectif' ? ' (atelier, plusieurs dossiers)' : ''}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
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
                  <Select
                    value={field.value}
                    onValueChange={(v) => {
                      changerCategorie(v as Valeurs['categorie']);
                      field.onChange(v);
                    }}
                  >
                    <FormControl>
                      <SelectTrigger className="h-11 w-full md:h-9">
                        <SelectValue />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {CATEGORIES_RDV.map((c) => (
                        <SelectItem key={c} value={c}>
                          {LIBELLES_CATEGORIE_RDV[c]}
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
            name="titre"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Titre</FormLabel>
                <FormControl>
                  <Input className="h-11 md:h-9" maxLength={200} autoComplete="off" {...field} />
                </FormControl>
                <FormDescription>
                  Titre générique visible dans l’agenda partagé (ex. « Suivi », « Atelier budget ») : aucun
                  motif clinique.
                </FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />

          <div className="grid gap-4 sm:grid-cols-3">
            <FormField
              control={form.control}
              name="date"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Date</FormLabel>
                  <FormControl>
                    <ChampDate
                      className="h-11 md:h-9"
                      name={field.name}
                      ref={field.ref}
                      onBlur={field.onBlur}
                      value={field.value}
                      onChange={(v) => field.onChange(v ?? '')}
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
                  <FormLabel>Début</FormLabel>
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
                  <FormLabel>Fin</FormLabel>
                  <FormControl>
                    <Input type="time" step={300} className="h-11 md:h-9" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>

          {type === 'individuel' ? (
            <section aria-labelledby="rdv-dossier-titre" className="flex flex-col gap-2">
              <h3 id="rdv-dossier-titre" className="text-sm font-medium">
                Dossier
              </h3>
              {dossierLie ? (
                <div className="flex flex-wrap items-center gap-2 rounded-lg border p-2">
                  <FolderOpenIcon aria-hidden className="text-muted-foreground size-4" />
                  <span className="min-w-0 flex-1 truncate">
                    {dossierLie.nom ?? 'Dossier lié'}
                    {dossierLie.numero ? ` · ${dossierLie.numero}` : ''}
                  </span>
                  {!p.dossierInitial && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-11 md:h-8"
                      onClick={() => setDossierLie(null)}
                    >
                      <XIcon aria-hidden />
                      Délier
                    </Button>
                  )}
                </div>
              ) : (
                <p className="text-muted-foreground text-sm">
                  Aucun dossier : rendez-vous sans dossier (réunion, accueil ponctuel…).
                </p>
              )}
              {!p.dossierInitial && rechercheDossierPermise && (
                <Button
                  type="button"
                  variant="outline"
                  className="h-11 w-fit md:h-9"
                  onClick={() => setRecherche(true)}
                >
                  <LinkIcon aria-hidden />
                  {dossierLie ? 'Changer de dossier' : 'Lier un dossier'}
                </Button>
              )}
            </section>
          ) : (
            <section aria-labelledby="rdv-participants-titre" className="flex flex-col gap-2">
              <h3 id="rdv-participants-titre" className="text-sm font-medium">
                Dossiers participants ({participants.length})
              </h3>
              {participants.length > 0 && (
                <ul className="flex flex-col gap-1">
                  {participants.map((id) => (
                    <li key={id} className="flex items-center gap-2 rounded-lg border p-2">
                      <NomDossier id={id} libelle={libellesParticipants[id]} />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="size-11 md:size-8"
                        onClick={() => setParticipants((l) => l.filter((x) => x !== id))}
                        aria-label="Retirer ce participant"
                      >
                        <UserMinusIcon aria-hidden />
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
              {rechercheDossierPermise && (
                <Button
                  type="button"
                  variant="outline"
                  className="h-11 w-fit md:h-9"
                  onClick={() => setRecherche(true)}
                  disabled={participants.length >= 100}
                >
                  <LinkIcon aria-hidden />
                  Ajouter un participant
                </Button>
              )}
            </section>
          )}

          <FormField
            control={form.control}
            name="intervenantIds"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Intervenant·es</FormLabel>
                <SelecteurMembreEquipe
                  multiple
                  libelle="Intervenant·es"
                  roles={ROLES_INTERVENANTS}
                  valeur={field.value}
                  onChange={field.onChange}
                  className="h-11 w-full md:h-9"
                />
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="lieu"
            render={({ field, fieldState }) => (
              <FormItem>
                <ChampLieu
                  idBase="rdv-lieu"
                  valeur={field.value}
                  onChange={field.onChange}
                  salles={salles.donnees}
                  erreur={fieldState.error?.message}
                />
              </FormItem>
            )}
          />

          {plage && (conflits.salle.length > 0 || conflits.intervenants.length > 0) && (
            <Alert variant={conflits.salle.length > 0 ? 'destructive' : 'default'}>
              <AlertTriangleIcon aria-hidden />
              <AlertTitle>Conflit d’horaire</AlertTitle>
              <AlertDescription>
                <ul className="list-disc pl-4">
                  {conflits.salle.map((o) => (
                    <li key={`s-${o.id}`}>Salle déjà occupée : {plageOccupation(o)}.</li>
                  ))}
                  {conflits.intervenants.map(({ occupation: o, uids }) => (
                    <li key={`i-${o.id}`}>
                      {uids
                        .map((u) => (parUid.get(u) ? nomMembre(parUid.get(u)!) : 'Un membre de l’équipe'))
                        .join(', ')}{' '}
                      : {o.nature === 'creneau' ? 'créneau publié' : 'rendez-vous'} {plageOccupation(o)}.
                    </li>
                  ))}
                </ul>
              </AlertDescription>
            </Alert>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              control={form.control}
              name="statut"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Statut</FormLabel>
                  <Select value={field.value} onValueChange={field.onChange}>
                    <FormControl>
                      <SelectTrigger className="h-11 w-full md:h-9">
                        <SelectValue />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {STATUTS_RDV.map((s) => (
                        <SelectItem key={s} value={s}>
                          {LIBELLES_STATUT_RDV[s]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="visiblePortail"
              render={({ field }) => (
                <FormItem className="flex flex-col justify-end">
                  <div className="flex min-h-11 items-center gap-2">
                    <FormControl>
                      <Checkbox
                        checked={beneficiaireUid ? field.value : false}
                        onCheckedChange={(c) => field.onChange(c === true)}
                        disabled={!beneficiaireUid}
                      />
                    </FormControl>
                    <FormLabel className="font-normal">Visible sur le portail du bénéficiaire</FormLabel>
                  </div>
                  {!beneficiaireUid && (
                    <FormDescription>
                      Nécessite un dossier lié disposant d’un accès au portail.
                    </FormDescription>
                  )}
                </FormItem>
              )}
            />
          </div>

          <FormField
            control={form.control}
            name="notesLogistiques"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Notes logistiques</FormLabel>
                <FormControl>
                  <Textarea rows={3} maxLength={2000} {...field} />
                </FormControl>
                <FormDescription>
                  Uniquement pratique : matériel, interprète, accessibilité, garde d’enfants… Jamais de
                  contenu clinique.
                </FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              className="h-11 md:h-9"
              onClick={() => p.onOuvertChange(false)}
            >
              Annuler
            </Button>
            <Button type="submit" className="h-11 md:h-9" disabled={form.formState.isSubmitting}>
              {r ? 'Enregistrer les modifications' : 'Créer le rendez-vous'}
            </Button>
          </DialogFooter>
        </form>
      </Form>
      <RechercheDossier ouvert={recherche} onOuvertChange={setRecherche} surSelection={choisirDossier} />
    </>
  );
}

/** Nom d'un dossier participant : libellé connu (choisi dans cette session) ou lecture du dossier. */
export function NomDossier({ id, libelle, lien = false }: { id: string; libelle?: string; lien?: boolean }) {
  const { donnees, chargement, accesRefuse } = useDocument(libelle ? null : refs.dossier(id));
  const texte =
    libelle ??
    (donnees
      ? `${nomComplet(donnees.identite)} (${donnees.numero})`
      : chargement
        ? 'Chargement…'
        : accesRefuse
          ? 'Dossier hors de votre périmètre'
          : 'Dossier introuvable');
  return (
    <span className="min-w-0 flex-1 truncate">
      {lien ? (
        <Link className="underline-offset-4 hover:underline" href={lienFicheDossier(id, ONGLET_RENDEZ_VOUS)}>
          {texte}
        </Link>
      ) : (
        texte
      )}
    </span>
  );
}
