'use client';

import { LIBELLES_CATEGORIE_PARTENAIRE } from '@diane/shared';
import { CheckIcon, SearchIcon } from 'lucide-react';
import { useId, useMemo, useState } from 'react';

import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAuth } from '@/lib/auth';
import { cn } from '@/lib/utils';

import { usePartenaires } from '../donnees';
import { filtrerPartenaires, FILTRES_PARTENAIRES_DEFAUT, type PartenaireAvecId } from '../logique';

export interface SelecteurPartenaireProps {
  libelle?: string;
  /** Identifiant du partenaire choisi. */
  valeur: string | null;
  onChange: (partenaire: PartenaireAvecId) => void;
  invalide?: boolean;
}

/** Choix d'un partenaire ACTIF de l'annuaire (recherche insensible aux accents). */
export function SelecteurPartenaire({
  libelle = 'Partenaire',
  valeur,
  onChange,
  invalide,
}: SelecteurPartenaireProps) {
  const { peut } = useAuth();
  const { donnees, chargement, erreur } = usePartenaires(peut('partenaire.lire'));
  const [texte, setTexte] = useState('');
  const id = useId();
  const resultats = useMemo(
    () => filtrerPartenaires(donnees, { ...FILTRES_PARTENAIRES_DEFAUT, texte }).slice(0, 30),
    [donnees, texte],
  );
  const choisi = donnees.find((p) => p.id === valeur);

  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>{libelle}</Label>
      <div className="relative">
        <SearchIcon
          aria-hidden
          className="text-muted-foreground absolute top-1/2 left-2.5 size-4 -translate-y-1/2"
        />
        <Input
          id={id}
          type="search"
          value={texte}
          onChange={(e) => setTexte(e.target.value)}
          placeholder="Rechercher dans l’annuaire…"
          autoComplete="off"
          aria-invalid={invalide}
          className="h-11 pl-8 md:h-9"
        />
      </div>
      {choisi && (
        <p className="text-sm">
          Sélection : <strong>{choisi.nom}</strong>
        </p>
      )}
      {erreur ? (
        <p className="text-destructive text-sm">{erreur.message}</p>
      ) : (
        <ul
          className="flex max-h-64 flex-col gap-1 overflow-y-auto"
          aria-busy={chargement}
          aria-label="Partenaires"
        >
          {resultats.map((p) => {
            const actif = p.id === valeur;
            return (
              <li key={p.id}>
                <button
                  type="button"
                  aria-pressed={actif}
                  onClick={() => onChange(p)}
                  className={cn(
                    'hover:bg-muted focus-visible:ring-ring/50 flex min-h-11 w-full items-center gap-2 rounded-md border px-3 py-2 text-left text-sm outline-none focus-visible:ring-3',
                    actif && 'border-primary bg-primary/5',
                  )}
                >
                  <span className="flex flex-1 flex-col">
                    <span className="font-medium">{p.nom}</span>
                    <span className="text-muted-foreground text-xs">
                      {p.categories.map((c) => LIBELLES_CATEGORIE_PARTENAIRE[c]).join(' · ')}
                      {p.territoire ? ` — ${p.territoire}` : ''}
                    </span>
                  </span>
                  {actif && <CheckIcon aria-hidden className="size-4" />}
                </button>
              </li>
            );
          })}
          {!chargement && resultats.length === 0 && (
            <li className="text-muted-foreground text-sm">Aucun partenaire actif ne correspond.</li>
          )}
        </ul>
      )}
    </div>
  );
}
