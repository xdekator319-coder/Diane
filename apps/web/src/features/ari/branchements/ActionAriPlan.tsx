'use client';

/**
 * « Proposer des objectifs avec Ari » dans l'en-tête de l'onglet Plan (`OngletPlan.actionsSupplementaires`).
 *
 * Contexte minimal : domaines du dossier, niveaux par domaine de la dernière évaluation (`dossier.urgences`, déjà
 * chargé) et titres des objectifs existants (même requête que l'onglet Plan : écoute partagée par le SDK, aucun
 * aller-retour de plus). La réponse est analysée de façon tolérante ; l'utilisateur choisit un objectif, qui
 * ouvre le formulaire pré-rempli du plan (`proposerObjectifAuPlan`) : rien n'est enregistré sans sa validation.
 * Si l'analyse échoue, seule la copie est offerte.
 */
import {
  LIBELLES_DOMAINE,
  LIBELLES_HORIZON_OBJECTIF,
  type Domaine,
  type DossierAvecId,
  type HorizonObjectif,
} from '@diane/shared';
import { orderBy, query } from 'firebase/firestore';
import { CheckIcon, ListPlusIcon } from 'lucide-react';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { proposerObjectifAuPlan, type SuggestionObjectif } from '@/features/plan';
import { useAuth } from '@/lib/auth';
import { refs, useCollection } from '@/lib/firestore';

import { ActionAri } from '../ActionAri';
import { useAriProposee } from './commun';
import { chargerPersonnesDossier } from './donnees';
import { analyserSuggestionsObjectifs, contextePlan, preparerProtection } from './logique';

export function ActionAriPlan({ dossier }: { dossier: DossierAvecId }) {
  const proposee = useAriProposee('suggerer_plan', { contexteDossier: true });
  const { peut } = useAuth();
  // Proposer n'a de sens que si l'utilisateur peut ensuite enregistrer l'objectif.
  if (!proposee || !peut('plan.ecrire', { dossier })) return null;
  return <ActionPlan dossier={dossier} />;
}

function ActionPlan({ dossier }: { dossier: DossierAvecId }) {
  const { peut, profil } = useAuth();
  // Requête identique à celle de l'onglet Plan (écoute mutualisée par le SDK Firestore).
  const requete = useMemo(() => query(refs.objectifs(dossier.id), orderBy('ordre')), [dossier.id]);
  const objectifs = useCollection(requete);

  return (
    <ActionAri
      fonction="suggerer_plan"
      libelle="Proposer des objectifs avec Ari"
      dossierId={dossier.id}
      className="min-h-11 md:min-h-9"
      desactive={objectifs.chargement}
      construireContexte={async () => {
        const personnes = await chargerPersonnesDossier(dossier, {
          lireBase: peut('dossier.lireBase', { dossier }),
          personnel: profil ? [{ prenom: profil.prenom, nom: profil.nom }] : [],
        });
        return contextePlan(
          {
            domaines: dossier.domaines,
            urgences: dossier.urgences ?? {},
            titresObjectifs: objectifs.donnees.map((o) => o.titre),
          },
          preparerProtection(personnes),
        );
      }}
      rendreResultat={(texte) => <ChoixObjectifs dossierId={dossier.id} texte={texte} />}
    />
  );
}

function ChoixObjectifs({ dossierId, texte }: { dossierId: string; texte: string }) {
  const suggestions = useMemo(() => analyserSuggestionsObjectifs(texte), [texte]);
  const [proposes, setProposes] = useState<ReadonlySet<number>>(new Set());

  if (suggestions.length === 0) {
    return (
      <Alert>
        <AlertDescription>
          La proposition n’a pas pu être découpée en objectifs. Copiez-la pour vous en inspirer dans le
          formulaire du plan.
        </AlertDescription>
      </Alert>
    );
  }

  const proposer = (i: number, s: SuggestionObjectif) => {
    proposerObjectifAuPlan(dossierId, s);
    setProposes((p) => new Set(p).add(i));
    toast.success('Objectif proposé au plan', {
      description: 'Le formulaire pré-rempli s’ouvre dans l’onglet Plan : relisez, ajustez puis enregistrez.',
    });
  };

  return (
    <section aria-label="Objectifs proposés" className="space-y-2">
      <p className="text-sm text-muted-foreground">
        Choisissez les objectifs à reprendre : chacun ouvre le formulaire du plan, pré-rempli, pour
        validation.
      </p>
      <ul className="space-y-2">
        {suggestions.map((s, i) => (
          <li
            key={`${i}-${s.titre}`}
            className="flex flex-wrap items-start justify-between gap-2 rounded-lg border p-3"
          >
            <div className="min-w-0 flex-1 space-y-1">
              <p className="font-medium">{s.titre}</p>
              <p className="text-xs text-muted-foreground">
                {[
                  s.domaine ? LIBELLES_DOMAINE[s.domaine as Domaine] : null,
                  s.horizon ? LIBELLES_HORIZON_OBJECTIF[s.horizon as HorizonObjectif] : null,
                  s.etapes?.length ? `${s.etapes.length} étape${s.etapes.length > 1 ? 's' : ''}` : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              variant={proposes.has(i) ? 'secondary' : 'default'}
              className="min-h-11 md:min-h-8"
              disabled={proposes.has(i)}
              onClick={() => proposer(i, s)}
            >
              {proposes.has(i) ? (
                <>
                  <CheckIcon aria-hidden /> Proposé
                </>
              ) : (
                <>
                  <ListPlusIcon aria-hidden /> Proposer au plan
                </>
              )}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
