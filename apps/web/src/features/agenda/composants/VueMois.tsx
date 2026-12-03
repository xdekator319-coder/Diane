'use client';

import { useEffect, useRef, type KeyboardEvent } from 'react';

import { cn } from '@/lib/utils';

import { enDate, type RendezVousAvecId } from '../donnees';
import { dansLeMois, dateApresTouche, grilleMois, grouperParJour } from '../logique/calendrier';
import { formaterDateCivile, formaterHeureFuseau } from '../logique/fuseau';
import { COULEUR_CATEGORIE, descriptionAccessible } from './presentation';

const MAX_PAR_JOUR = 3;
const JOURS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];

export interface VueMoisProps {
  /** Date sélectionnée (porte le focus clavier de la grille). */
  reference: string;
  rendezVous: readonly RendezVousAvecId[];
  fuseau: string;
  aujourdhui: string;
  /** Changement de la date sélectionnée (flèches, Début/Fin, Page préc./suiv.). */
  onNaviguer: (date: string) => void;
  /** Ouvre la vue jour d'une date (Entrée sur un jour, « + N autres »). */
  onChoisirJour: (date: string) => void;
  onOuvrir: (r: RendezVousAvecId) => void;
  idTitre: string;
}

/**
 * Vue mois : grille ARIA (`role="grid"`), navigation au clavier par jour (flèches, Début, Fin,
 * Page précédente/suivante pour changer de mois, Entrée pour ouvrir le jour).
 */
export function VueMois({
  reference,
  rendezVous,
  fuseau,
  aujourdhui,
  onNaviguer,
  onChoisirJour,
  onOuvrir,
  idTitre,
}: VueMoisProps) {
  const grille = grilleMois(reference);
  const parJour = grouperParJour(
    rendezVous.map((r) => ({ r, debut: enDate(r.debut) })),
    fuseau,
  );
  const table = useRef<HTMLTableElement>(null);
  const navigationClavier = useRef(false);

  useEffect(() => {
    if (!navigationClavier.current) return;
    navigationClavier.current = false;
    table.current?.querySelector<HTMLButtonElement>(`[data-date="${reference}"]`)?.focus();
  }, [reference]);

  const surTouche = (e: KeyboardEvent<HTMLButtonElement>, date: string) => {
    const cible = dateApresTouche(date, e.key);
    if (!cible) return;
    e.preventDefault();
    navigationClavier.current = true;
    onNaviguer(cible);
  };

  return (
    <div className="overflow-x-auto">
      <table
        ref={table}
        role="grid"
        aria-labelledby={idTitre}
        className="w-full min-w-[42rem] table-fixed border-collapse"
      >
        <thead>
          <tr>
            {JOURS.map((j) => (
              <th
                key={j}
                scope="col"
                abbr={j}
                className="text-muted-foreground border-b p-2 text-left text-xs font-medium"
              >
                {j.slice(0, 3)}.
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {grille.map((semaine) => (
            <tr key={semaine[0]}>
              {semaine.map((date) => {
                const liste = parJour.get(date) ?? [];
                const horsMois = !dansLeMois(date, reference);
                const estAujourdhui = date === aujourdhui;
                const selectionne = date === reference;
                return (
                  <td
                    key={date}
                    role="gridcell"
                    aria-selected={selectionne}
                    className={cn(
                      'h-28 border p-1 align-top',
                      horsMois && 'bg-muted/40',
                      selectionne && 'bg-primary/5',
                    )}
                  >
                    <div className="flex h-full flex-col gap-1">
                      <button
                        type="button"
                        data-date={date}
                        tabIndex={selectionne ? 0 : -1}
                        aria-current={estAujourdhui ? 'date' : undefined}
                        aria-label={`${formaterDateCivile(date, 'complet')}, ${liste.length === 0 ? 'aucun rendez-vous' : `${liste.length} rendez-vous`}`}
                        onClick={() => onChoisirJour(date)}
                        onKeyDown={(e) => surTouche(e, date)}
                        onFocus={() => date !== reference && onNaviguer(date)}
                        className={cn(
                          'hover:bg-muted focus-visible:ring-ring flex size-8 items-center justify-center self-start rounded-full text-sm tabular-nums outline-none focus-visible:ring-3',
                          horsMois && 'text-muted-foreground',
                          estAujourdhui &&
                            'bg-primary text-primary-foreground hover:bg-primary/80 font-semibold',
                        )}
                      >
                        {Number(date.slice(8))}
                      </button>
                      <ul className="flex min-w-0 flex-col gap-0.5">
                        {liste.slice(0, MAX_PAR_JOUR).map(({ r }) => (
                          <li key={r.id}>
                            <button
                              type="button"
                              tabIndex={selectionne ? 0 : -1}
                              onClick={() => onOuvrir(r)}
                              aria-label={descriptionAccessible(r, fuseau)}
                              className={cn(
                                'bg-card hover:bg-muted focus-visible:ring-ring min-h-6 w-full truncate rounded border border-l-4 px-1 text-left text-xs outline-none focus-visible:ring-3',
                                COULEUR_CATEGORIE[r.categorie],
                                r.statut === 'annule' && 'line-through opacity-80',
                              )}
                            >
                              <span className="tabular-nums">
                                {formaterHeureFuseau(enDate(r.debut), fuseau)}
                              </span>{' '}
                              {r.titre}
                            </button>
                          </li>
                        ))}
                        {liste.length > MAX_PAR_JOUR && (
                          <li>
                            <button
                              type="button"
                              tabIndex={selectionne ? 0 : -1}
                              onClick={() => onChoisirJour(date)}
                              aria-label={`Afficher les ${liste.length} rendez-vous du ${formaterDateCivile(date, 'long')}`}
                              className="text-primary min-h-6 w-full rounded px-1 text-left text-xs font-medium hover:underline"
                            >
                              + {liste.length - MAX_PAR_JOUR} autre
                              {liste.length - MAX_PAR_JOUR > 1 ? 's' : ''}
                            </button>
                          </li>
                        )}
                      </ul>
                    </div>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-muted-foreground mt-2 text-xs">
        Clavier : flèches pour changer de jour, Page précédente / suivante pour changer de mois, Entrée pour
        afficher la journée.
      </p>
    </div>
  );
}
