'use client';

import {
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type Row,
  type SortingState,
} from '@tanstack/react-table';
import { normaliser } from '@diane/shared';
import {
  ArrowDownIcon,
  ArrowUpDownIcon,
  ArrowUpIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  SearchIcon,
} from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';

import { Chargement } from '@/components/commun/Chargement';
import { EtatVide } from '@/components/commun/EtatVide';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useIsMobile } from '@/hooks/use-mobile';
import { cn } from '@/lib/utils';

export interface TableauDonneesProps<T> {
  /** Colonnes tanstack. Donnez un `header` texte (utilisé aussi dans les cartes mobiles) et un `id`/`accessorKey`. */
  colonnes: ColumnDef<T, unknown>[];
  donnees: T[];
  /** Légende accessible du tableau (lue par les lecteurs d'écran ; visuellement masquée). */
  libelle: string;
  chargement?: boolean;
  /** Affiche un champ de filtre texte (recherche insensible aux accents/majuscules sur toutes les colonnes). */
  filtre?: boolean | { placeholder?: string };
  /** Lignes par page (défaut 20 ; 0 = pas de pagination). */
  taillePage?: number;
  /** Tri initial. */
  triInitial?: SortingState;
  /** Contenu si aucune donnée (défaut : `EtatVide` générique). */
  vide?: ReactNode;
  /** Identifiant stable d'une ligne (défaut : `id` de l'objet, sinon l'index). */
  idLigne?: (ligne: T, index: number) => string;
  /**
   * Action au clic sur une ligne. Au clavier, un vrai bouton (visuellement masqué, focus visible sur la ligne)
   * est placé dans la première cellule — sauf si `lienDansLigne` : le lien de la ligne suffit (un seul arrêt de tabulation).
   */
  surActivationLigne?: (ligne: T) => void;
  /** La ligne contient déjà un lien vers la même destination : pas de bouton d'activation supplémentaire. */
  lienDansLigne?: boolean;
  /** Nom accessible du bouton d'activation (défaut : « Ouvrir : » + valeur de la première colonne). */
  libelleActivation?: (ligne: T) => string;
  /** Rendu personnalisé d'une carte sur mobile (défaut : paires libellé/valeur des colonnes). */
  rendreCarte?: (ligne: T) => ReactNode;
  /** Barre d'outils supplémentaire (filtres métier), à côté du filtre texte. */
  barreOutils?: ReactNode;
  className?: string;
}

function texteRecherche(valeur: unknown): string {
  if (valeur == null) return '';
  if (Array.isArray(valeur)) return valeur.map(texteRecherche).join(' ');
  if (typeof valeur === 'object') return '';
  return String(valeur);
}

/**
 * Tableau de données (tanstack table) : tri au clic sur l'en-tête, filtre texte, pagination,
 * états chargement / vide, et bascule en CARTES sur mobile (< 768 px).
 * ```tsx
 * const colonnes: ColumnDef<AvecId<Partenaire>, unknown>[] = [
 *   { accessorKey: 'nom', header: 'Nom' },
 *   { id: 'domaines', header: 'Domaines', accessorFn: (p) => p.domaines.map((d) => LIBELLES_DOMAINE[d]).join(', ') },
 * ];
 * <TableauDonnees libelle="Partenaires" colonnes={colonnes} donnees={donnees} chargement={chargement} filtre
 *   surActivationLigne={(p) => setPartenaireOuvert(p)} />
 * ```
 */
