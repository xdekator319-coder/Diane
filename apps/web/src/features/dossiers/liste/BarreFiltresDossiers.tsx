'use client';

import {
  DOMAINES,
  LIBELLES_DOMAINE,
  LIBELLES_STATUT_DOSSIER,
  LIBELLES_URGENCE,
  STATUTS_DOSSIER,
  URGENCES,
  type Domaine,
  type StatutDossier,
} from '@diane/shared';
import { RotateCcwIcon, SearchIcon } from 'lucide-react';
import { useId } from 'react';

import { SelecteurMembreEquipe } from '@/components/commun';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

import { LIBELLES_TRI, type FiltresListe, type FiltreUrgence, type TriListe } from './planRequete';

export interface BarreFiltresDossiersProps {
  filtres: FiltresListe;
  onChange: (filtres: FiltresListe) => void;
  tri: TriListe;
  onTriChange: (tri: TriListe) => void;
  /** Intervenant sans partage d'équipe : « Mes dossiers » est imposé. */
  restreintEquipe: boolean;
  onReinitialiser: () => void;
}

const CLASSE_CHAMP = 'min-h-11 w-full md:min-h-9';

/** Recherche, filtres (statut, urgence, domaine, référent, « mes dossiers ») et tri de la liste. */
export function BarreFiltresDossiers({
  filtres,
  onChange,
  tri,
  onTriChange,
  restreintEquipe,
  onReinitialiser,
}: BarreFiltresDossiersProps) {
  const id = useId();
  const maj = <K extends keyof FiltresListe>(cle: K, valeur: FiltresListe[K]) =>
    onChange({ ...filtres, [cle]: valeur });

  return (
    <section aria-label="Recherche et filtres" className="flex flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-recherche`}>Rechercher</Label>
        <div className="relative md:max-w-xl">
          <SearchIcon
            aria-hidden
            className="text-muted-foreground absolute top-1/2 left-2.5 size-4 -translate-y-1/2"
          />
          <Input
            id={`${id}-recherche`}
            type="search"
            autoComplete="off"
            spellCheck={false}
            value={filtres.recherche}
            onChange={(e) => maj('recherche', e.target.value)}
            placeholder="Nom, prénom, numéro, téléphone ou date de naissance"
            aria-describedby={`${id}-aide`}
            className="min-h-11 pl-8 md:min-h-9"
          />
        </div>
        <p id={`${id}-aide`} className="text-muted-foreground text-xs">
          Ex. : « Tremblay », « D-261203-ABCD », « 514 555 0123 » ou « 1980-05-02 ».
        </p>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-statut`}>Statut</Label>
          <Select value={filtres.statut} onValueChange={(v) => maj('statut', v as StatutDossier | 'tous')}>
            <SelectTrigger id={`${id}-statut`} className={CLASSE_CHAMP}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="tous">Tous les statuts</SelectItem>
              {STATUTS_DOSSIER.map((s) => (
                <SelectItem key={s} value={s}>
                  {LIBELLES_STATUT_DOSSIER[s]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-urgence`}>Urgence</Label>
          <Select value={filtres.urgence} onValueChange={(v) => maj('urgence', v as FiltreUrgence)}>
            <SelectTrigger id={`${id}-urgence`} className={CLASSE_CHAMP}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="toutes">Toutes</SelectItem>
              {[...URGENCES].reverse().map((u) => (
                <SelectItem key={u} value={u}>
                  {LIBELLES_URGENCE[u]}
                </SelectItem>
              ))}
              <SelectItem value="non_evaluee">Non évaluée</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-domaine`}>Domaine</Label>
          <Select value={filtres.domaine} onValueChange={(v) => maj('domaine', v as Domaine | 'tous')}>
            <SelectTrigger id={`${id}-domaine`} className={CLASSE_CHAMP}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="tous">Tous les domaines</SelectItem>
              {DOMAINES.map((d) => (
                <SelectItem key={d} value={d}>
                  {LIBELLES_DOMAINE[d]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-referent`}>Référent·e</Label>
          <SelecteurMembreEquipe
            id={`${id}-referent`}
            libelle="Référent·e"
            roles={['intervenant', 'admin', 'superadmin']}
            placeholder="Tous"
            valeur={filtres.referentId}
            onChange={(uid) => maj('referentId', uid)}
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-tri`}>Trier par</Label>
          <Select value={tri} onValueChange={(v) => onTriChange(v as TriListe)}>
            <SelectTrigger id={`${id}-tri`} className={CLASSE_CHAMP}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(Object.keys(LIBELLES_TRI) as TriListe[]).map((t) => (
                <SelectItem key={t} value={t}>
                  {LIBELLES_TRI[t]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="flex flex-col justify-end gap-2">
          <div className="flex min-h-11 items-center gap-2 md:min-h-9">
            <Checkbox
              id={`${id}-mes`}
              checked={restreintEquipe || filtres.mesDossiers}
              disabled={restreintEquipe}
              onCheckedChange={(v) => maj('mesDossiers', v === true)}
              aria-describedby={restreintEquipe ? `${id}-mes-aide` : undefined}
            />
            <Label htmlFor={`${id}-mes`}>Mes dossiers seulement</Label>
          </div>
          {restreintEquipe && (
            <p id={`${id}-mes-aide`} className="text-muted-foreground text-xs">
              Selon la configuration de l’organisme, vous ne voyez que les dossiers de vos équipes.
            </p>
          )}
        </div>
      </div>

      <div>
        <Button type="button" variant="ghost" className="min-h-11 md:min-h-8" onClick={onReinitialiser}>
          <RotateCcwIcon aria-hidden data-icon="inline-start" />
          Réinitialiser les filtres
        </Button>
      </div>
    </section>
  );
}
