'use client';

import type { Horodatage, NomConfig } from '@diane/shared';
import { useMemo, type ReactNode } from 'react';

import { AccesRefuse, Chargement, DateRelative, nomMembre, useMembresEquipe } from '@/components/commun';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { refs, useDocument, type EtatDocument, type TypesConfig } from '@/lib/firestore';

/** Abonnement temps réel à un document `config/{nom}`. */
export function useConfigAdmin<N extends NomConfig>(nom: N) {
  const ref = useMemo(() => refs.config(nom), [nom]);
  return useDocument(ref);
}

/** Clé qui change à chaque nouvelle version enregistrée (remonte le formulaire avec les valeurs à jour). */
export function cleVersion(doc: { modifieLe?: Horodatage } | null): string {
  return doc?.modifieLe ? `${doc.modifieLe.seconds}.${doc.modifieLe.nanoseconds}` : 'defaut';
}

/** États chargement / accès refusé / erreur d'un document de configuration, sinon `children`. */
export function EtatConfig({
  etat,
  children,
}: {
  etat: Pick<EtatDocument<unknown>, 'chargement' | 'accesRefuse' | 'erreur'>;
  children: ReactNode;
}) {
  if (etat.chargement) return <Chargement variante="lignes" libelle="Chargement de la configuration…" />;
  if (etat.accesRefuse) return <AccesRefuse />;
  if (etat.erreur) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Configuration indisponible</AlertTitle>
        <AlertDescription>{etat.erreur.message}</AlertDescription>
      </Alert>
    );
  }
  return <>{children}</>;
}

/** « Dernière modification : il y a 2 h par Prénom Nom » (ou valeurs par défaut). */
export function DerniereModification({ config }: { config: Partial<TypesConfig[NomConfig]> | null }) {
  const { parUid } = useMembresEquipe();
  if (!config?.modifieLe) {
    // Document absent → valeurs par défaut du contrat ; document présent sans horodatage → posé à l'amorçage.
    return (
      <p className="text-muted-foreground text-sm">
        {config
          ? 'Configuration initiale (jamais modifiée depuis l’interface).'
          : 'Valeurs par défaut (jamais modifiées).'}
      </p>
    );
  }
  const auteur = config.modifiePar ? parUid.get(config.modifiePar) : undefined;
  return (
    <p className="text-muted-foreground text-sm">
      Dernière modification : <DateRelative valeur={config.modifieLe} />
      {auteur ? ` par ${nomMembre(auteur)}` : ''}.
    </p>
  );
}
