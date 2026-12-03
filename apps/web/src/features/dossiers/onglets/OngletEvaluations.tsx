'use client';

import {
  DOMAINES_EVALUATION,
  INDICATEURS,
  LIBELLES_DOMAINE_EVALUATION,
  LIBELLES_ECHELLE_INDICATEUR,
  LIBELLES_INDICATEUR,
  LIBELLES_TYPE_EVALUATION,
  type AvecId,
  type DossierAvecId,
  type Evaluation,
} from '@diane/shared';
import { CheckCircle2Icon, ClipboardListIcon, EyeIcon, LockIcon, PencilIcon, PlusIcon } from 'lucide-react';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';

import { BadgeUrgence, EtatVide, nomMembre, useConfirmation, useMembresEquipe } from '@/components/commun';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { formaterDate, formaterDateHeure } from '@/lib/dates';
import { refs, useCollection } from '@/lib/firestore';

import { BandeauFige, EtatListe, IndicateurAttente, Section } from '../fiche/composants';
import { validerEvaluation } from '../fiche/donnees';
import { DialogueEvaluation } from '../fiche/DialogueEvaluation';
import { useDroitsFiche } from '../fiche/droits';
import { GrilleComparative } from '../fiche/GrilleComparative';
import { ms, serieIndicateurs } from '../fiche/logique';

/**
 * Onglet « Évaluations » : grille des cinq domaines (urgence globale calculée), bilans périodiques
 * avec indicateurs d'évolution, grille comparative et validation (une évaluation validée est figée).
 */
