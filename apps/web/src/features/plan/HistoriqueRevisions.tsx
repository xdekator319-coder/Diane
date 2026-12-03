'use client';

import { LIBELLES_STATUT_ETAPE, LIBELLES_STATUT_OBJECTIF, type PlanRevision } from '@diane/shared';
import { orderBy, query } from 'firebase/firestore';
import { ArrowRightIcon, HistoryIcon, MinusIcon, PlusIcon, TriangleAlertIcon } from 'lucide-react';
import { useId, useMemo, useState, type ReactNode } from 'react';

import { AccesRefuse, Chargement, EtatVide } from '@/components/commun';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { formaterDateHeure } from '@/lib/dates';
import { refs, useCollection } from '@/lib/firestore';

import { comparaisonVide, comparerPlans, type ComparaisonPlan, type InstantanePlan } from './logique';

type Reference = 'precedente' | 'actuel';

/** Historique des révisions du plan, avec comparaison simple (ajouts, retraits, changements de statut). */
export function HistoriqueRevisions({
  dossierId,
  planActuel,
}: {
  dossierId: string;
  planActuel: InstantanePlan;
}) {
  const requete = useMemo(() => query(refs.planRevisions(dossierId), orderBy('date', 'desc')), [dossierId]);
  const { donnees: revisions, chargement, erreur, accesRefuse } = useCollection(requete);
  const [ouverte, setOuverte] = useState<string | null>(null);

  if (accesRefuse)
    return <AccesRefuse description="L’historique du plan n’est pas accessible." retour={null} />;
  if (chargement) return <Chargement variante="lignes" lignes={3} libelle="Chargement des révisions…" />;
  if (erreur) {
    return (
      <Alert variant="destructive">
        <TriangleAlertIcon aria-hidden />
        <AlertDescription>{erreur.message}</AlertDescription>
      </Alert>
    );
  }
  if (revisions.length === 0) {
    return (
      <EtatVide
        icone={HistoryIcon}
        titre="Aucune révision enregistrée"
        description="« Enregistrer une révision » fige l’état du plan avec un commentaire (ex. après un bilan avec la personne)."
      />
    );
  }

  return (
    <ol className="space-y-3">
      {revisions.map((r, i) => (
        <ElementRevision
          key={r.id}
          revision={r}
          precedente={revisions[i + 1]?.instantane ?? null}
          planActuel={planActuel}
          ouverte={ouverte === r.id}
          basculer={() => setOuverte((o) => (o === r.id ? null : r.id))}
        />
      ))}
    </ol>
  );
}

function ElementRevision({
  revision,
  precedente,
  planActuel,
  ouverte,
  basculer,
}: {
  revision: PlanRevision & { id: string };
  precedente: InstantanePlan | null;
  planActuel: InstantanePlan;
  ouverte: boolean;
  basculer: () => void;
}) {
  const idDetails = useId();
  const [reference, setReference] = useState<Reference>('precedente');
  const comparaison =
    reference === 'precedente'
      ? comparerPlans(precedente ?? { objectifs: [], etapes: [] }, revision.instantane)
      : comparerPlans(revision.instantane, planActuel);

  return (
    <li className="bg-card rounded-lg border p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-sm font-medium">{formaterDateHeure(revision.date)}</p>
          <p className="text-muted-foreground text-xs">
            Par {revision.parNom || 'auteur inconnu'} · {revision.instantane.objectifs.length} objectif
            {revision.instantane.objectifs.length > 1 ? 's' : ''}, {revision.instantane.etapes.length} étape
            {revision.instantane.etapes.length > 1 ? 's' : ''}
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          className="min-h-11 md:min-h-8"
          aria-expanded={ouverte}
          aria-controls={idDetails}
          onClick={basculer}
        >
          {ouverte ? 'Masquer les changements' : 'Voir les changements'}
        </Button>
      </div>
      {revision.commentaire && <p className="mt-2 text-sm whitespace-pre-wrap">{revision.commentaire}</p>}
      {ouverte && (
        <div id={idDetails} className="mt-3 space-y-3 border-t pt-3">
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            spacing={1}
            className="flex flex-wrap"
            value={reference}
            onValueChange={(v) => v && setReference(v as Reference)}
            aria-label="Comparer"
          >
            <ToggleGroupItem value="precedente" className="min-h-11 md:min-h-8">
              Depuis la révision précédente
            </ToggleGroupItem>
            <ToggleGroupItem value="actuel" className="min-h-11 md:min-h-8">
              Jusqu’au plan actuel
            </ToggleGroupItem>
          </ToggleGroup>
          {reference === 'precedente' && !precedente && (
            <p className="text-muted-foreground text-xs">
              Première révision : tout le plan apparaît comme ajouté.
            </p>
          )}
          <ResumeComparaison comparaison={comparaison} />
        </div>
      )}
    </li>
  );
}

