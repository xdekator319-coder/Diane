'use client';

import { LIBELLES_DOMAINE, nomComplet } from '@diane/shared';
import type { ColumnDef } from '@tanstack/react-table';
import { CloudOffIcon, FolderSearchIcon } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';

import {
  BadgeStatutDossier,
  BadgeUrgence,
  DateRelative,
  EtatVide,
  lienFicheDossier,
  nomMembre,
  TableauDonnees,
  useMembresEquipe,
} from '@/components/commun';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { formaterDate } from '@/lib/dates';
import { useEtatReseau } from '@/lib/hors-ligne';

import { BarreFiltresDossiers } from './BarreFiltresDossiers';
import { IndicateurConsentement } from './IndicateurConsentement';
import {
  FILTRES_DEFAUT,
  TAILLE_PAGE_DOSSIERS,
  type DossierListe,
  type FiltresListe,
  type TriListe,
} from './planRequete';
import { useListeDossiers } from './useListeDossiers';

function useAntiRebond<T>(valeur: T, delaiMs: number): T {
  const [v, setV] = useState(valeur);
  useEffect(() => {
    const t = setTimeout(() => setV(valeur), delaiMs);
    return () => clearTimeout(t);
  }, [valeur, delaiMs]);
  return v;
}

/** Liste des dossiers : filtres, tri, tableau (bureau) ou cartes (mobile), chargement progressif. */
export function ListeDossiers({ filtresInitiaux }: { filtresInitiaux: FiltresListe }) {
  const router = useRouter();
  const { enLigne } = useEtatReseau();
  const [filtres, setFiltres] = useState<FiltresListe>(filtresInitiaux);
  const [tri, setTri] = useState<TriListe>('modification');
  const recherche = useAntiRebond(filtres.recherche, 300);
  const filtresEffectifs = useMemo(() => ({ ...filtres, recherche }), [filtres, recherche]);

  // « Charger plus » : nombre de pages demandées, remis à 1 quand les filtres changent.
  const cle = JSON.stringify(filtresEffectifs);
  const [pagination, setPagination] = useState({ cle, pages: 1 });
  const pages = pagination.cle === cle ? pagination.pages : 1;
  const limite = pages * TAILLE_PAGE_DOSSIERS;

  const liste = useListeDossiers(filtresEffectifs, tri, limite);
  const { parUid } = useMembresEquipe();

  const colonnes = useMemo<ColumnDef<DossierListe, unknown>[]>(
    () => [
      {
        id: 'numero',
        header: 'Numéro',
        enableSorting: false,
        accessorFn: (d) => d.numero,
        cell: ({ row }) => (
          <Link
            href={lienFicheDossier(row.original.id)}
            className="font-mono text-sm font-medium underline-offset-4 hover:underline"
            onClick={(e) => e.stopPropagation()}
          >
            {row.original.numero}
          </Link>
        ),
      },
      {
        id: 'personne',
        header: 'Personne',
        enableSorting: false,
        accessorFn: (d) => nomComplet(d.identite),
        cell: ({ row }) => (
          <div className="flex flex-col">
            <span className="font-medium">{nomComplet(row.original.identite)}</span>
            {row.original.identite.dateNaissance && (
              <span className="text-muted-foreground text-xs">
                Né·e le {formaterDate(row.original.identite.dateNaissance)}
              </span>
            )}
          </div>
        ),
      },
      {
        id: 'statut',
        header: 'Statut',
        enableSorting: false,
        accessorFn: (d) => d.statut,
        cell: ({ row }) => <BadgeStatutDossier statut={row.original.statut} />,
      },
      {
        id: 'urgence',
        header: 'Urgence',
        enableSorting: false,
        accessorFn: (d) => d.urgenceGlobale,
        cell: ({ row }) => <BadgeUrgence urgence={row.original.urgenceGlobale} />,
      },
      {
        id: 'domaines',
        header: 'Domaines',
        enableSorting: false,
        accessorFn: (d) => d.domaines.map((x) => LIBELLES_DOMAINE[x]).join(', '),
        cell: ({ row }) =>
          row.original.domaines.length > 0 ? (
            <span className="block min-w-40 text-sm whitespace-normal">
              {row.original.domaines.map((x) => LIBELLES_DOMAINE[x]).join(', ')}
            </span>
          ) : (
            <span className="text-muted-foreground text-sm">—</span>
          ),
      },
      {
        id: 'referent',
        header: 'Référent·e',
        enableSorting: false,
        accessorFn: (d) => d.referentId,
        cell: ({ row }) => {
          const m = row.original.referentId ? parUid.get(row.original.referentId) : undefined;
          return m ? (
            <span className="text-sm">{nomMembre(m)}</span>
          ) : (
            <span className="text-muted-foreground text-sm">
              {row.original.referentId ? 'Membre inactif' : 'Non attribué'}
            </span>
          );
        },
      },
      {
        id: 'consentement',
        header: 'Consentement',
        enableSorting: false,
        accessorFn: (d) => d.consentement?.statut,
        cell: ({ row }) => <IndicateurConsentement consentement={row.original.consentement} />,
      },
      {
        id: 'modifieLe',
        header: 'Modifié',
        enableSorting: false,
        accessorFn: (d) => d.modifieLe,
        cell: ({ row }) => <DateRelative valeur={row.original.modifieLe} className="text-sm" />,
      },
    ],
    [parUid],
  );

  const rendreCarte = (d: DossierListe) => {
    const referent = d.referentId ? parUid.get(d.referentId) : undefined;
    return (
      <div className="flex flex-col gap-2">
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 flex-col">
            <Link
              href={lienFicheDossier(d.id)}
              className="truncate font-medium underline-offset-4 hover:underline"
              onClick={(e) => e.stopPropagation()}
            >
              {nomComplet(d.identite)}
            </Link>
            <span className="text-muted-foreground font-mono text-xs">{d.numero}</span>
          </div>
          <BadgeUrgence urgence={d.urgenceGlobale} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <BadgeStatutDossier statut={d.statut} />
          <IndicateurConsentement consentement={d.consentement} />
        </div>
        <dl className="text-muted-foreground grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs">
          {d.identite.dateNaissance && (
            <>
              <dt>Naissance</dt>
              <dd>{formaterDate(d.identite.dateNaissance)}</dd>
            </>
          )}
          <dt>Référent·e</dt>
          <dd>{referent ? nomMembre(referent) : 'Non attribué'}</dd>
          {d.domaines.length > 0 && (
            <>
              <dt>Domaines</dt>
              <dd>{d.domaines.map((x) => LIBELLES_DOMAINE[x]).join(', ')}</dd>
            </>
          )}
          <dt>Modifié</dt>
          <dd>
            <DateRelative valeur={d.modifieLe} />
          </dd>
        </dl>
      </div>
    );
  };

  const filtresActifs = JSON.stringify(filtres) !== JSON.stringify(FILTRES_DEFAUT);

  return (
    <div className="flex flex-col gap-4">
      <BarreFiltresDossiers
        filtres={filtres}
        onChange={setFiltres}
        tri={tri}
        onTriChange={setTri}
        restreintEquipe={liste.restreintEquipe}
        onReinitialiser={() => setFiltres(FILTRES_DEFAUT)}
      />

      {!enLigne && (
        <Alert>
          <CloudOffIcon aria-hidden />
          <AlertDescription>
            Vous êtes hors-ligne : seuls les dossiers déjà consultés sur cet appareil peuvent s’afficher.
          </AlertDescription>
        </Alert>
      )}
      {liste.ecrituresEnAttente && (
        <p className="text-muted-foreground text-sm" role="status">
          Des modifications sont en attente de synchronisation.
        </p>
      )}

      {liste.erreur ? (
        <Alert variant="destructive" role="alert">
          <AlertDescription>
            {liste.erreur.code === 'index_manquant'
              ? 'Cette combinaison de filtres n’est pas encore prise en charge. Retirez un filtre et réessayez.'
              : liste.erreur.message}
          </AlertDescription>
        </Alert>
      ) : (
        <>
          <p className="text-muted-foreground text-sm" role="status" aria-live="polite">
            {liste.chargement
              ? 'Chargement des dossiers…'
              : `${liste.dossiers.length} dossier${liste.dossiers.length > 1 ? 's' : ''} affiché${
                  liste.dossiers.length > 1 ? 's' : ''
                }${liste.filtresLocaux ? ` (sur ${liste.recus} chargés)` : ''}${liste.plusDisponible ? ' — d’autres dossiers peuvent être chargés' : ''}.`}
          </p>
          <TableauDonnees
            libelle="Dossiers"
            colonnes={colonnes}
            donnees={liste.dossiers}
            chargement={liste.chargement && liste.recus === 0}
            taillePage={0}
            surActivationLigne={(d) => router.push(lienFicheDossier(d.id))}
            lienDansLigne
            rendreCarte={rendreCarte}
            vide={
              <EtatVide
                icone={FolderSearchIcon}
                titre={filtresActifs ? 'Aucun dossier ne correspond' : 'Aucun dossier'}
                description={
                  filtresActifs
                    ? liste.plusDisponible
                      ? 'Aucun des dossiers chargés ne correspond. Chargez-en davantage ou modifiez les filtres.'
                      : 'Modifiez la recherche ou les filtres.'
                    : 'Les dossiers apparaîtront ici une fois créés.'
                }
              />
            }
          />
          {liste.plusDisponible && !liste.chargement && (
            <div className="flex justify-center">
              <Button
                type="button"
                variant="outline"
                className="min-h-11 md:min-h-9"
                onClick={() => setPagination({ cle, pages: pages + 1 })}
              >
                Charger plus de dossiers
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
