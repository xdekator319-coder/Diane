'use client';

import { LIBELLES_MOTIF_CLOTURE, type AvecId, type DossierAvecId, type Evaluation } from '@diane/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { CheckCircle2Icon, CircleIcon, ClipboardCheckIcon } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';

import { useConfirmation } from '@/components/commun';
import { Button } from '@/components/ui/button';
import { Form } from '@/components/ui/form';
import { useAuth } from '@/lib/auth';
import { formaterDate } from '@/lib/dates';
import { refs, useCollection } from '@/lib/firestore';

import { ChampSelection, ChampZoneTexte } from './champs';
import { Section } from './composants';
import { DialogueEvaluation } from './DialogueEvaluation';
import { cloturerDossier } from './donnees';
import type { DroitsFiche } from './droits';
import { formulaireClotureSchema, type ValeursCloture } from './formulaires';
import { conservationPourCloture, ms } from './logique';

/**
 * Procédure guidée de clôture : 1) bilan final (évaluation « finale » proposée), 2) motif et bilan
 * de clôture, 3) confirmation. Fixe `conservationJusquau` selon `config/securite.conservationAnnees`.
 */
export function ProcedureCloture({ dossier, droits }: { dossier: DossierAvecId; droits: DroitsFiche }) {
  const { config } = useAuth();
  const confirmer = useConfirmation();
  const requete = useMemo(
    () => (droits.lireSensible ? refs.evaluations(dossier.id) : null),
    [droits.lireSensible, dossier.id],
  );
  const { donnees: evaluations, chargement, erreur } = useCollection(requete);
  const [evaluationOuverte, setEvaluationOuverte] = useState(false);
  const finale: AvecId<Evaluation> | null = useMemo(
    () => evaluations.filter((e) => e.type === 'finale').sort((a, b) => ms(b.date) - ms(a.date))[0] ?? null,
    [evaluations],
  );
  const conservation = conservationPourCloture(new Date(), config.securite.conservationAnnees);

  const form = useForm<ValeursCloture>({
    resolver: zodResolver(formulaireClotureSchema),
    defaultValues: { motif: undefined, bilan: '' },
  });

  const cloturer = async (valeurs: ValeursCloture) => {
    if (!droits.uid) return;
    const v = formulaireClotureSchema.parse(valeurs);
    const ok = await confirmer({
      titre: 'Clore ce dossier ?',
      description: `Motif : ${LIBELLES_MOTIF_CLOTURE[v.motif]}. Le dossier passera en lecture seule ; il sera conservé jusqu’au ${formaterDate(conservation)}, puis pourra être effacé. Il reste possible de le rouvrir.`,
      libelleConfirmer: 'Clore le dossier',
      destructif: true,
    });
    if (!ok) return;
    cloturerDossier({
      dossier,
      uid: droits.uid,
      motif: v.motif,
      bilan: v.bilan,
      conservationJusquau: conservation,
    });
    toast.success('Dossier clos');
  };

  const reprendreSynthese = () => {
    if (finale) form.setValue('bilan', finale.synthese, { shouldDirty: true, shouldValidate: true });
  };

  return (
    <Section
      id="procedure-cloture"
      titre="Clore le dossier"
      description="Procédure guidée : bilan final, motif, puis confirmation."
    >
      <ol className="space-y-6">
        <li className="space-y-2">
          <h3 className="flex items-center gap-2 text-sm font-semibold">
            {finale ? (
              <CheckCircle2Icon aria-hidden className="size-4 text-green-600 dark:text-green-500" />
            ) : (
              <CircleIcon aria-hidden className="text-muted-foreground size-4" />
            )}
            1. Bilan final
            <span className="sr-only">{finale ? ' (fait)' : ' (à faire)'}</span>
          </h3>
          {!droits.lireSensible ? (
            <p className="text-muted-foreground text-sm">
              L’évaluation finale relève des membres de l’équipe ayant accès aux données sensibles.
            </p>
          ) : chargement ? (
            <p className="text-muted-foreground text-sm">Chargement des évaluations…</p>
          ) : erreur ? (
            // Q-32 : ne pas conclure « aucune évaluation finale » sur un échec de lecture (risque de doublon).
            <p className="text-destructive text-sm" role="status">
              Les évaluations n’ont pas pu être vérifiées : {erreur.message}
            </p>
          ) : finale ? (
            <p className="text-sm">Évaluation finale du {formaterDate(finale.date)} enregistrée.</p>
          ) : (
            <p className="text-sm">
              Il est recommandé de réaliser une évaluation finale (grille des cinq domaines et indicateurs
              d’évolution) avant de clore le dossier.
            </p>
          )}
          {droits.ecrireSensible && !finale && !chargement && !erreur && (
            <Button
              variant="outline"
              className="min-h-11 md:min-h-8"
              onClick={() => setEvaluationOuverte(true)}
            >
              <ClipboardCheckIcon aria-hidden />
              Réaliser l’évaluation finale
            </Button>
          )}
        </li>

        <li className="space-y-3">
          <h3 className="text-sm font-semibold">2. Motif et bilan de clôture</h3>
          <Form {...form}>
            <form onSubmit={form.handleSubmit(cloturer)} noValidate className="space-y-4">
              <ChampSelection
                control={form.control}
                name="motif"
                libelle="Motif de clôture *"
                options={LIBELLES_MOTIF_CLOTURE}
                className="max-w-sm"
              />
              <ChampZoneTexte
                control={form.control}
                name="bilan"
                libelle="Bilan de clôture *"
                description="Résumé du parcours, objectifs atteints, suites données."
                lignes={6}
                maxLength={20000}
              />
              {finale && (
                <Button
                  type="button"
                  variant="ghost"
                  className="min-h-11 md:min-h-8"
                  onClick={reprendreSynthese}
                >
                  Reprendre la synthèse de l’évaluation finale
                </Button>
              )}
              <div className="bg-muted/50 rounded-lg border p-3 text-sm">
                <h3 className="font-semibold">3. Confirmation</h3>
                <p>
                  Date de clôture : aujourd’hui. Conservation jusqu’au{' '}
                  <strong>{formaterDate(conservation)}</strong> ({config.securite.conservationAnnees} ans).
                </p>
              </div>
              <Button type="submit" variant="destructive" className="min-h-11 md:min-h-9">
                Clore le dossier
              </Button>
            </form>
          </Form>
        </li>
      </ol>
      {droits.uid && evaluationOuverte && (
        <DialogueEvaluation
          dossier={dossier}
          uid={droits.uid}
          element={null}
          evaluations={evaluations}
          typeParDefaut="finale"
          ouvert
          surChangementOuvert={setEvaluationOuverte}
        />
      )}
    </Section>
  );
}
