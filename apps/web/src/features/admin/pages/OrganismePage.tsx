'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  adresseCourrielSchema,
  configOrganismeSaisieSchema,
  numeroTelephoneSchema,
  texteMoyenSchema,
  texteRequisSchema,
  type ConfigOrganismeSaisie,
} from '@diane/shared';
import { useMemo, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';

import { AccesRefuse, EnTetePage, useConfirmation } from '@/components/commun';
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { Garde } from '@/lib/auth';

import { DerniereModification, EtatConfig, cleVersion, useConfigAdmin } from '../composants/EtatConfig';
import { enregistrerConfig, messageErreur } from '../donnees';
import {
  FUSEAUX_HORAIRES_CANADA,
  organismeEffectif,
  paragraphes,
  verifierVersionConsentement,
  versionSuivante,
} from '../logique/configuration';

const FIL = [{ libelle: 'Administration' }, { libelle: 'Organisme' }];

function schemaFormulaire(enregistre: ConfigOrganismeSaisie) {
  return z
    .object({
      nom: texteRequisSchema,
      courriel: z.union([z.literal(''), adresseCourrielSchema]),
      telephone: z.union([z.literal(''), numeroTelephoneSchema]),
      adresse: texteMoyenSchema,
      fuseauHoraire: z.string().min(1, 'Choisissez un fuseau horaire.').max(64),
      mentionsConsentement: z.string().trim().min(1, 'Le texte du consentement est obligatoire.').max(20000),
      versionConsentement: z.string().trim().min(1, 'La version est obligatoire.').max(40),
    })
    .superRefine((v, ctx) => {
      const erreur = verifierVersionConsentement(enregistre, v);
      if (erreur) ctx.addIssue({ code: 'custom', path: ['versionConsentement'], message: erreur });
    });
}
type Saisie = z.input<ReturnType<typeof schemaFormulaire>>;
type Valeurs = z.output<ReturnType<typeof schemaFormulaire>>;

function versFormulaire(c: ConfigOrganismeSaisie): Saisie {
  return {
    nom: c.nom,
    courriel: c.courriel ?? '',
    telephone: c.telephone ?? '',
    adresse: c.adresse ?? '',
    fuseauHoraire: c.fuseauHoraire,
    mentionsConsentement: c.mentionsConsentement,
    versionConsentement: c.versionConsentement,
  };
}

function FormulaireOrganisme({ initial }: { initial: ConfigOrganismeSaisie }) {
  const confirmer = useConfirmation();
  const [envoi, setEnvoi] = useState(false);
  const schema = useMemo(() => schemaFormulaire(initial), [initial]);
  const form = useForm<Saisie, unknown, Valeurs>({
    resolver: zodResolver(schema),
    defaultValues: versFormulaire(initial),
  });
  const texte = useWatch({ control: form.control, name: 'mentionsConsentement' });
  const version = useWatch({ control: form.control, name: 'versionConsentement' });
  const nomOrganisme = useWatch({ control: form.control, name: 'nom' });
  const fuseaux = FUSEAUX_HORAIRES_CANADA.some((f) => f.valeur === initial.fuseauHoraire)
    ? FUSEAUX_HORAIRES_CANADA
    : [...FUSEAUX_HORAIRES_CANADA, { valeur: initial.fuseauHoraire, libelle: initial.fuseauHoraire }];

  const soumettre = form.handleSubmit(async (v) => {
    const config = configOrganismeSaisieSchema.parse({
      nom: v.nom,
      fuseauHoraire: v.fuseauHoraire,
      mentionsConsentement: v.mentionsConsentement,
      versionConsentement: v.versionConsentement,
      ...(v.courriel ? { courriel: v.courriel } : {}),
      ...(v.telephone ? { telephone: v.telephone } : {}),
      ...(v.adresse ? { adresse: v.adresse } : {}),
    });
    if (config.mentionsConsentement !== initial.mentionsConsentement.trim()) {
      const ok = await confirmer({
        titre: `Publier la version ${config.versionConsentement} du consentement ?`,
        description:
          'Les prochains consentements (recueil par l’équipe et pré-demandes du portail) présenteront ce nouveau texte. Les consentements déjà recueillis restent liés à la version signée ; renouvelez-les si les finalités changent.',
        libelleConfirmer: 'Publier la nouvelle version',
      });
      if (!ok) return;
    }
    setEnvoi(true);
    try {
      await enregistrerConfig('organisme', config);
      toast.success('Informations de l’organisme enregistrées.');
    } catch (e) {
      toast.error(messageErreur(e, 'Les informations n’ont pas pu être enregistrées.'));
      setEnvoi(false);
    }
  });

  return (
    <Form {...form}>
      <form onSubmit={(e) => void soumettre(e)} noValidate className="flex flex-col gap-6">
        <Card>
          <CardHeader>
            <CardTitle role="heading" aria-level={2}>
              Coordonnées
            </CardTitle>
            <CardDescription>
              Affichées sur le portail, dans les courriels et les documents produits.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 md:grid-cols-2">
            <FormField
              control={form.control}
              name="nom"
              render={({ field }) => (
                <FormItem className="md:col-span-2">
                  <FormLabel>Nom de l’organisme</FormLabel>
                  <FormControl>
                    <Input className="h-11 md:h-9" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="courriel"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Courriel (facultatif)</FormLabel>
                  <FormControl>
                    <Input type="email" inputMode="email" className="h-11 md:h-9" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="telephone"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Téléphone (facultatif)</FormLabel>
                  <FormControl>
                    <Input type="tel" inputMode="tel" className="h-11 md:h-9" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="adresse"
              render={({ field }) => (
                <FormItem className="md:col-span-2">
                  <FormLabel>Adresse (facultatif)</FormLabel>
                  <FormControl>
                    <Textarea rows={3} {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="fuseauHoraire"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Fuseau horaire</FormLabel>
                  <Select value={field.value} onValueChange={field.onChange}>
                    <FormControl>
                      <SelectTrigger className="h-11 w-full md:h-9">
                        <SelectValue />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {fuseaux.map((f) => (
                        <SelectItem key={f.valeur} value={f.valeur}>
                          {f.libelle}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormDescription>
                    Utilisé pour les rappels et les courriels envoyés par le serveur.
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
              Consentement éclairé
            </CardTitle>
            <CardDescription>
              Texte présenté lors du recueil du consentement (équipe et portail). Changer le texte impose de
              changer la version : chaque consentement recueilli conserve la version signée.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-6 lg:grid-cols-2">
            <div className="flex flex-col gap-4">
              <FormField
                control={form.control}
                name="versionConsentement"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Version du texte</FormLabel>
                    <div className="flex flex-wrap gap-2">
                      <FormControl>
                        <Input className="h-11 w-40 md:h-9" {...field} />
                      </FormControl>
                      <Button
                        type="button"
                        variant="outline"
                        className="h-11 md:h-9"
                        onClick={() =>
                          form.setValue('versionConsentement', versionSuivante(initial.versionConsentement), {
                            shouldDirty: true,
                            shouldValidate: true,
                          })
                        }
                      >
                        Version suivante
                      </Button>
                    </div>
                    <FormDescription>Version enregistrée : {initial.versionConsentement}</FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="mentionsConsentement"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Texte du consentement</FormLabel>
                    <FormControl>
                      <Textarea rows={18} className="font-mono text-sm" {...field} />
                    </FormControl>
                    <FormDescription>Séparez les paragraphes par une ligne vide.</FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
            <section aria-label="Aperçu du consentement" className="flex flex-col gap-2">
              <h3 className="text-sm font-medium">Aperçu du rendu</h3>
              <div className="bg-muted/40 max-h-[36rem] overflow-y-auto rounded-lg border p-4 text-sm leading-relaxed">
                <p className="text-muted-foreground mb-3 text-xs">
                  {nomOrganisme || 'Organisme'} — version {version || '—'}
                </p>
                {paragraphes(texte ?? '').map((p, i) => (
                  <p
                    key={i}
                    className={
                      i === 0 ? 'mb-3 font-semibold whitespace-pre-line' : 'mb-3 whitespace-pre-line'
                    }
                  >
                    {p}
                  </p>
                ))}
              </div>
            </section>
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

function PanneauOrganisme() {
  const etat = useConfigAdmin('organisme');
  const initial = useMemo(() => organismeEffectif(etat.donnees), [etat.donnees]);
  return (
    <EtatConfig etat={etat}>
      <div className="flex flex-col gap-4">
        <DerniereModification config={etat.donnees} />
        <FormulaireOrganisme key={cleVersion(etat.donnees)} initial={initial} />
      </div>
    </EtatConfig>
  );
}

/** `/admin/organisme/` — coordonnées, fuseau horaire et texte versionné du consentement. */
export default function OrganismePage() {
  return (
    <>
      <EnTetePage
        titre="Organisme"
        description="Coordonnées de l’organisme et texte du consentement éclairé."
        filAriane={FIL}
      />
      <Garde capacite="admin.config" repli={<AccesRefuse />}>
        <PanneauOrganisme />
      </Garde>
    </>
  );
}
