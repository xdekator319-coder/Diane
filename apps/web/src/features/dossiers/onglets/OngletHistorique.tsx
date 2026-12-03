'use client';

import {
  LIBELLES_STATUT_HISTORIQUE,
  LIBELLES_TYPE_HISTORIQUE,
  type AvecId,
  type DossierAvecId,
  type Historique,
  type TypeHistorique,
} from '@diane/shared';
import { PencilIcon, PlusIcon } from 'lucide-react';
import { useMemo, useState } from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { formaterDate } from '@/lib/dates';
import { refs, useCollection } from '@/lib/firestore';

import { BandeauFige, EtatListe, IndicateurAttente, Section } from '../fiche/composants';
import { DialogueHistorique } from '../fiche/DialoguesSousDocuments';
import { useDroitsFiche } from '../fiche/droits';
import { ms } from '../fiche/logique';

type Filtre = 'tout' | TypeHistorique;

function periode(h: Historique): string | null {
  if (h.dateDebut && h.dateFin) return `Du ${formaterDate(h.dateDebut)} au ${formaterDate(h.dateFin)}`;
  if (h.dateDebut) return `Depuis le ${formaterDate(h.dateDebut)}`;
  if (h.dateFin) return `Jusqu’au ${formaterDate(h.dateFin)}`;
  return null;
}

/** Onglet « Historique » : accompagnements antérieurs et démarches en cours auprès d'autres organismes. */
export function OngletHistorique({ dossier }: { dossier: DossierAvecId }) {
  const droits = useDroitsFiche(dossier);
  const editable = droits.ecrireSensible && !droits.fige && !!droits.uid;
  const requete = useMemo(() => refs.historique(dossier.id), [dossier.id]);
  const etat = useCollection(requete);
  const [filtre, setFiltre] = useState<Filtre>('tout');
  const [edition, setEdition] = useState<{ element: AvecId<Historique> | null } | null>(null);

  // Tri client : les dates sont facultatives (un `orderBy` exclurait les entrées sans date).
  const entrees = useMemo(
    () =>
      etat.donnees
        .filter((h) => filtre === 'tout' || h.type === filtre)
        .sort(
          (a, b) =>
            (b.dateDebut ?? b.dateFin ?? '').localeCompare(a.dateDebut ?? a.dateFin ?? '') ||
            ms(b.creeLe) - ms(a.creeLe),
        ),
    [etat.donnees, filtre],
  );

  return (
    <div className="space-y-4">
      {droits.fige && droits.ecrireSensible && <BandeauFige />}
      <Section
        id="historique"
        titre="Historique et démarches"
        description={
          <>
            Accompagnements antérieurs et démarches en cours auprès d’autres organismes.{' '}
            <IndicateurAttente actif={etat.ecrituresEnAttente} />
          </>
        }
        actions={
          editable && (
            <Button
              variant="outline"
              className="min-h-11 md:min-h-8"
              onClick={() => setEdition({ element: null })}
            >
              <PlusIcon aria-hidden />
              Ajouter
            </Button>
          )
        }
      >
        <div className="space-y-3">
          <ToggleGroup
            type="single"
            variant="outline"
            value={filtre}
            onValueChange={(v) => v && setFiltre(v as Filtre)}
            aria-label="Filtrer par type"
          >
            <ToggleGroupItem value="tout" className="min-h-11 px-3 md:min-h-8">
              Tout
            </ToggleGroupItem>
            <ToggleGroupItem value="accompagnement" className="min-h-11 px-3 md:min-h-8">
              {LIBELLES_TYPE_HISTORIQUE.accompagnement}
            </ToggleGroupItem>
            <ToggleGroupItem value="demarche" className="min-h-11 px-3 md:min-h-8">
              {LIBELLES_TYPE_HISTORIQUE.demarche}
            </ToggleGroupItem>
          </ToggleGroup>
          <EtatListe
            etat={{ ...etat, donnees: entrees }}
            vide={
              filtre === 'tout' ? 'Aucun accompagnement ni démarche consigné.' : 'Aucune entrée de ce type.'
            }
          >
            <ul className="divide-y">
              {entrees.map((h) => (
                <li key={h.id} className="flex items-start justify-between gap-3 py-3">
                  <div className="min-w-0 space-y-1 text-sm">
                    <p className="flex flex-wrap items-center gap-2 font-medium">
                      {h.nature}
                      <Badge variant="secondary">{LIBELLES_TYPE_HISTORIQUE[h.type]}</Badge>
                      <Badge variant={h.statut === 'refuse' ? 'destructive' : 'outline'}>
                        {LIBELLES_STATUT_HISTORIQUE[h.statut]}
                      </Badge>
                    </p>
                    <p className="text-muted-foreground">
                      {h.organisme}
                      {h.referentExterne && ` · ${h.referentExterne}`}
                    </p>
                    {periode(h) && <p className="text-muted-foreground">{periode(h)}</p>}
                    {h.notes && <p className="break-words whitespace-pre-line">{h.notes}</p>}
                  </div>
                  {editable && (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-11 shrink-0 md:size-8"
                      onClick={() => setEdition({ element: h })}
                      aria-label={`Modifier « ${h.nature} »`}
                    >
                      <PencilIcon aria-hidden />
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </EtatListe>
        </div>
      </Section>
      {droits.uid && edition && (
        <DialogueHistorique
          dossierId={dossier.id}
          uid={droits.uid}
          element={edition.element}
          ouvert
          surChangementOuvert={(o) => !o && setEdition(null)}
        />
      )}
    </div>
  );
}
