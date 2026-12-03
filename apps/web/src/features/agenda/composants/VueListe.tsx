'use client';

import { LIBELLES_CATEGORIE_RDV } from '@diane/shared';

import { cn } from '@/lib/utils';

import { enDate, type RendezVousAvecId } from '../donnees';
import { grouperParJour } from '../logique/calendrier';
import { formaterDateCivile, formaterPlageHoraire } from '../logique/fuseau';
import {
  BadgeStatutRendezVous,
  COULEUR_CATEGORIE,
  descriptionAccessible,
  libelleRendezVous,
  resumeLieu,
} from './presentation';

export interface VueListeProps {
  rendezVous: readonly RendezVousAvecId[];
  fuseau: string;
  aujourdhui: string;
  onOuvrir: (r: RendezVousAvecId) => void;
  /** Niveau des titres de jour (hiérarchie de la page hôte). */
  titreNiveau?: 'h2' | 'h3' | 'h4';
}

/** Vue liste (équivalent accessible du calendrier) : rendez-vous groupés par jour. */
export function VueListe({ rendezVous, fuseau, aujourdhui, onOuvrir, titreNiveau = 'h2' }: VueListeProps) {
  const groupes = grouperParJour(
    rendezVous.map((r) => ({ r, debut: enDate(r.debut) })),
    fuseau,
  );
  const Titre = titreNiveau;
  return (
    <div className="flex flex-col gap-6">
      {[...groupes.entries()].map(([jour, liste]) => (
        <section key={jour} aria-labelledby={`liste-jour-${jour}`} className="flex flex-col gap-2">
          <Titre id={`liste-jour-${jour}`} className="text-base font-semibold first-letter:uppercase">
            {formaterDateCivile(jour, 'complet')}
            {jour === aujourdhui && (
              <span className="text-primary ml-2 text-sm font-medium">(aujourd’hui)</span>
            )}
          </Titre>
          <ul className="flex flex-col gap-2">
            {liste.map(({ r }) => (
              <li key={r.id}>
                <button
                  type="button"
                  onClick={() => onOuvrir(r)}
                  aria-label={descriptionAccessible(r, fuseau)}
                  className={cn(
                    'bg-card hover:bg-muted focus-visible:ring-ring flex min-h-11 w-full flex-col gap-1 rounded-lg border border-l-4 p-3 text-left outline-none focus-visible:ring-3 sm:flex-row sm:items-center sm:gap-4',
                    COULEUR_CATEGORIE[r.categorie],
                    r.statut === 'annule' && 'line-through opacity-80',
                  )}
                >
                  <span className="shrink-0 font-medium tabular-nums sm:w-40">
                    {formaterPlageHoraire(enDate(r.debut), enDate(r.fin), fuseau)}
                  </span>
                  <span className={cn('min-w-0 flex-1 truncate', r.statut === 'annule' && 'line-through')}>
                    {libelleRendezVous(r)}
                  </span>
                  <span className="text-muted-foreground text-sm sm:w-48 sm:truncate">
                    {resumeLieu(r.lieu)}
                  </span>
                  <span className="flex items-center gap-2">
                    <span className="text-muted-foreground text-xs">
                      {LIBELLES_CATEGORIE_RDV[r.categorie]}
                    </span>
                    <BadgeStatutRendezVous statut={r.statut} />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
