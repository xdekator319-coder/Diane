'use client';

import { LIBELLES_ROLE, type AvecId, type MembreEquipe, type Role } from '@diane/shared';
import { query, where } from 'firebase/firestore';
import { ChevronsUpDownIcon, XIcon } from 'lucide-react';
import { useMemo, useState } from 'react';

import { Button } from '@/components/ui/button';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useCollection } from '@/lib/firestore/hooks';
import { refs } from '@/lib/firestore/refs';
import { cn } from '@/lib/utils';

/** Nom affiché d'un membre (« Prénom Nom »). */
export function nomMembre(m: Pick<MembreEquipe, 'prenom' | 'nom'>): string {
  return `${m.prenom} ${m.nom}`.trim();
}

/**
 * Membres ACTIFS de l'équipe (`equipe`, lisible par le personnel), triés par nom.
 * `parUid` permet d'afficher un nom à partir d'un uid.
 */
export function useMembresEquipe(options: { roles?: readonly Role[]; actif?: boolean } = {}) {
  const actif = options.actif ?? true;
  const requete = useMemo(() => query(refs.equipe(), where('actif', '==', actif)), [actif]);
  const { donnees, chargement, erreur } = useCollection(requete);
  const cleRoles = options.roles?.join('|') ?? '';
  const membres = useMemo(() => {
    const roles = cleRoles ? cleRoles.split('|') : null;
    return donnees
      .filter((m) => !roles || roles.includes(m.role))
      .sort((a, b) => nomMembre(a).localeCompare(nomMembre(b), 'fr-CA'));
  }, [donnees, cleRoles]);
  const parUid = useMemo(() => new Map(donnees.map((m) => [m.id, m])), [donnees]);
  return { membres, parUid, chargement, erreur };
}

interface ProprietesCommunes {
  /** Nom accessible du sélecteur (ex. « Référent·e »). Obligatoire si aucun `<label>` n'est associé via `id`. */
  libelle: string;
  id?: string;
  /** Restreint aux rôles donnés (ex. `['intervenant', 'admin']`). */
  roles?: readonly Role[];
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  'aria-invalid'?: boolean;
}

export type SelecteurMembreEquipeProps = ProprietesCommunes &
  (
    | { multiple?: false; valeur: string | null | undefined; onChange: (uid: string | null) => void }
    | { multiple: true; valeur: readonly string[]; onChange: (uids: string[]) => void }
  );

/**
 * Sélection d'un ou plusieurs membres de l'équipe, avec recherche (clavier : flèches, Entrée, Échap).
 * ```tsx
 * <SelecteurMembreEquipe libelle="Référent·e" roles={['intervenant']} valeur={referentId} onChange={setReferentId} />
 * <SelecteurMembreEquipe multiple libelle="Équipe" valeur={equipeIds} onChange={setEquipeIds} />
 * ```
 */
export function SelecteurMembreEquipe(props: SelecteurMembreEquipeProps) {
  const { libelle, id, roles, placeholder = 'Choisir…', disabled, className } = props;
  const [ouvert, setOuvert] = useState(false);
  const { membres, parUid, chargement } = useMembresEquipe({ roles });

  const selection: string[] = props.multiple ? [...props.valeur] : props.valeur ? [props.valeur] : [];
  const resume =
    selection.length === 0
      ? placeholder
      : selection.length === 1
        ? parUid.get(selection[0]!)
          ? nomMembre(parUid.get(selection[0]!)!)
          : '1 personne'
        : `${selection.length} personnes`;

  const basculer = (uid: string) => {
    if (props.multiple) {
      props.onChange(selection.includes(uid) ? selection.filter((u) => u !== uid) : [...selection, uid]);
    } else {
      props.onChange(selection[0] === uid ? null : uid);
      setOuvert(false);
    }
  };

  return (
    <Popover open={ouvert} onOpenChange={setOuvert}>
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={ouvert}
          aria-label={`${libelle} : ${resume}`}
          aria-invalid={props['aria-invalid']}
          disabled={disabled}
          className={cn('min-h-11 w-full justify-between font-normal md:min-h-9', className)}
        >
          <span className={cn('truncate', selection.length === 0 && 'text-muted-foreground')}>{resume}</span>
          <ChevronsUpDownIcon aria-hidden className="opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-(--radix-popover-trigger-width) min-w-64 p-0" align="start">
        <Command
          filter={(valeur, recherche) =>
            valeur.toLocaleLowerCase('fr-CA').includes(recherche.toLocaleLowerCase('fr-CA')) ? 1 : 0
          }
        >
          <CommandInput placeholder="Rechercher une personne…" aria-label={`Rechercher : ${libelle}`} />
          <CommandList>
            <CommandEmpty>{chargement ? 'Chargement…' : 'Aucune personne trouvée.'}</CommandEmpty>
            <CommandGroup>
              {membres.map((m: AvecId<MembreEquipe>) => {
                const choisi = selection.includes(m.id);
                return (
                  <CommandItem
                    key={m.id}
                    value={`${nomMembre(m)} ${LIBELLES_ROLE[m.role]} ${m.id}`}
                    onSelect={() => basculer(m.id)}
                    data-checked={choisi}
                    className="min-h-11 md:min-h-8"
                  >
                    <span className="flex-1 truncate">{nomMembre(m)}</span>
                    <span className="text-muted-foreground text-xs">{LIBELLES_ROLE[m.role]}</span>
                  </CommandItem>
                );
              })}
            </CommandGroup>
          </CommandList>
        </Command>
        {props.multiple && selection.length > 0 && (
          <div className="border-t p-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="w-full"
              onClick={() => props.onChange([])}
            >
              <XIcon aria-hidden /> Tout désélectionner
            </Button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
