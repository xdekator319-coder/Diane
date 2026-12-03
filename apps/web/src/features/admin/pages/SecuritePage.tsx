'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { configSecuriteSaisieSchema, type ConfigSecuriteSaisie } from '@diane/shared';
import { ShieldAlertIcon } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useForm, useWatch, type Control, type FieldPath } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';

import { AccesRefuse, EnTetePage, useConfirmation } from '@/components/commun';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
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
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import { Garde } from '@/lib/auth';

import { DerniereModification, EtatConfig, cleVersion, useConfigAdmin } from '../composants/EtatConfig';
import { enregistrerConfig, messageErreur } from '../donnees';
import {
  analyserListeEntiers,
  changementsSensiblesSecurite,
  formaterListeEntiers,
  securiteEffective,
} from '../logique/configuration';

const FIL = [{ libelle: 'Administration' }, { libelle: 'Sécurité' }];

const BORNES_RAPPELS = { min: 1, max: 336, maxElements: 5, unite: 'heures' };
const BORNES_EXPIRATION = { min: 1, max: 365, maxElements: 5, unite: 'jours' };

const entier = (min: number, max: number, unite: string) =>
  z
    .number({ error: 'Saisissez un nombre entier.' })
    .int('Saisissez un nombre entier.')
    .min(min, `Minimum : ${min} ${unite}.`)
    .max(max, `Maximum : ${max} ${unite}.`);

const liste = (bornes: typeof BORNES_RAPPELS) =>
  z.string().superRefine((v, ctx) => {
    const r = analyserListeEntiers(v, bornes);
    if (r.erreur) ctx.addIssue({ code: 'custom', message: r.erreur });
  });

const schema = z.object({
  mfaObligatoire: z.boolean(),
  partageEquipeBase: z.boolean(),
  verrouillageInactiviteMin: entier(1, 480, 'minutes'),
  inactiviteAlerteJours: entier(1, 365, 'jours'),
  rappelsHeures: liste(BORNES_RAPPELS),
  alerteExpirationJours: liste(BORNES_EXPIRATION),
  conservationAnnees: entier(1, 50, 'ans'),
});
type Valeurs = z.infer<typeof schema>;

function versFormulaire(c: ConfigSecuriteSaisie): Valeurs {
  return {
    ...c,
    rappelsHeures: formaterListeEntiers(c.rappelsHeures),
    alerteExpirationJours: formaterListeEntiers(c.alerteExpirationJours),
  };
}

function depuisFormulaire(v: Valeurs): ConfigSecuriteSaisie {
  return configSecuriteSaisieSchema.parse({
    ...v,
    rappelsHeures: analyserListeEntiers(v.rappelsHeures, BORNES_RAPPELS).valeurs,
    alerteExpirationJours: analyserListeEntiers(v.alerteExpirationJours, BORNES_EXPIRATION).valeurs,
  });
}

function ChampInterrupteur({
  control,
  name,
  libelle,
  aide,
}: {
  control: Control<Valeurs>;
  name: 'mfaObligatoire' | 'partageEquipeBase';
  libelle: string;
  aide: string;
}) {
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem className="flex flex-row items-start gap-3 rounded-lg border p-3">
          <FormControl>
            <Switch checked={field.value} onCheckedChange={field.onChange} />
          </FormControl>
          <div className="flex flex-col gap-1">
            <FormLabel>{libelle}</FormLabel>
            <FormDescription>{aide}</FormDescription>
          </div>
        </FormItem>
      )}
    />
  );
}

