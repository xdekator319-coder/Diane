'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  AUDIENCES_ARI,
  FOURNISSEURS_ARI,
  LIBELLES_AUDIENCE_ARI,
  LIBELLES_FOURNISSEUR_ARI,
  type ConfigAriSaisie,
  type FournisseurAri,
  type ReponseStatutAri,
} from '@diane/shared';
import { InfoIcon, ShieldCheckIcon, TriangleAlertIcon } from 'lucide-react';
import { useEffect, useId, useMemo, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';

import {
  AccesRefuse,
  DateRelative,
  EnTetePage,
  nomMembre,
  useConfirmation,
  useMembresEquipe,
} from '@/components/commun';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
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
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import { Garde } from '@/lib/auth';

import { DerniereModification, EtatConfig, cleVersion, useConfigAdmin } from '../composants/EtatConfig';
import { enregistrerConfig, lireStatutAri, messageErreur } from '../donnees';
import {
  ariEffective,
  corpsConfigAri,
  disponibiliteFournisseurs,
  etatAcceptationAri,
  FOURNISSEURS_ARI_EXTERNES as FOURNISSEURS_EXTERNES,
  PREREQUIS_FOURNISSEUR,
  type DisponibiliteFournisseur,
} from '../logique/configuration';

const FIL = [{ libelle: 'Administration' }, { libelle: 'Assistante Ari' }];

type EtatStatut =
  { etat: 'chargement' } | { etat: 'ok'; statut: ReponseStatutAri } | { etat: 'erreur'; message: string };

function schemaFormulaire(dispo: Record<FournisseurAri, DisponibiliteFournisseur>) {
  return z
    .object({
      actif: z.boolean(),
      fournisseur: z.enum(FOURNISSEURS_ARI),
      modele: z.string().trim().max(200, 'Au plus 200 caractères.'),
      audiences: z.object({
        beneficiaires: z.boolean(),
        intervenants: z.boolean(),
        administration: z.boolean(),
        benevoles: z.boolean(),
      }),
      contexteDossier: z.boolean(),
      quotaJournalierParUtilisateur: z
        .number({ error: 'Saisissez un nombre entier.' })
        .int('Saisissez un nombre entier.')
        .min(0, 'Minimum : 0.')
        .max(10000, 'Maximum : 10 000.'),
    })
    .superRefine((v, ctx) => {
      if (v.actif && dispo[v.fournisseur] === 'indisponible') {
        ctx.addIssue({
          code: 'custom',
          path: ['fournisseur'],
          message:
            'Ce fournisseur n’est pas configuré sur le serveur : choisissez-en un autre ou désactivez Ari.',
        });
      }
    });
}
type Valeurs = z.infer<ReturnType<typeof schemaFormulaire>>;

function versFormulaire(c: ConfigAriSaisie): Valeurs {
  const { acceptationExterne: _a, ...reste } = c;
  return { ...reste, modele: c.modele ?? '' };
}

/** Qui a accepté quel fournisseur externe, et quand (N-14) ; signale une acceptation devenue caduque. */
function AcceptationExterne({
  acceptation,
  fournisseur,
}: {
  acceptation: ConfigAriSaisie['acceptationExterne'];
  fournisseur: FournisseurAri;
}) {
  const { parUid } = useMembresEquipe();
  if (!acceptation) return null;
  const auteur = parUid.get(acceptation.par);
  const caduque = acceptation.fournisseur !== fournisseur;
  return (
    <p className="text-muted-foreground text-sm" data-testid="acceptation-externe">
      Transfert vers {LIBELLES_FOURNISSEUR_ARI[acceptation.fournisseur]} accepté{' '}
      <DateRelative valeur={acceptation.le} />
      {auteur ? ` par ${nomMembre(auteur)}` : ''}.
      {caduque &&
        ' Cette acceptation ne vaut que pour ce fournisseur : elle deviendra caduque si vous enregistrez un autre choix.'}
    </p>
  );
}

function FormulaireAri({
  initial,
  statut,
}: {
  initial: ConfigAriSaisie;
  statut: Exclude<EtatStatut, { etat: 'chargement' }>;
}) {
  const confirmer = useConfirmation();
  const base = useId();
  const [envoi, setEnvoi] = useState(false);
  const dispo = useMemo(
    () => disponibiliteFournisseurs(statut.etat === 'ok' ? statut.statut.fournisseursDisponibles : undefined),
    [statut],
  );
  const schema = useMemo(() => schemaFormulaire(dispo), [dispo]);
  const form = useForm<Valeurs>({ resolver: zodResolver(schema), defaultValues: versFormulaire(initial) });
  const actif = useWatch({ control: form.control, name: 'actif' });
  const fournisseur = useWatch({ control: form.control, name: 'fournisseur' });
  const disponibiliteConnue = Object.values(dispo).every((d) => d !== 'inconnue');
  /**
   * Fournisseur externe sans acceptation pour CE fournisseur (absente, ou donnée pour un autre : caduque) :
   * l'API utilise Workers AI à la place (S-34, N-14).
   */
  const aAccepter = actif && etatAcceptationAri(initial.acceptationExterne, fournisseur) === 'a_accepter';

  const soumettre = form.handleSubmit(async (v) => {
    // S-34 / N-14 : un fournisseur externe n'est utilisé par l'API qu'après acceptation explicite (cette
    // confirmation), enregistrée par le serveur pour ce fournisseur (qui, quand).
    const versExterne =
      v.actif && etatAcceptationAri(initial.acceptationExterne, v.fournisseur) === 'a_accepter';
    const config = corpsConfigAri(v, versExterne);
    const ouvreContexte = config.contexteDossier && !initial.contexteDossier;
    if (versExterne || ouvreContexte) {
      const ok = await confirmer({
        titre: 'Confirmer le traitement des données par Ari ?',
        description: (
          <>
            {versExterne && (
              <span className="mb-2 block">
                Les questions posées à Ari seront transmises à {LIBELLES_FOURNISSEUR_ARI[config.fournisseur]},
                un fournisseur externe : vérifiez que ses conditions (hébergement, non-réutilisation des
                données) sont compatibles avec vos obligations. Sans cette confirmation, Ari reste sur Workers
                AI.
              </span>
            )}
            {ouvreContexte && (
              <span className="block">
                Les intervenant·e·s pourront joindre un contexte de dossier pseudonymisé (sans nom,
                coordonnées ni date de naissance ; jamais les notes confidentielles) à leurs demandes.
              </span>
            )}
          </>
        ),
        libelleConfirmer: 'Confirmer et enregistrer',
        destructif: true,
      });
      if (!ok) return;
    }
    setEnvoi(true);
    try {
      await enregistrerConfig('ari', config);
      toast.success('Configuration d’Ari enregistrée.');
    } catch (e) {
      toast.error(messageErreur(e, 'La configuration n’a pas pu être enregistrée.'));
      setEnvoi(false);
    }
  });

  return (
    <Form {...form}>
      <form onSubmit={(e) => void soumettre(e)} noValidate className="flex flex-col gap-6">
        <Card>
          <CardHeader>
            <CardTitle role="heading" aria-level={2}>
              Activation et audiences
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <FormField
              control={form.control}
              name="actif"
              render={({ field }) => (
                <FormItem className="flex flex-row items-start gap-3 rounded-lg border p-3">
                  <FormControl>
                    <Switch checked={field.value} onCheckedChange={field.onChange} />
                  </FormControl>
                  <div className="flex flex-col gap-1">
                    <FormLabel>Activer l’assistante Ari</FormLabel>
                    <FormDescription>
                      Interrupteur général : désactivée, Ari n’est proposée à personne.
                    </FormDescription>
                  </div>
                </FormItem>
              )}
            />
            <fieldset className="rounded-lg border p-3" disabled={!actif}>
              <legend className="px-1 text-sm font-medium">Audiences</legend>
              <div className="grid gap-1 sm:grid-cols-2">
                {AUDIENCES_ARI.map((a) => (
                  <FormField
                    key={a}
                    control={form.control}
                    name={`audiences.${a}`}
                    render={({ field }) => (
                      <FormItem className="flex min-h-11 flex-row items-center gap-3 md:min-h-9">
                        <FormControl>
                          <Checkbox
                            checked={field.value}
                            disabled={!actif}
                            onCheckedChange={(v) => field.onChange(v === true)}
                          />
                        </FormControl>
                        <FormLabel className="font-normal">{LIBELLES_AUDIENCE_ARI[a]}</FormLabel>
                      </FormItem>
                    )}
                  />
                ))}
              </div>
              <p className="text-muted-foreground mt-2 text-sm">
                Pour les personnes accompagnées, le module « Assistante Ari » du portail doit aussi être
                activé.
              </p>
            </fieldset>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle role="heading" aria-level={2}>
              Fournisseur et modèle
            </CardTitle>
            <CardDescription>
              {disponibiliteConnue
                ? 'Seuls les fournisseurs configurés sur le serveur peuvent être choisis.'
                : 'Le serveur n’a pas indiqué quels fournisseurs sont configurés : vérifiez les prérequis avant de choisir.'}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {statut.etat === 'erreur' && (
              <Alert>
                <TriangleAlertIcon aria-hidden />
                <AlertDescription>{statut.message}</AlertDescription>
              </Alert>
            )}
            <FormField
              control={form.control}
              name="fournisseur"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Fournisseur</FormLabel>
                  <FormControl>
                    <RadioGroup value={field.value} onValueChange={field.onChange} className="gap-2">
                      {FOURNISSEURS_ARI.map((f) => {
                        const id = `${base}-${f}`;
                        const indispo = dispo[f] === 'indisponible';
                        return (
                          <div key={f} className="flex items-start gap-3 rounded-lg border p-3">
                            <RadioGroupItem
                              id={id}
                              value={f}
                              disabled={indispo && field.value !== f}
                              aria-describedby={`${id}-aide`}
                              className="mt-0.5"
                            />
                            <div className="flex flex-col gap-0.5">
                              <Label htmlFor={id} className={indispo ? 'text-muted-foreground' : undefined}>
                                {LIBELLES_FOURNISSEUR_ARI[f]}
                                {dispo[f] === 'disponible' && f !== 'aucun' && (
                                  <span className="text-emerald-700 dark:text-emerald-400"> — configuré</span>
                                )}
                                {indispo && <span> — non configuré</span>}
                              </Label>
                              <p id={`${id}-aide`} className="text-muted-foreground text-sm">
                                {PREREQUIS_FOURNISSEUR[f]}
                                {FOURNISSEURS_EXTERNES.includes(f) &&
                                  ' Les requêtes quittent l’infrastructure Cloudflare.'}
                              </p>
                            </div>
                          </div>
                        );
                      })}
                    </RadioGroup>
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            {actif && fournisseur === 'aucun' && (
              <Alert>
                <InfoIcon aria-hidden />
                <AlertDescription>Avec « Aucun », Ari reste activée mais ne répond pas.</AlertDescription>
              </Alert>
            )}
            {aAccepter && (
              <Alert>
                <InfoIcon aria-hidden />
                <AlertDescription>
                  {initial.acceptationExterne
                    ? 'L’acceptation enregistrée vise un autre fournisseur : elle ne vaut pas pour celui-ci. '
                    : 'Ce fournisseur externe n’a pas encore été accepté. '}
                  Ari utilise Workers AI tant que vous n’enregistrez pas en confirmant le transfert des
                  données.
                </AlertDescription>
              </Alert>
            )}
            <AcceptationExterne acceptation={initial.acceptationExterne} fournisseur={fournisseur} />
            <FormField
              control={form.control}
              name="modele"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Modèle (facultatif)</FormLabel>
                  <FormControl>
                    <Input
                      className="h-11 sm:w-96 md:h-9"
                      placeholder="Modèle par défaut du fournisseur"
                      {...field}
                    />
                  </FormControl>
                  <FormDescription>
                    Identifiant exact du modèle chez le fournisseur ; laissez vide pour le défaut.
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle role="heading" aria-level={2}>
              Données et quotas
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <FormField
              control={form.control}
              name="contexteDossier"
              render={({ field }) => (
                <FormItem className="flex flex-row items-start gap-3 rounded-lg border p-3">
                  <FormControl>
                    <Switch checked={field.value} onCheckedChange={field.onChange} />
                  </FormControl>
                  <div className="flex flex-col gap-1">
                    <FormLabel>Autoriser l’envoi d’un contexte de dossier pseudonymisé</FormLabel>
                    <FormDescription>
                      Permet aux intervenant·e·s de demander une synthèse ou des suggestions à partir du
                      dossier, après pseudonymisation dans le navigateur. Les notes confidentielles ne sont
                      jamais transmises.
                    </FormDescription>
                  </div>
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="quotaJournalierParUtilisateur"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Quota journalier par utilisateur</FormLabel>
                  <div className="flex items-center gap-2">
                    <FormControl>
                      <Input
                        type="number"
                        inputMode="numeric"
                        className="h-11 w-32 md:h-9"
                        name={field.name}
                        ref={field.ref}
                        onBlur={field.onBlur}
                        value={Number.isFinite(field.value) ? field.value : ''}
                        onChange={(e) =>
                          field.onChange(e.target.value === '' ? Number.NaN : e.target.valueAsNumber)
                        }
                      />
                    </FormControl>
                    <span className="text-muted-foreground text-sm">requêtes / jour</span>
                  </div>
                  <FormDescription>Limite les coûts et les abus (0 = aucune requête).</FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
          </CardContent>
        </Card>

        <div className="flex flex-wrap gap-2">
          <Button
            type="submit"
            className="h-11 md:h-9"
            disabled={envoi || (!form.formState.isDirty && !aAccepter)}
          >
            {envoi && <Spinner aria-hidden />}
            Enregistrer
          </Button>
          <Button
            type="button"
            variant="outline"
            className="h-11 md:h-9"
            disabled={envoi || !form.formState.isDirty}
            onClick={() => form.reset()}
          >
            Annuler les modifications
          </Button>
        </div>
      </form>
    </Form>
  );
}

function EncartProtection() {
  return (
    <Card role="region" aria-label="Protection des données">
      <CardHeader>
        <CardTitle role="heading" aria-level={2} className="flex items-center gap-2">
          <ShieldCheckIcon aria-hidden className="size-5" /> Protection des données
        </CardTitle>
      </CardHeader>
      <CardContent>
        <ul className="flex list-disc flex-col gap-1.5 pl-5 text-sm">
          <li>Ari propose, l’humain valide : aucune écriture automatique dans les dossiers.</li>
          <li>Ari n’a aucun outil ni accès direct à la base de données.</li>
          <li>
            Le contexte est assemblé dans le navigateur, à partir de ce que la personne a déjà le droit de
            lire, puis pseudonymisé : noms remplacés, coordonnées supprimées, dates de naissance converties en
            âge.
          </li>
          <li>Les notes confidentielles ne sont jamais transmises.</li>
          <li>
            Aucune conversation n’est conservée sur le serveur ; chaque appel est journalisé sans son contenu.
          </li>
          <li>
            Les contenus de dossier sont traités comme des données non fiables ; les réponses sont affichées
            sans HTML.
          </li>
          <li>
            Pour les personnes accompagnées : pas de conseil juridique ni médical, et affichage immédiat des
            ressources d’urgence (911, 988, 811, 211) en cas de détresse, indépendamment du modèle.
          </li>
        </ul>
      </CardContent>
    </Card>
  );
}

function PanneauAri() {
  const etat = useConfigAdmin('ari');
  const initial = useMemo(() => ariEffective(etat.donnees), [etat.donnees]);
  const [statut, setStatut] = useState<EtatStatut>({ etat: 'chargement' });

  useEffect(() => {
    const controleur = new AbortController();
    lireStatutAri(controleur.signal)
      .then((s) => setStatut({ etat: 'ok', statut: s }))
      .catch((e: unknown) => {
        if (controleur.signal.aborted) return;
        setStatut({
          etat: 'erreur',
          message: `${messageErreur(e, 'Le statut d’Ari est indisponible.')} La disponibilité des fournisseurs n’a pas pu être vérifiée.`,
        });
      });
    return () => controleur.abort();
  }, []);

  return (
    <EtatConfig etat={etat}>
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
        <div className="flex min-w-0 flex-col gap-4">
          <DerniereModification config={etat.donnees} />
          {statut.etat === 'chargement' ? (
            <p className="text-muted-foreground flex items-center gap-2 text-sm" role="status">
              <Spinner aria-hidden /> Vérification des fournisseurs disponibles…
            </p>
          ) : (
            <FormulaireAri key={cleVersion(etat.donnees)} initial={initial} statut={statut} />
          )}
        </div>
        <EncartProtection />
      </div>
    </EtatConfig>
  );
}

/** `/admin/ari/` — activation, audiences, fournisseur et quotas de l'assistante (super administrateur). */
export default function AriConfigPage() {
  return (
    <>
      <EnTetePage
        titre="Assistante Ari"
        description="Activation, audiences, fournisseur, modèle et quotas de l’assistante."
        filAriane={FIL}
      />
      <Garde capacite="admin.config" repli={<AccesRefuse />}>
        <PanneauAri />
      </Garde>
    </>
  );
}
