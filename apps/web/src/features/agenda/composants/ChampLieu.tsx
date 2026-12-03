'use client';

import {
  LIBELLES_TYPE_LIEU_RDV,
  TYPES_LIEU_RDV,
  type AvecId,
  type LieuRendezVous,
  type Salle,
  type TypeLieuRendezVous,
} from '@diane/shared';

import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

const AIDE_DETAILS: Record<TypeLieuRendezVous, string> = {
  salle: 'Précisions (facultatif) : étage, accès…',
  domicile: 'Précisions logistiques (facultatif). L’adresse figure au dossier.',
  exterieur: 'Précisions (facultatif) : point de rencontre…',
  telephone: 'Consignes (facultatif) : qui appelle, numéro du poste…',
  visio: 'Lien ou consignes de connexion (facultatif).',
};

export interface ChampLieuProps {
  idBase: string;
  valeur: LieuRendezVous;
  onChange: (lieu: LieuRendezVous) => void;
  salles: readonly AvecId<Salle>[];
  types?: readonly TypeLieuRendezVous[];
  /** Message d'erreur (salle manquante, adresse manquante, conflit de salle). */
  erreur?: string | null;
  disabled?: boolean;
}

/** Saisie du lieu d'un rendez-vous ou d'un créneau (type, salle de l'organisme, adresse extérieure, précisions). */
export function ChampLieu({
  idBase,
  valeur,
  onChange,
  salles,
  types = TYPES_LIEU_RDV,
  erreur,
  disabled,
}: ChampLieuProps) {
  const idErreur = `${idBase}-erreur`;
  const proprietesErreur = erreur ? { 'aria-invalid': true, 'aria-describedby': idErreur } : {};
  // Les salles inactives restent proposées si elles sont déjà choisies (modification d'un ancien rendez-vous).
  const choix = salles.filter((s) => s.actif || s.id === valeur.salleId);

  return (
    <fieldset className="flex flex-col gap-3" disabled={disabled}>
      <legend className="mb-1 text-sm font-medium">Lieu</legend>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${idBase}-type`}>Type de lieu</Label>
          <Select
            value={valeur.type}
            onValueChange={(t) =>
              onChange({
                type: t as TypeLieuRendezVous,
                ...(valeur.details ? { details: valeur.details } : {}),
              })
            }
          >
            <SelectTrigger id={`${idBase}-type`} className="h-11 w-full md:h-9">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {types.map((t) => (
                <SelectItem key={t} value={t}>
                  {LIBELLES_TYPE_LIEU_RDV[t]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {valeur.type === 'salle' && (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${idBase}-salle`}>Salle</Label>
            {choix.length === 0 ? (
              <p className="text-muted-foreground text-sm">Aucune salle active n’est configurée.</p>
            ) : (
              <Select
                value={valeur.salleId ?? ''}
                onValueChange={(id) => {
                  const salle = salles.find((s) => s.id === id);
                  onChange({ ...valeur, salleId: id, salleNom: salle?.nom ?? '' });
                }}
              >
                <SelectTrigger id={`${idBase}-salle`} className="h-11 w-full md:h-9" {...proprietesErreur}>
                  <SelectValue placeholder="Choisir une salle…" />
                </SelectTrigger>
                <SelectContent>
                  {choix.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.nom}
                      {s.capacite ? ` (${s.capacite} pl.)` : ''}
                      {s.actif ? '' : ' — inactive'}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>
        )}

        {valeur.type === 'exterieur' && (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${idBase}-adresse`}>Adresse</Label>
            <Input
              id={`${idBase}-adresse`}
              className="h-11 md:h-9"
              maxLength={2000}
              value={valeur.adresse ?? ''}
              onChange={(e) => onChange({ ...valeur, adresse: e.target.value })}
              autoComplete="off"
              {...proprietesErreur}
            />
          </div>
        )}
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${idBase}-details`}>Précisions</Label>
        <Input
          id={`${idBase}-details`}
          className="h-11 md:h-9"
          maxLength={2000}
          value={valeur.details ?? ''}
          onChange={(e) => onChange({ ...valeur, details: e.target.value })}
          aria-describedby={`${idBase}-details-aide`}
          autoComplete="off"
        />
        <p id={`${idBase}-details-aide`} className="text-muted-foreground text-xs">
          {AIDE_DETAILS[valeur.type]}
        </p>
      </div>

      {erreur && (
        <p id={idErreur} role="alert" className="text-destructive text-sm">
          {erreur}
        </p>
      )}
    </fieldset>
  );
}

/** Erreur de complétude du lieu, ou `null`. */
export function erreurLieu(lieu: LieuRendezVous): string | null {
  if (lieu.type === 'salle' && !lieu.salleId) return 'Choisissez une salle.';
  if (lieu.type === 'exterieur' && !lieu.adresse?.trim()) return 'Indiquez l’adresse du lieu extérieur.';
  return null;
}
