'use client';

import {
  CATEGORIES_DOCUMENT,
  LIBELLES_CATEGORIE_DOCUMENT,
  LIBELLES_STATUT_DOCUMENT,
  STATUTS_DOCUMENT,
  type CategorieDocument,
} from '@diane/shared';
import { SearchIcon } from 'lucide-react';
import { useId } from 'react';

import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';

import type { Filtres, FiltreStatut, Tri } from '../logique/etats';

const LIBELLES_TRI: Record<Tri, string> = {
  recents: 'Plus récentes',
  echeance: 'Échéance la plus proche',
  nom: 'Nom (A à Z)',
};

/** Recherche par nom, filtres par catégorie et statut, tri, regroupement par catégorie. */
export function BarreFiltres({
  filtres,
  surChangement,
  regrouper,
  surRegrouper,
}: {
  filtres: Filtres;
  surChangement: (f: Filtres) => void;
  regrouper: boolean;
  surRegrouper: (v: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" role="search" aria-label="Filtrer les pièces">
      <div className="space-y-1 sm:col-span-2 lg:col-span-1">
        <Label htmlFor={`${id}-recherche`}>Rechercher</Label>
        <div className="relative">
          <SearchIcon
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            id={`${id}-recherche`}
            type="search"
            value={filtres.recherche}
            onChange={(e) => surChangement({ ...filtres, recherche: e.target.value })}
            placeholder="Nom de la pièce"
            className="min-h-11 pl-8 md:min-h-9"
            autoComplete="off"
          />
        </div>
      </div>
      <div className="space-y-1">
        <Label id={`${id}-categorie`}>Catégorie</Label>
        <Select
          value={filtres.categorie}
          onValueChange={(v) => surChangement({ ...filtres, categorie: v as CategorieDocument | 'toutes' })}
        >
          <SelectTrigger aria-labelledby={`${id}-categorie`} className="min-h-11 w-full md:min-h-9">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="toutes">Toutes les catégories</SelectItem>
            {CATEGORIES_DOCUMENT.map((c) => (
              <SelectItem key={c} value={c}>
                {LIBELLES_CATEGORIE_DOCUMENT[c]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1">
        <Label id={`${id}-statut`}>Statut</Label>
        <Select
          value={filtres.statut}
          onValueChange={(v) => surChangement({ ...filtres, statut: v as FiltreStatut })}
        >
          <SelectTrigger aria-labelledby={`${id}-statut`} className="min-h-11 w-full md:min-h-9">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="tous">Tous les statuts</SelectItem>
            <SelectItem value="a_valider">À valider</SelectItem>
            {STATUTS_DOCUMENT.map((s) => (
              <SelectItem key={s} value={s}>
                {LIBELLES_STATUT_DOCUMENT[s]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1">
        <Label id={`${id}-tri`}>Trier par</Label>
        <Select value={filtres.tri} onValueChange={(v) => surChangement({ ...filtres, tri: v as Tri })}>
          <SelectTrigger aria-labelledby={`${id}-tri`} className="min-h-11 w-full md:min-h-9">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {(Object.keys(LIBELLES_TRI) as Tri[]).map((t) => (
              <SelectItem key={t} value={t}>
                {LIBELLES_TRI[t]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="flex items-center gap-2 sm:col-span-2 lg:col-span-4">
        <Switch id={`${id}-regrouper`} checked={regrouper} onCheckedChange={surRegrouper} />
        <Label htmlFor={`${id}-regrouper`}>Regrouper par catégorie</Label>
      </div>
    </div>
  );
}