function ChampNombre({
  control,
  name,
  libelle,
  aide,
  unite,
}: {
  control: Control<Valeurs>;
  name: FieldPath<Valeurs>;
  libelle: string;
  aide: string;
  unite: string;
}) {
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem>
          <FormLabel>{libelle}</FormLabel>
          <div className="flex items-center gap-2">
            <FormControl>
              <Input
                type="number"
                inputMode="numeric"
                className="h-11 w-32 md:h-9"
                name={field.name}
                ref={field.ref}
                onBlur={field.onBlur}
                value={typeof field.value === 'number' && Number.isFinite(field.value) ? field.value : ''}
                onChange={(e) => field.onChange(e.target.value === '' ? Number.NaN : e.target.valueAsNumber)}
              />
            </FormControl>
            <span className="text-muted-foreground text-sm">{unite}</span>
          </div>
          <FormDescription>{aide}</FormDescription>
          <FormMessage />
        </FormItem>
      )}
    />
  );
}

function ChampListe({
  control,
  name,
  libelle,
  aide,
}: {
  control: Control<Valeurs>;
  name: 'rappelsHeures' | 'alerteExpirationJours';
  libelle: string;
  aide: string;
}) {
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem>
          <FormLabel>{libelle}</FormLabel>
          <FormControl>
            <Input inputMode="numeric" className="h-11 sm:w-64 md:h-9" {...field} />
          </FormControl>
          <FormDescription>{aide}</FormDescription>
          <FormMessage />
        </FormItem>
      )}
    />
  );
}