function ResumeComparaison({ comparaison: c }: { comparaison: ComparaisonPlan }) {
  if (comparaisonVide(c)) return <p className="text-muted-foreground text-sm">Aucun changement.</p>;
  const sections: {
    titre: string;
    elements: { cle: string; contenu: ReactNode; type: 'ajout' | 'retrait' | 'statut' }[];
  }[] = [
    {
      titre: 'Objectifs',
      elements: [
        ...c.objectifsAjoutes.map((o) => ({ cle: `+${o.id}`, contenu: o.titre, type: 'ajout' as const })),
        ...c.objectifsRetires.map((o) => ({ cle: `-${o.id}`, contenu: o.titre, type: 'retrait' as const })),
        ...c.objectifsStatut.map((o) => ({
          cle: `~${o.id}`,
          type: 'statut' as const,
          contenu: (
            <>
              {o.titre} : {LIBELLES_STATUT_OBJECTIF[o.de]}{' '}
              <ArrowRightIcon aria-hidden className="inline size-3" />
              <span className="sr-only">devient</span> {LIBELLES_STATUT_OBJECTIF[o.a]}
            </>
          ),
        })),
      ],
    },
    {
      titre: 'Étapes',
      elements: [
        ...c.etapesAjoutees.map((e) => ({ cle: `+${e.id}`, contenu: e.titre, type: 'ajout' as const })),
        ...c.etapesRetirees.map((e) => ({ cle: `-${e.id}`, contenu: e.titre, type: 'retrait' as const })),
        ...c.etapesStatut.map((e) => ({
          cle: `~${e.id}`,
          type: 'statut' as const,
          contenu: (
            <>
              {e.titre} : {LIBELLES_STATUT_ETAPE[e.de]}{' '}
              <ArrowRightIcon aria-hidden className="inline size-3" />
              <span className="sr-only">devient</span> {LIBELLES_STATUT_ETAPE[e.a]}
            </>
          ),
        })),
      ],
    },
  ];
  return (
    <div className="space-y-3">
      {sections
        .filter((s) => s.elements.length > 0)
        .map((s) => (
          <section key={s.titre}>
            <h4 className="mb-1 text-xs font-semibold tracking-wide uppercase">{s.titre}</h4>
            <ul className="space-y-1 text-sm">
              {s.elements.map((el) => (
                <li key={el.cle} className="flex items-start gap-2">
                  {el.type === 'ajout' ? (
                    <PlusIcon
                      aria-hidden
                      className="mt-0.5 size-4 shrink-0 text-emerald-700 dark:text-emerald-400"
                    />
                  ) : el.type === 'retrait' ? (
                    <MinusIcon aria-hidden className="text-destructive mt-0.5 size-4 shrink-0" />
                  ) : (
                    <ArrowRightIcon
                      aria-hidden
                      className="mt-0.5 size-4 shrink-0 text-sky-700 dark:text-sky-400"
                    />
                  )}
                  <span>
                    <span className="sr-only">
                      {el.type === 'ajout'
                        ? 'Ajout : '
                        : el.type === 'retrait'
                          ? 'Retrait : '
                          : 'Changement de statut : '}
                    </span>
                    {el.contenu}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ))}
    </div>
  );
}