export function OngletEvaluations({ dossier }: { dossier: DossierAvecId }) {
  const droits = useDroitsFiche(dossier);
  const confirmer = useConfirmation();
  const { parUid } = useMembresEquipe({ actif: true });
  const requete = useMemo(() => refs.evaluations(dossier.id), [dossier.id]);
  const etat = useCollection(requete);
  const [edition, setEdition] = useState<{ element: AvecId<Evaluation> | null } | null>(null);
  const [detail, setDetail] = useState<AvecId<Evaluation> | null>(null);
  const editable = droits.ecrireSensible && !droits.fige && !!droits.uid;
  const nom = (uid: string) => {
    const m = parUid.get(uid);
    return m ? nomMembre(m) : null;
  };

  const evaluations = useMemo(
    () => [...etat.donnees].sort((a, b) => ms(b.date) - ms(a.date) || ms(b.creeLe) - ms(a.creeLe)),
    [etat.donnees],
  );
  const serie = useMemo(() => serieIndicateurs(etat.donnees), [etat.donnees]);
  const libelles = useMemo(() => new Map(serie.map((p) => [p.id, p.libelle])), [serie]);

  const valider = async (e: AvecId<Evaluation>) => {
    if (!droits.uid) return;
    const ok = await confirmer({
      titre: 'Valider cette évaluation ?',
      description: 'Une évaluation validée est figée : elle ne pourra plus être modifiée.',
      libelleConfirmer: 'Valider',
    });
    if (!ok) return;
    validerEvaluation({ dossierId: dossier.id, uid: droits.uid, evaluationId: e.id });
    toast.success('Évaluation validée');
  };

  return (
    <div className="space-y-4">
      {droits.fige && droits.ecrireSensible && <BandeauFige />}
      <Section
        id="evaluations"
        titre="Évaluations des besoins"
        description={
          <>
            Logement, alimentation, finances et droits, emploi et formation, santé et psychosocial.{' '}
            <IndicateurAttente actif={etat.ecrituresEnAttente} />
          </>
        }
        actions={
          editable && (
            <Button className="min-h-11 md:min-h-8" onClick={() => setEdition({ element: null })}>
              <PlusIcon aria-hidden />
              Nouvelle évaluation
            </Button>
          )
        }
      >
        <EtatListe etat={etat} vide="Aucune évaluation : réalisez l’évaluation initiale des besoins.">
          <ul className="divide-y">
            {evaluations.map((e) => (
              <li
                key={e.id}
                className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:justify-between"
              >
                <div className="min-w-0 space-y-1 text-sm">
                  <p className="flex flex-wrap items-center gap-2 font-medium">
                    {LIBELLES_TYPE_EVALUATION[e.type]}
                    {libelles.get(e.id) && libelles.get(e.id) !== LIBELLES_TYPE_EVALUATION[e.type] && (
                      <span className="text-muted-foreground font-normal">({libelles.get(e.id)})</span>
                    )}
                    <span className="text-muted-foreground font-normal">du {formaterDate(e.date)}</span>
                    <BadgeUrgence urgence={e.urgenceGlobale} />
                    {e.valide ? (
                      <Badge variant="secondary">
                        <LockIcon aria-hidden />
                        Validée
                      </Badge>
                    ) : (
                      <Badge variant="outline">À valider</Badge>
                    )}
                  </p>
                  <p className="text-muted-foreground">
                    {nom(e.creePar) ?? 'Membre de l’équipe'}
                    {e.valide &&
                      ` · validée${nom(e.valide.par) ? ` par ${nom(e.valide.par)}` : ''} le ${formaterDate(e.valide.le)}`}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" className="min-h-11 md:min-h-8" onClick={() => setDetail(e)}>
                    <EyeIcon aria-hidden />
                    Consulter
                  </Button>
                  {editable && !e.valide && (
                    <Button
                      variant="outline"
                      className="min-h-11 md:min-h-8"
                      onClick={() => setEdition({ element: e })}
                    >
                      <PencilIcon aria-hidden />
                      Modifier
                    </Button>
                  )}
                  {droits.validerBilan && droits.ecrireSensible && !droits.fige && !e.valide && (
                    <Button variant="outline" className="min-h-11 md:min-h-8" onClick={() => void valider(e)}>
                      <CheckCircle2Icon aria-hidden />
                      Valider
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </EtatListe>
      </Section>

      <Section
        id="grille-comparative"
        titre="Grille comparative des indicateurs"
        description="Stabilité résidentielle, autonomie financière, insertion et bien-être, de l’ouverture aux bilans."
      >
        {serie.length === 0 ? (
          <EtatVide
            icone={ClipboardListIcon}
            titre="Aucun indicateur coté"
            description="Les indicateurs sont cotés lors de l’ouverture (facultatif), des bilans et de l’évaluation finale."
          />
        ) : (
          <GrilleComparative serie={serie} />
        )}
      </Section>

      {droits.uid && edition && (
        <DialogueEvaluation
          dossier={dossier}
          uid={droits.uid}
          element={edition.element}
          evaluations={etat.donnees}
          typeParDefaut={etat.donnees.length === 0 ? 'initiale' : 'bilan'}
          ouvert
          surChangementOuvert={(o) => !o && setEdition(null)}
        />
      )}
      {detail && <DetailEvaluation evaluation={detail} fermer={() => setDetail(null)} />}
    </div>
  );
}

/** Consultation d'une évaluation (lecture seule). */
export function DetailEvaluation({
  evaluation: e,
  fermer,
}: {
  evaluation: AvecId<Evaluation>;
  fermer: () => void;
}) {
  return (
    <Dialog open onOpenChange={(o) => !o && fermer()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {LIBELLES_TYPE_EVALUATION[e.type]} du {formaterDate(e.date)}
          </DialogTitle>
          <DialogDescription className="flex flex-wrap items-center gap-2">
            Urgence globale : <BadgeUrgence urgence={e.urgenceGlobale} />
            {e.valide && <span>· validée le {formaterDateHeure(e.valide.le)}</span>}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4 text-sm">
          {DOMAINES_EVALUATION.map((d) => {
            const dom = e.domaines[d];
            if (!dom) return null;
            return (
              <section key={d} aria-labelledby={`detail-${d}`} className="space-y-1 rounded-lg border p-3">
                <h3 id={`detail-${d}`} className="flex flex-wrap items-center gap-2 font-semibold">
                  {LIBELLES_DOMAINE_EVALUATION[d]}
                  <BadgeUrgence urgence={dom.niveau} />
                </h3>
                {dom.besoins.length > 0 ? (
                  <ul className="list-disc pl-5">
                    {dom.besoins.map((b) => (
                      <li key={b}>{b}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-muted-foreground">Aucun besoin retenu.</p>
                )}
                {dom.commentaire && <p className="whitespace-pre-line">{dom.commentaire}</p>}
              </section>
            );
          })}
          {e.indicateurs && (
            <section aria-labelledby="detail-indicateurs" className="space-y-1">
              <h3 id="detail-indicateurs" className="font-semibold">
                Indicateurs d’évolution
              </h3>
              <ul className="grid gap-1 sm:grid-cols-2">
                {INDICATEURS.map((i) => {
                  const n = e.indicateurs?.[i];
                  return (
                    <li key={i}>
                      {LIBELLES_INDICATEUR[i]} : <strong>{n}</strong>
                      {n && (
                        <span className="text-muted-foreground"> ({LIBELLES_ECHELLE_INDICATEUR[n]})</span>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
          <section aria-labelledby="detail-synthese" className="space-y-1">
            <h3 id="detail-synthese" className="font-semibold">
              Synthèse des besoins
            </h3>
            <p className="whitespace-pre-line">{e.synthese || 'Aucune synthèse.'}</p>
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
}