function FormulaireSecurite({ initial }: { initial: ConfigSecuriteSaisie }) {
  const confirmer = useConfirmation();
  const [envoi, setEnvoi] = useState(false);
  const form = useForm<Valeurs>({ resolver: zodResolver(schema), defaultValues: versFormulaire(initial) });
  const mfa = useWatch({ control: form.control, name: 'mfaObligatoire' });

  const soumettre = form.handleSubmit(async (v) => {
    const config = depuisFormulaire(v);
    const sensible = changementsSensiblesSecurite(initial, config);
    if (sensible.desactivationMfa) {
      const ok = await confirmer({
        titre: 'Désactiver la validation en deux étapes obligatoire ?',
        description:
          'Le personnel pourra accéder à des données sociales très sensibles avec un simple mot de passe. Un mot de passe volé ou deviné suffira alors pour consulter les dossiers. Le cahier des charges (§5.2) exige le 2FA pour l’ensemble du personnel : ne le désactivez que temporairement, pour un motif impérieux, et réactivez-le dès que possible.',
        libelleConfirmer: 'Désactiver le 2FA obligatoire',
        destructif: true,
      });
      if (!ok) return;
    }
    if (sensible.ouverturePartage) {
      const ok = await confirmer({
        titre: 'Ouvrir les fiches de base à tous les intervenants ?',
        description:
          'Chaque intervenant·e pourra consulter la fiche de base (identité, coordonnées, foyer) de tous les dossiers, et non plus seulement de ceux de son équipe.',
        libelleConfirmer: 'Ouvrir le partage',
      });
      if (!ok) return;
    }
    if (sensible.reductionConservation) {
      const ok = await confirmer({
        titre: 'Réduire la durée de conservation ?',
        description: `Les dossiers clos depuis plus de ${config.conservationAnnees} an${config.conservationAnnees > 1 ? 's' : ''} seront signalés comme arrivés au terme de conservation. Vérifiez vos obligations légales avant de réduire cette durée.`,
        libelleConfirmer: 'Réduire la durée',
        destructif: true,
      });
      if (!ok) return;
    }
    setEnvoi(true);
    try {
      await enregistrerConfig('securite', config);
      toast.success('Paramètres de sécurité enregistrés.');
    } catch (e) {
      toast.error(messageErreur(e, 'Les paramètres n’ont pas pu être enregistrés.'));
      setEnvoi(false);
    }
  });

  return (
    <Form {...form}>
      <form onSubmit={(e) => void soumettre(e)} noValidate className="flex flex-col gap-6">
        {!mfa && (
          <Alert variant="destructive">
            <ShieldAlertIcon aria-hidden />
            <AlertTitle>Validation en deux étapes non obligatoire</AlertTitle>
            <AlertDescription>
              {initial.mfaObligatoire
                ? 'Si vous enregistrez, le personnel pourra se connecter sans second facteur. Ce réglage expose les dossiers au vol de mot de passe.'
                : 'Actuellement, le personnel peut se connecter sans second facteur : les dossiers sont exposés au vol de mot de passe. Réactivez ce réglage dès que possible.'}
            </AlertDescription>
          </Alert>
        )}

        <Card>
          <CardHeader>
            <CardTitle role="heading" aria-level={2}>
              Accès et confidentialité
            </CardTitle>
            <CardDescription>S’appliquent immédiatement à toutes les sessions.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <ChampInterrupteur
              control={form.control}
              name="mfaObligatoire"
              libelle="Validation en deux étapes obligatoire pour le personnel"
              aide="Exige une application d’authentification (code TOTP) à chaque connexion du personnel. Fortement recommandé."
            />
            <ChampInterrupteur
              control={form.control}
              name="partageEquipeBase"
              libelle="Partage d’équipe des fiches de base"
              aide="Activé : tout intervenant·e consulte la fiche de base de tous les dossiers (vérification d’un dossier existant, remplacement). Désactivé : seulement les dossiers de son équipe. Les évaluations, notes et pièces sensibles restent toujours limitées à l’équipe."
            />
            <ChampNombre
              control={form.control}
              name="verrouillageInactiviteMin"
              libelle="Verrouillage après inactivité"
              unite="minutes"
              aide="L’application se verrouille après cette durée sans activité (1 à 480 minutes)."
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle role="heading" aria-level={2}>
              Alertes et rappels
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <ChampNombre
              control={form.control}
              name="inactiviteAlerteJours"
              libelle="Alerte d’inactivité d’un dossier"
              unite="jours"
              aide="L’équipe est alertée quand un dossier actif n’a eu aucun contact depuis cette durée (1 à 365 jours)."
            />
            <ChampListe
              control={form.control}
              name="rappelsHeures"
              libelle="Rappels de rendez-vous (heures avant)"
              aide="Jusqu’à 5 valeurs séparées par des virgules, de 1 à 336 heures (ex. : 48, 24)."
            />
            <ChampListe
              control={form.control}
              name="alerteExpirationJours"
              libelle="Alertes d’expiration des pièces (jours avant)"
              aide="Jusqu’à 5 valeurs séparées par des virgules, de 1 à 365 jours (ex. : 30, 7)."
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle role="heading" aria-level={2}>
              Conservation des données
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ChampNombre
              control={form.control}
              name="conservationAnnees"
              libelle="Durée de conservation après la clôture"
              unite="ans"
              aide="Au-delà, les dossiers sont signalés pour archivage définitif ou effacement (1 à 50 ans), conformément à vos obligations légales."
            />
          </CardContent>
        </Card>

        <div className="flex flex-wrap gap-2">
          <Button type="submit" className="h-11 md:h-9" disabled={envoi || !form.formState.isDirty}>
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

function PanneauSecurite() {
  const etat = useConfigAdmin('securite');
  const initial = useMemo(() => securiteEffective(etat.donnees), [etat.donnees]);
  return (
    <EtatConfig etat={etat}>
      <div className="flex flex-col gap-4">
        <DerniereModification config={etat.donnees} />
        <FormulaireSecurite key={cleVersion(etat.donnees)} initial={initial} />
      </div>
    </EtatConfig>
  );
}

/** `/admin/securite/` — paramètres de sécurité (super administrateur). */
export default function SecuritePage() {
  return (
    <>
      <EnTetePage
        titre="Sécurité"
        description="Validation en deux étapes, partage d’équipe, verrouillage, alertes et conservation."
        filAriane={FIL}
      />
      <Garde capacite="admin.config" repli={<AccesRefuse />}>
        <PanneauSecurite />
      </Garde>
    </>
  );
}
