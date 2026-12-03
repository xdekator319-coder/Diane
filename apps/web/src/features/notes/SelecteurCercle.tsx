'use client';

import { LIBELLES_ROLE } from '@diane/shared';
import { useId } from 'react';

import { nomMembre, useMembresEquipe } from '@/components/commun';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';

/** Rôles pouvant lire une note confidentielle dont ils sont membres du cercle (règles Firestore). */
const ROLES_CERCLE = new Set(['intervenant', 'admin', 'superadmin']);

export interface SelecteurCercleProps {
  /** Membres de l'équipe du dossier (candidats au cercle). */
  equipeIds: readonly string[];
  /** Auteur (toujours membre du cercle : non sélectionnable). */
  auteurId: string;
  valeur: readonly string[];
  onChange: (uids: string[]) => void;
}

/**
 * Choix du cercle d'une note confidentielle parmi l'équipe du dossier (cases à cocher : rapide au doigt,
 * lisible par les lecteurs d'écran). Aucune case cochée = l'auteur seul.
 */
export function SelecteurCercle({ equipeIds, auteurId, valeur, onChange }: SelecteurCercleProps) {
  const idBase = useId();
  const { parUid, chargement } = useMembresEquipe();
  // Candidats : équipe du dossier + membres déjà dans le cercle (modification), sauf l'auteur.
  const candidats = [...new Set([...equipeIds, ...valeur])]
    .filter((uid) => uid !== auteurId)
    .map((uid) => ({ uid, membre: parUid.get(uid) }))
    .filter(({ uid, membre }) => (membre ? ROLES_CERCLE.has(membre.role) : valeur.includes(uid)))
    .sort((a, b) =>
      (a.membre ? nomMembre(a.membre) : '').localeCompare(b.membre ? nomMembre(b.membre) : '', 'fr-CA'),
    );

  const basculer = (uid: string, coche: boolean) =>
    onChange(coche ? [...new Set([...valeur, uid])] : valeur.filter((u) => u !== uid));

  return (
    <fieldset className="space-y-2 rounded-md border border-amber-300 bg-amber-50/60 p-3 dark:border-amber-800 dark:bg-amber-950/30">
      <legend className="px-1 text-sm font-medium">Cercle de confidentialité</legend>
      <p className="text-muted-foreground text-xs">
        Vous faites toujours partie du cercle. Sans autre sélection, la note n’est visible que par vous (et
        par les personnes disposant d’un accès complet aux notes confidentielles).
      </p>
      {chargement && candidats.length === 0 ? (
        <p className="text-muted-foreground text-sm">Chargement de l’équipe…</p>
      ) : candidats.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          Aucun autre membre de l’équipe du dossier ne peut être ajouté.
        </p>
      ) : (
        <ul className="grid gap-1 sm:grid-cols-2">
          {candidats.map(({ uid, membre }) => {
            const id = `${idBase}-${uid}`;
            return (
              <li key={uid} className="flex min-h-11 items-center gap-2 md:min-h-8">
                <Checkbox
                  id={id}
                  checked={valeur.includes(uid)}
                  onCheckedChange={(c) => basculer(uid, c === true)}
                />
                <Label htmlFor={id} className="flex-1 font-normal">
                  {membre ? nomMembre(membre) : 'Membre inactif'}
                  {membre && (
                    <span className="text-muted-foreground ml-1 text-xs">({LIBELLES_ROLE[membre.role]})</span>
                  )}
                </Label>
              </li>
            );
          })}
        </ul>
      )}
    </fieldset>
  );
}