export function TableauDonnees<T>({
  colonnes,
  donnees,
  libelle,
  chargement = false,
  filtre = false,
  taillePage = 20,
  triInitial = [],
  vide,
  idLigne,
  surActivationLigne,
  lienDansLigne = false,
  libelleActivation,
  rendreCarte,
  barreOutils,
  className,
}: TableauDonneesProps<T>) {
  const [tri, setTri] = useState<SortingState>(triInitial);
  const [filtreGlobal, setFiltreGlobal] = useState('');
  const mobile = useIsMobile();
  const idFiltre = useId();

  // TanStack Table n'est pas compatible avec le compilateur React : ce composant n'est pas mémoïsé (attendu).
  // eslint-disable-next-line react-hooks/incompatible-library
  const table = useReactTable({
    data: donnees,
    columns: colonnes,
    state: { sorting: tri, globalFilter: filtreGlobal },
    onSortingChange: setTri,
    onGlobalFilterChange: setFiltreGlobal,
    globalFilterFn: (ligne, idColonne, valeur: string) =>
      normaliser(texteRecherche(ligne.getValue(idColonne))).includes(normaliser(valeur)),
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    ...(taillePage > 0
      ? {
          getPaginationRowModel: getPaginationRowModel(),
          initialState: { pagination: { pageSize: taillePage } },
        }
      : {}),
    getRowId: idLigne
      ? (ligne, i) => idLigne(ligne, i)
      : (ligne, i) => {
          const id = (ligne as { id?: unknown }).id;
          return typeof id === 'string' ? id : String(i);
        },
  });

  const lignes = table.getRowModel().rows;
  const total = table.getFilteredRowModel().rows.length;
  const optionsFiltre = typeof filtre === 'object' ? filtre : {};

  const activer = (ligne: Row<T>) => surActivationLigne?.(ligne.original);
  // Ligne activable à la souris seulement : pas de `tabIndex` ni de rôle sur `tr` (WCAG 4.1.2, 2.4.3).
  // Le clavier passe par le lien de la ligne (`lienDansLigne`) ou par le bouton d'activation ci-dessous.
  const proprietesLigneActivable = (ligne: Row<T>) =>
    surActivationLigne
      ? {
          className: cn(
            'cursor-pointer',
            !lienDansLigne &&
              'has-[[data-activation-ligne]:focus-visible]:outline-ring has-[[data-activation-ligne]:focus-visible]:outline-2 has-[[data-activation-ligne]:focus-visible]:-outline-offset-2',
          ),
          onClick: () => activer(ligne),
        }
      : {};
  const libelleBouton = (ligne: Row<T>) => {
    if (libelleActivation) return libelleActivation(ligne.original);
    const premiere = ligne.getVisibleCells()[0];
    const valeur = premiere ? texteRecherche(premiere.getValue()) : '';
    return valeur ? `Ouvrir : ${valeur}` : 'Ouvrir';
  };
  const boutonActivation = (ligne: Row<T>) =>
    surActivationLigne && !lienDansLigne ? (
      <button
        type="button"
        data-activation-ligne=""
        className="focus-visible:ring-ring sr-only rounded text-xs font-medium focus-visible:not-sr-only focus-visible:mb-1 focus-visible:inline-flex focus-visible:px-1 focus-visible:ring-3"
        onClick={(e) => {
          e.stopPropagation();
          activer(ligne);
        }}
      >
        {libelleBouton(ligne)}
      </button>
    ) : null;

  return (
    <div className={cn('flex min-w-0 flex-col gap-3', className)}>
      {(filtre || barreOutils) && (
        <div className="flex flex-col gap-2 md:flex-row md:items-center">
          {filtre && (
            <div className="relative md:w-72">
              <label htmlFor={idFiltre} className="sr-only">
                Filtrer : {libelle}
              </label>
              <SearchIcon
                aria-hidden
                className="text-muted-foreground absolute top-1/2 left-2.5 size-4 -translate-y-1/2"
              />
              <Input
                id={idFiltre}
                type="search"
                value={filtreGlobal}
                onChange={(e) => setFiltreGlobal(e.target.value)}
                placeholder={optionsFiltre.placeholder ?? 'Filtrer…'}
                className="min-h-11 pl-8 md:min-h-9"
              />
            </div>
          )}
          {barreOutils}
        </div>
      )}

      {chargement ? (
        <Chargement variante="lignes" libelle={`Chargement : ${libelle}`} />
      ) : total === 0 ? (
        (vide ?? (
          <EtatVide
            titre={filtreGlobal ? 'Aucun résultat' : 'Aucun élément'}
            description={filtreGlobal ? 'Aucun élément ne correspond à votre recherche.' : undefined}
          />
        ))
      ) : mobile ? (
        <ul aria-label={libelle} className="flex flex-col gap-2">
          {lignes.map((ligne) => (
            <li
              key={ligne.id}
              {...proprietesLigneActivable(ligne)}
              className={cn(
                'bg-card rounded-lg border p-3',
                surActivationLigne &&
                  'hover:bg-muted/50 has-[[data-activation-ligne]:focus-visible]:outline-ring cursor-pointer has-[[data-activation-ligne]:focus-visible]:outline-2',
              )}
            >
              {boutonActivation(ligne)}
              {rendreCarte ? (
                rendreCarte(ligne.original)
              ) : (
                <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
                  {ligne.getVisibleCells().map((cellule) => {
                    const entete = cellule.column.columnDef.header;
                    return (
                      <div key={cellule.id} className="contents">
                        <dt className="text-muted-foreground">
                          {typeof entete === 'string' ? entete : cellule.column.id}
                        </dt>
                        <dd className="min-w-0 break-words">
                          {flexRender(cellule.column.columnDef.cell, cellule.getContext())}
                        </dd>
                      </div>
                    );
                  })}
                </dl>
              )}
            </li>
          ))}
        </ul>
      ) : (
        // `contain: inline-size` : la largeur du tableau n'élargit pas la page ; il défile dans son propre cadre.
        <div className="min-w-0 rounded-lg border [contain:inline-size]">
          <Table>
            <TableCaption className="sr-only">{libelle}</TableCaption>
            <TableHeader>
              {table.getHeaderGroups().map((groupe) => (
                <TableRow key={groupe.id}>
                  {groupe.headers.map((entete) => {
                    const triable = entete.column.getCanSort();
                    const sens = entete.column.getIsSorted();
                    const contenu = entete.isPlaceholder
                      ? null
                      : flexRender(entete.column.columnDef.header, entete.getContext());
                    return (
                      <TableHead
                        key={entete.id}
                        aria-sort={sens === 'asc' ? 'ascending' : sens === 'desc' ? 'descending' : undefined}
                      >
                        {triable ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            className="-ml-2 h-8"
                            onClick={entete.column.getToggleSortingHandler()}
                          >
                            {contenu}
                            {sens === 'asc' ? (
                              <ArrowUpIcon aria-hidden />
                            ) : sens === 'desc' ? (
                              <ArrowDownIcon aria-hidden />
                            ) : (
                              <ArrowUpDownIcon aria-hidden className="opacity-50" />
                            )}
                            <span className="sr-only">
                              {sens === 'asc'
                                ? ' (tri croissant)'
                                : sens === 'desc'
                                  ? ' (tri décroissant)'
                                  : ' (trier)'}
                            </span>
                          </Button>
                        ) : (
                          contenu
                        )}
                      </TableHead>
                    );
                  })}
                </TableRow>
              ))}
            </TableHeader>
            <TableBody>
              {lignes.map((ligne) => (
                <TableRow key={ligne.id} {...proprietesLigneActivable(ligne)}>
                  {ligne.getVisibleCells().map((cellule, i) => (
                    <TableCell key={cellule.id}>
                      {i === 0 && boutonActivation(ligne)}
                      {flexRender(cellule.column.columnDef.cell, cellule.getContext())}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {taillePage > 0 && !chargement && table.getPageCount() > 1 && (
        <nav
          aria-label={`Pagination : ${libelle}`}
          className="flex items-center justify-between gap-2 text-sm"
        >
          <p className="text-muted-foreground" aria-live="polite">
            Page {table.getState().pagination.pageIndex + 1} sur {table.getPageCount()} · {total} élément
            {total > 1 ? 's' : ''}
          </p>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              className="min-h-11 md:min-h-8"
              onClick={() => table.previousPage()}
              disabled={!table.getCanPreviousPage()}
            >
              <ChevronLeftIcon aria-hidden />
              Précédente
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="min-h-11 md:min-h-8"
              onClick={() => table.nextPage()}
              disabled={!table.getCanNextPage()}
            >
              Suivante
              <ChevronRightIcon aria-hidden />
            </Button>
          </div>
        </nav>
      )}
    </div>
  );
}
