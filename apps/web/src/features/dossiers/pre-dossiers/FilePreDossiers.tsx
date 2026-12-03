'use client';

import { LIBELLES_DOMAINE, nomComplet } from '@diane/shared';
import { limit, orderBy, query, where } from 'firebase/firestore';
import { InboxIcon } from 'lucide-react';
import { useMemo, useState } from 'react';

import { Chargement, DateRelative, EtatVide } from '@/components/commun';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { refs, useCollection } from '@/lib/firestore';
import { cn } from '@/lib/utils';

import { DetailPreDossier } from './DetailPreDossier';

/** Nombre maximal de demandes chargées dans la file. */
const LIMITE_FILE = 100;

/**
 * File des pré-dossiers à valider (forme autorisée : `statut == 'pre_dossier'`, tri `modifieLe` décroissant,
 * index composite existant), avec le détail de la demande sélectionnée.
 */
export function FilePreDossiers() {
  const requete = useMemo(
    () =>
      query(
        refs.dossiers(),
        where('statut', '==', 'pre_dossier'),
        orderBy('modifieLe', 'desc'),
        limit(LIMITE_FILE),
      ),
    [],
  );
  const { donnees, chargement, erreur, accesRefuse } = useCollection(requete);
  const [selectionId, setSelectionId] = useState<string | null>(null);
  // Une demande traitée disparaît de la file : la sélection est alors abandonnée.
  const selection = donnees.find((d) => d.id === selectionId) ?? null;

  if (chargement) return <Chargement variante="lignes" libelle="Chargement des pré-dossiers…" />;
  if (erreur) {
    return (
      <Alert variant="destructive" role="alert">
        <AlertDescription>
          {accesRefuse ? 'Vous n’avez pas accès aux pré-dossiers.' : erreur.message}
        </AlertDescription>
      </Alert>
    );
  }
  if (donnees.length === 0) {
    return (
      <EtatVide
        icone={InboxIcon}
        titre="Aucun pré-dossier à valider"
        description="Les demandes déposées sur le portail apparaîtront ici."
      />
    );
  }

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[22rem_1fr]">
      <section
        aria-labelledby="titre-file"
        className={cn('flex flex-col gap-3', selection && 'hidden lg:flex')}
      >
        <h2 id="titre-file" className="text-lg font-semibold">
          {donnees.length} demande{donnees.length > 1 ? 's' : ''} en attente
          {donnees.length >= LIMITE_FILE ? ' (les plus récentes)' : ''}
        </h2>
        <ul className="flex flex-col gap-2">
          {donnees.map((d) => (
            <li key={d.id}>
              <Button
                type="button"
                variant="outline"
                aria-current={d.id === selectionId ? 'true' : undefined}
                onClick={() => setSelectionId(d.id)}
                className={cn(
                  'h-auto w-full flex-col items-start gap-1 p-3 text-left whitespace-normal',
                  d.id === selectionId && 'border-primary bg-muted',
                )}
              >
                <span className="font-medium">{nomComplet(d.identite)}</span>
                <span className="text-muted-foreground text-xs font-normal">
                  <span className="font-mono">{d.numero}</span> · reçu <DateRelative valeur={d.creeLe} />
                </span>
                {d.domaines.length > 0 && (
                  <span className="text-muted-foreground text-xs font-normal">
                    {d.domaines.map((x) => LIBELLES_DOMAINE[x]).join(', ')}
                  </span>
                )}
              </Button>
            </li>
          ))}
        </ul>
      </section>

      <div className={cn(!selection && 'hidden lg:block')}>
        {selection ? (
          <DetailPreDossier
            key={selection.id}
            dossier={selection}
            onRetour={() => setSelectionId(null)}
            onTermine={() => setSelectionId(null)}
          />
        ) : (
          <EtatVide
            titre="Aucune demande sélectionnée"
            description="Choisissez une demande dans la file pour l’examiner."
          />
        )}
      </div>
    </div>
  );
}
