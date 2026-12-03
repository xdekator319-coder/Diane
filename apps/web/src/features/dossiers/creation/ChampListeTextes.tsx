'use client';

import { PlusIcon, XIcon } from 'lucide-react';
import { useId, useState, type KeyboardEvent } from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export interface ChampListeTextesProps {
  /** Identifiant du champ de saisie (lié au `<label>` par `FormLabel`). */
  id?: string;
  valeur: string[];
  onChange: (valeurs: string[]) => void;
  /** Nom accessible de la liste des éléments ajoutés (ex. « Langues ajoutées »). */
  libelleListe: string;
  /** Nom accessible du bouton de retrait d'un élément (ex. `(v) => \`Retirer la langue ${v}\``). */
  libelleRetrait: (valeur: string) => string;
  suggestions?: readonly string[];
  max?: number;
  'aria-describedby'?: string;
  'aria-invalid'?: boolean;
}

/** Liste de courts textes (ex. langues parlées) : saisie + Entrée ou « Ajouter », retrait par bouton. */
export function ChampListeTextes({
  id,
  valeur,
  onChange,
  libelleListe,
  libelleRetrait,
  suggestions = [],
  max = 20,
  ...aria
}: ChampListeTextesProps) {
  const [saisie, setSaisie] = useState('');
  const idListe = useId();

  const ajouter = () => {
    const t = saisie.trim();
    if (!t || valeur.length >= max) return;
    if (!valeur.some((v) => v.toLocaleLowerCase('fr-CA') === t.toLocaleLowerCase('fr-CA')))
      onChange([...valeur, t]);
    setSaisie('');
  };

  const surTouche = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      ajouter();
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex gap-2">
        <Input
          id={id}
          value={saisie}
          onChange={(e) => setSaisie(e.target.value.slice(0, 60))}
          onKeyDown={surTouche}
          list={suggestions.length > 0 ? idListe : undefined}
          autoComplete="off"
          className="min-h-11 md:min-h-9"
          {...aria}
        />
        <Button
          type="button"
          variant="outline"
          className="min-h-11 md:min-h-9"
          onClick={ajouter}
          disabled={!saisie.trim() || valeur.length >= max}
        >
          <PlusIcon aria-hidden data-icon="inline-start" />
          Ajouter
        </Button>
        {suggestions.length > 0 && (
          <datalist id={idListe}>
            {suggestions.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        )}
      </div>
      {valeur.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label={libelleListe}>
          {valeur.map((v) => (
            <li key={v}>
              <Badge variant="secondary" className="h-8 gap-1 pr-0.5 text-sm">
                {v}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => onChange(valeur.filter((x) => x !== v))}
                  aria-label={libelleRetrait(v)}
                >
                  <XIcon aria-hidden />
                </Button>
              </Badge>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
