'use client';

import {
  CONFIDENTIALITES_NOTE,
  DOMAINES,
  LIBELLES_CONFIDENTIALITE_NOTE,
  LIBELLES_DOMAINE,
  LIBELLES_MODALITE_NOTE,
  MODALITES_NOTE,
  type ConfidentialiteNote,
  type Domaine,
  type ModaliteNote,
} from '@diane/shared';
import { RotateCcwIcon, SearchIcon, SlidersHorizontalIcon } from 'lucide-react';
import { useId, useState } from 'react';

import { ChampDate } from '@/components/commun';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

import { FILTRES_VIDES, nombreFiltresActifs, type FiltresNotes } from './logique';

/** Valeur sentinelle « tous » (Radix Select n'accepte pas la chaîne vide). */
const TOUS = '__tous__';

export interface FiltresNotesPanneauProps {
  filtres: FiltresNotes;
  onChange: (f: FiltresNotes) => void;
  auteurs: { id: string; nom: string }[];
  /** Le filtre de confidentialité n'est proposé que si des notes confidentielles sont lisibles. */
  avecConfidentialite: boolean;
}

/** Recherche avancée : mots-clés (toujours visibles), période, intervenant, modalité, thématique. */
export function FiltresNotesPanneau({
  filtres,
  onChange,
  auteurs,
  avecConfidentialite,
}: FiltresNotesPanneauProps) {
  const id = useId();
  const [ouvert, setOuvert] = useState(false);
  const actifs = nombreFiltresActifs(filtres);
  const maj = (partiel: Partial<FiltresNotes>) => onChange({ ...filtres, ...partiel });

  const selecteur = <V extends string>(
    cle: 'auteurId' | 'modalite' | 'thematique' | 'confidentialite',
    libelle: string,
    options: { valeur: V; libelle: string }[],
  ) => (
    <div className="space-y-1.5">
      <Label htmlFor={`${id}-${cle}`}>{libelle}</Label>
      <Select
        value={filtres[cle] ?? TOUS}
        onValueChange={(v) => maj({ [cle]: v === TOUS ? undefined : (v as V) } as Partial<FiltresNotes>)}
      >
        <SelectTrigger id={`${id}-${cle}`} className="min-h-11 w-full md:min-h-9">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={TOUS}>Tous</SelectItem>
          {options.map((o) => (
            <SelectItem key={o.valeur} value={o.valeur}>
              {o.libelle}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );

  return (
    <Collapsible open={ouvert} onOpenChange={setOuvert} className="space-y-3">
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Label htmlFor={`${id}-mots`} className="sr-only">
            Rechercher dans les notes
          </Label>
          <SearchIcon
            aria-hidden
            className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2"
          />
          <Input
            id={`${id}-mots`}
            type="search"
            placeholder="Mots-clés (sans tenir compte des accents)"
            className="min-h-11 pl-8 md:min-h-9"
            value={filtres.motsCles ?? ''}
            onChange={(e) => maj({ motsCles: e.target.value })}
            autoComplete="off"
          />
        </div>
        <CollapsibleTrigger asChild>
          <Button type="button" variant="outline" className="min-h-11 md:min-h-9" aria-expanded={ouvert}>
            <SlidersHorizontalIcon aria-hidden />
            <span className="hidden sm:inline">Filtres</span>
            {actifs > 0 && (
              <Badge
                variant="secondary"
                aria-label={`${actifs} filtre${actifs > 1 ? 's' : ''} actif${actifs > 1 ? 's' : ''}`}
              >
                {actifs}
              </Badge>
            )}
          </Button>
        </CollapsibleTrigger>
      </div>
      <CollapsibleContent>
        <fieldset className="bg-muted/40 grid gap-3 rounded-lg border p-3 sm:grid-cols-2 lg:grid-cols-3">
          <legend className="sr-only">Filtres du journal</legend>
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-du`}>Du</Label>
            <ChampDate
              id={`${id}-du`}
              value={filtres.du}
              max={filtres.au}
              onChange={(v) => maj({ du: v })}
              className="md:w-full"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-au`}>Au</Label>
            <ChampDate
              id={`${id}-au`}
              value={filtres.au}
              min={filtres.du}
              onChange={(v) => maj({ au: v })}
              className="md:w-full"
            />
          </div>
          {selecteur(
            'auteurId',
            'Intervenant·e',
            auteurs.map((a) => ({ valeur: a.id, libelle: a.nom })),
          )}
          {selecteur<ModaliteNote>(
            'modalite',
            'Type d’intervention',
            MODALITES_NOTE.map((m) => ({ valeur: m, libelle: LIBELLES_MODALITE_NOTE[m] })),
          )}
          {selecteur<Domaine>(
            'thematique',
            'Thématique',
            DOMAINES.map((d) => ({ valeur: d, libelle: LIBELLES_DOMAINE[d] })),
          )}
          {avecConfidentialite &&
            selecteur<ConfidentialiteNote>(
              'confidentialite',
              'Confidentialité',
              CONFIDENTIALITES_NOTE.map((c) => ({ valeur: c, libelle: LIBELLES_CONFIDENTIALITE_NOTE[c] })),
            )}
          <div className="flex items-end">
            <Button
              type="button"
              variant="ghost"
              className="min-h-11 md:min-h-9"
              disabled={actifs === 0 && !filtres.motsCles}
              onClick={() => onChange(FILTRES_VIDES)}
            >
              <RotateCcwIcon aria-hidden /> Réinitialiser
            </Button>
          </div>
        </fieldset>
      </CollapsibleContent>
    </Collapsible>
  );
}
