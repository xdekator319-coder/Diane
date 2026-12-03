'use client';

import {
  DOMAINES,
  LIBELLES_DOMAINE,
  NIVEAUX_PERMISSION,
  PRESETS_PERMISSIONS,
  type Domaine,
  type Permissions,
} from '@diane/shared';
import { ShieldAlertIcon, TriangleAlertIcon } from 'lucide-react';
import { useId } from 'react';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Switch } from '@/components/ui/switch';

import {
  CHAMPS_NIVEAU,
  fixerNiveau,
  niveauxDe,
  normaliserPoles,
  ouvreNotesConfidentielles,
  permissionsDuPreset,
  presetCorrespondant,
  validerMatrice,
} from '../logique/permissions';
import { ApercuDroits } from './ApercuDroits';

export interface MatricePermissions {
  permissions: Permissions;
  poles: Domaine[];
}

export interface EditeurPermissionsProps {
  valeur: MatricePermissions;
  onChange: (valeur: MatricePermissions) => void;
  desactive?: boolean;
}

/**
 * Éditeur de la matrice granulaire d'un administrateur (cahier des charges §2.2) : un niveau par domaine
 * fonctionnel (libellés complets du contrat), délégation du basculement du portail, pôles, préréglages,
 * mise en garde sur les notes confidentielles et aperçu en langage clair.
 */
export function EditeurPermissions({ valeur, onChange, desactive = false }: EditeurPermissionsProps) {
  const base = useId();
  const { permissions, poles } = valeur;
  const preset = presetCorrespondant(permissions);
  const validation = validerMatrice(permissions, poles);

  const changer = (p: Permissions, ps: Domaine[] = poles) => onChange({ permissions: p, poles: ps });

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
      <div className="flex min-w-0 flex-col gap-5">
        <fieldset className="flex flex-col gap-2" disabled={desactive}>
          <legend className="mb-2 flex flex-wrap items-center gap-2 text-sm font-medium">
            Préréglages
            <Badge variant="outline">
              Profil actuel :{' '}
              {preset ? PRESETS_PERMISSIONS.find((p) => p.id === preset)?.libelle : 'personnalisé'}
            </Badge>
          </legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {PRESETS_PERMISSIONS.map((p) => (
              <Button
                key={p.id}
                type="button"
                variant={preset === p.id ? 'secondary' : 'outline'}
                aria-pressed={preset === p.id}
                className="h-auto min-h-11 flex-col items-start gap-1 py-2 text-left whitespace-normal"
                onClick={() => changer(permissionsDuPreset(p.id))}
              >
                <span className="font-medium">{p.libelle}</span>
                <span className="text-muted-foreground text-xs font-normal">{p.description}</span>
              </Button>
            ))}
          </div>
        </fieldset>

        {CHAMPS_NIVEAU.map((champ) => (
          <fieldset key={champ} className="rounded-lg border p-3" disabled={desactive}>
            <legend className="px-1 text-sm font-medium">{NIVEAUX_PERMISSION[champ].libelle}</legend>
            <RadioGroup
              value={String(permissions[champ])}
              onValueChange={(v) => changer(fixerNiveau(permissions, champ, Number(v)))}
              disabled={desactive}
              className="mt-1 gap-1"
            >
              {niveauxDe(champ).map((n) => {
                const id = `${base}-${champ}-${n.valeur}`;
                return (
                  <div key={n.valeur} className="flex min-h-11 items-center gap-3 md:min-h-9">
                    <RadioGroupItem id={id} value={String(n.valeur)} />
                    <Label htmlFor={id} className="leading-snug font-normal">
                      {n.libelle}
                    </Label>
                  </div>
                );
              })}
            </RadioGroup>
            {champ === 'notes' && ouvreNotesConfidentielles(permissions) && (
              <Alert variant="destructive" className="mt-3">
                <ShieldAlertIcon aria-hidden />
                <AlertTitle>Accès aux notes confidentielles</AlertTitle>
                <AlertDescription>
                  Ce niveau ouvre la lecture de TOUTES les notes psychosociales confidentielles, y compris
                  hors de leur cercle. Ne l’accordez que sur habilitation explicite (cahier des charges §5.2).
                </AlertDescription>
              </Alert>
            )}
          </fieldset>
        ))}

        <div className="flex items-start gap-3 rounded-lg border p-3">
          <Switch
            id={`${base}-bascule`}
            checked={permissions.basculePortail}
            onCheckedChange={(v) => changer({ ...permissions, basculePortail: v })}
            disabled={desactive}
            aria-describedby={`${base}-bascule-aide`}
          />
          <div className="flex flex-col gap-1">
            <Label htmlFor={`${base}-bascule`}>{NIVEAUX_PERMISSION.basculePortail.libelle}</Label>
            <p id={`${base}-bascule-aide`} className="text-muted-foreground text-sm">
              Autorise à activer ou désactiver les modules du portail bénéficiaire, sans en modifier les
              réglages (domaines, quotas).
            </p>
          </div>
        </div>

        <fieldset
          className="rounded-lg border p-3"
          disabled={desactive}
          aria-describedby={`${base}-poles-aide`}
        >
          <legend className="px-1 text-sm font-medium">Pôles (périmètre)</legend>
          <p id={`${base}-poles-aide`} className="text-muted-foreground mb-2 text-sm">
            Limitent les tâches ponctuelles et les indicateurs d’un profil restreint à ses pôles.
          </p>
          <div className="grid gap-1 sm:grid-cols-2">
            {DOMAINES.map((d) => {
              const id = `${base}-pole-${d}`;
              const coche = poles.includes(d);
              return (
                <div key={d} className="flex min-h-11 items-center gap-3 md:min-h-9">
                  <Checkbox
                    id={id}
                    checked={coche}
                    disabled={desactive}
                    onCheckedChange={(v) =>
                      changer(
                        permissions,
                        normaliserPoles(v === true ? [...poles, d] : poles.filter((x) => x !== d)),
                      )
                    }
                  />
                  <Label htmlFor={id} className="font-normal">
                    {LIBELLES_DOMAINE[d]}
                  </Label>
                </div>
              );
            })}
          </div>
        </fieldset>

        {(validation.erreurs.length > 0 || validation.avertissements.length > 0) && (
          <Alert variant={validation.valide ? 'default' : 'destructive'}>
            <TriangleAlertIcon aria-hidden />
            <AlertTitle>{validation.valide ? 'Points d’attention' : 'Matrice invalide'}</AlertTitle>
            <AlertDescription>
              <ul className="list-disc pl-4">
                {[...validation.erreurs, ...validation.avertissements].map((m) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
            </AlertDescription>
          </Alert>
        )}
      </div>

      <ApercuDroits permissions={permissions} poles={poles} className="h-fit xl:sticky xl:top-4" />
    </div>
  );
}
