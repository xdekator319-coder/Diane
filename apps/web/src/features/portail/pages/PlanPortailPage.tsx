'use client';

import type { Etape } from '@diane/shared';
import { CalendarClockIcon, CheckCircle2Icon, CircleIcon, ClipboardListIcon, HandIcon } from 'lucide-react';
import { useMemo, useState } from 'react';

import { AccesRefuse, Chargement, EnTetePage, EtatVide } from '@/components/commun';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { dateCivileAujourdhui, formaterDate } from '@/lib/dates';
import { cn } from '@/lib/utils';

import { BarreProgression } from '../composants/BarreProgression';
import { usePlanPartage, usePortail } from '../hooks';
import {
  echeanceDepassee,
  etapeTerminee,
  HORIZON_SIMPLE,
  RESPONSABLE_SIMPLE,
  resumerPlan,
  STATUT_ETAPE_SIMPLE,
} from '../logique/plan';

type EtapeVue = Etape & { id: string };

/** Mon plan : objectifs et étapes partagés par l'équipe (lecture seule), en langage simple. */
export default function PlanPortailPage() {
  const { dossierId, modules } = usePortail();
  const actif = modules.planPartage.actif;
  const { objectifs, etapes } = usePlanPartage(dossierId, actif);
  const [aujourdhui] = useState(() => dateCivileAujourdhui());
  const resume = useMemo(
    () => resumerPlan(objectifs.donnees, etapes.donnees),
    [objectifs.donnees, etapes.donnees],
  );

  if (!dossierId || !actif)
    return <AccesRefuse retour={{ href: '/portail/', libelle: 'Retour à mon espace' }} />;

  const echeance = (e: EtapeVue) =>
    e.echeance ? (
      <span
        className={cn(
          'flex items-center gap-1 text-sm',
          !etapeTerminee(e) && echeanceDepassee(e.echeance, aujourdhui)
            ? 'font-medium text-destructive'
            : 'text-muted-foreground',
        )}
      >
        <CalendarClockIcon className="size-4" aria-hidden />
        {!etapeTerminee(e) && echeanceDepassee(e.echeance, aujourdhui) ? 'Date dépassée : ' : 'Avant le '}
        {formaterDate(e.echeance)}
      </span>
    ) : null;

  const ligneEtape = (e: EtapeVue) => {
    const faite = etapeTerminee(e);
    const pourMoi = e.responsableType === 'beneficiaire' && !faite;
    return (
      <li
        key={e.id}
        className={cn(
          'flex gap-3 rounded-lg p-3',
          pourMoi ? 'border-2 border-primary bg-primary/5' : 'border',
        )}
      >
        {faite ? (
          <CheckCircle2Icon
            className="mt-0.5 size-5 shrink-0 text-green-700 dark:text-green-400"
            aria-hidden
          />
        ) : (
          <CircleIcon className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden />
        )}
        <div className="min-w-0 flex-1 space-y-1">
          <p
            className={cn('text-base font-medium break-words', faite && 'text-muted-foreground line-through')}
          >
            {e.titre}
          </p>
          {e.description && <p className="text-sm break-words text-muted-foreground">{e.description}</p>}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <Badge variant={pourMoi ? 'default' : 'secondary'}>{RESPONSABLE_SIMPLE[e.responsableType]}</Badge>
            <span className="text-sm">{STATUT_ETAPE_SIMPLE[e.statut]}</span>
            {echeance(e)}
          </div>
        </div>
      </li>
    );
  };

  const chargement = objectifs.chargement || etapes.chargement;
  const erreur = objectifs.erreur ?? etapes.erreur;
  const vide =
    resume.enCours.length === 0 && resume.atteints.length === 0 && resume.autresEtapes.length === 0;

  return (
    <>
      <EnTetePage
        titre="Mon plan"
        description="Les objectifs que vous avez fixés avec votre équipe et les prochaines étapes."
      />
      {chargement ? (
        <Chargement libelle="Chargement de votre plan…" />
      ) : erreur ? (
        <Alert variant="destructive">
          <AlertTitle>Votre plan n’a pas pu être affiché</AlertTitle>
          <AlertDescription>Vérifiez votre connexion, puis rechargez la page.</AlertDescription>
        </Alert>
      ) : vide ? (
        <EtatVide
          icone={ClipboardListIcon}
          titre="Votre plan n’est pas encore prêt"
          description="Vous le construirez avec votre intervenant·e. Il apparaîtra ici dès qu’il sera partagé avec vous."
        />
      ) : (
        <div className="space-y-8">
          <section aria-labelledby="titre-a-faire" className="space-y-3">
            <h2 id="titre-a-faire" className="flex items-center gap-2 text-xl font-semibold">
              <HandIcon className="size-5 text-primary" aria-hidden />
              Ce que vous avez à faire
            </h2>
            {resume.aFaire.length === 0 ? (
              <p className="text-base text-muted-foreground">Rien de votre côté pour le moment. Bravo !</p>
            ) : (
              <ul className="space-y-2">{resume.aFaire.map(ligneEtape)}</ul>
            )}
          </section>

          {resume.enCours.length > 0 && (
            <section aria-labelledby="titre-objectifs" className="space-y-3">
              <h2 id="titre-objectifs" className="text-xl font-semibold">
                Vos objectifs
              </h2>
              <ul className="space-y-4">
                {resume.enCours.map((o) => (
                  <li key={o.objectif.id}>
                    <Card>
                      <CardHeader className="pb-2">
                        <CardTitle className="text-lg">
                          <h3 className="break-words">{o.objectif.titre}</h3>
                        </CardTitle>
                        <p className="text-sm text-muted-foreground">{HORIZON_SIMPLE[o.objectif.horizon]}</p>
                      </CardHeader>
                      <CardContent className="space-y-3">
                        {o.objectif.description && (
                          <p className="text-base break-words">{o.objectif.description}</p>
                        )}
                        {o.total > 0 && (
                          <div className="space-y-1">
                            <BarreProgression
                              valeur={o.pourcentage}
                              libelle={`Avancement : ${o.objectif.titre}`}
                              texteValeur={`${o.faites} étape(s) faite(s) sur ${o.total}`}
                            />
                            <p className="text-sm text-muted-foreground">
                              {o.faites} étape{o.faites > 1 ? 's' : ''} faite{o.faites > 1 ? 's' : ''} sur{' '}
                              {o.total}
                            </p>
                          </div>
                        )}
                        {o.etapes.length > 0 ? (
                          <ol className="space-y-2">{o.etapes.map(ligneEtape)}</ol>
                        ) : (
                          <p className="text-sm text-muted-foreground">
                            Les étapes seront précisées avec votre équipe.
                          </p>
                        )}
                      </CardContent>
                    </Card>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {resume.autresEtapes.length > 0 && (
            <section aria-labelledby="titre-autres-etapes" className="space-y-3">
              <h2 id="titre-autres-etapes" className="text-xl font-semibold">
                Autres étapes
              </h2>
              <ul className="space-y-2">{resume.autresEtapes.map(ligneEtape)}</ul>
            </section>
          )}

          {resume.atteints.length > 0 && (
            <section aria-labelledby="titre-atteints" className="space-y-3">
              <h2 id="titre-atteints" className="text-xl font-semibold">
                Ce que vous avez déjà accompli
              </h2>
              <ul className="space-y-2">
                {resume.atteints.map((o) => (
                  <li key={o.objectif.id} className="flex items-center gap-3 rounded-lg border p-3 text-base">
                    <CheckCircle2Icon
                      className="size-5 shrink-0 text-green-700 dark:text-green-400"
                      aria-hidden
                    />
                    <span className="break-words">{o.objectif.titre}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </>
  );
}
