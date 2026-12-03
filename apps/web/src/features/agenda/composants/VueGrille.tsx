'use client';

import type { MouseEvent } from 'react';

import { cn } from '@/lib/utils';

import { enDate, type RendezVousAvecId } from '../donnees';
import { disposerSegments, plageAffichee, segmenterParJour } from '../logique/calendrier';
import {
  analyserHeure,
  dateCivileDansFuseau,
  formaterDateCivile,
  formaterHeureFuseau,
  heureDansFuseau,
  heureDepuisMinutes,
} from '../logique/fuseau';
import { COULEUR_CATEGORIE, descriptionAccessible } from './presentation';

/** Hauteur d'une heure (px). */
const HAUTEUR_HEURE = 48;
const PX_PAR_MIN = HAUTEUR_HEURE / 60;

export interface VueGrilleProps {
  /** Jours affichés (1 pour la vue jour, 7 pour la vue semaine). */
  jours: readonly string[];
  rendezVous: readonly RendezVousAvecId[];
  fuseau: string;
  maintenant: Date;
  onOuvrir: (r: RendezVousAvecId) => void;
  /** Clic dans une plage libre (souris) : création pré-remplie. Clavier : bouton « Nouveau rendez-vous ». */
  onCreer?: (date: string, heure: string) => void;
  /** Clic sur l'en-tête d'un jour (vue semaine → vue jour). */
  onChoisirJour?: (date: string) => void;
}

/** Vues jour et semaine : grille horaire, rendez-vous simultanés côte à côte. */
export function VueGrille({
  jours,
  rendezVous,
  fuseau,
  maintenant,
  onOuvrir,
  onCreer,
  onChoisirJour,
}: VueGrilleProps) {
  const parId = new Map(rendezVous.map((r) => [r.id, r]));
  const segments = segmenterParJour(
    rendezVous.map((r) => ({ id: r.id, debut: enDate(r.debut), fin: enDate(r.fin) })),
    jours,
    fuseau,
  );
  const { debutH, finH } = plageAffichee([...segments.values()].flat());
  const heures = Array.from({ length: finH - debutH }, (_, i) => debutH + i);
  const hauteur = (finH - debutH) * HAUTEUR_HEURE;
  const aujourdhui = dateCivileDansFuseau(maintenant, fuseau);
  const minuteMaintenant = analyserHeure(heureDansFuseau(maintenant, fuseau));

  const surClicColonne = (e: MouseEvent<HTMLDivElement>, date: string) => {
    if (!onCreer || e.target !== e.currentTarget) return;
    const y = e.nativeEvent.offsetY;
    const minutes = Math.floor((debutH * 60 + y / PX_PAR_MIN) / 30) * 30;
    onCreer(date, heureDepuisMinutes(Math.min(minutes, 23 * 60)));
  };

  return (
    <div className="overflow-x-auto">
      <div
        className={cn('grid', jours.length > 1 ? 'min-w-[48rem]' : 'min-w-0')}
        style={{ gridTemplateColumns: `3.5rem repeat(${jours.length}, minmax(0, 1fr))` }}
      >
        {/* En-têtes des jours */}
        <div aria-hidden className="border-b" />
        {jours.map((j) => {
          const libelle = formaterDateCivile(j, jours.length > 1 ? 'court' : 'complet');
          return (
            <div key={j} className="border-b border-l p-1 text-center">
              {onChoisirJour && jours.length > 1 ? (
                <button
                  type="button"
                  onClick={() => onChoisirJour(j)}
                  aria-current={j === aujourdhui ? 'date' : undefined}
                  aria-label={`Afficher la journée du ${formaterDateCivile(j, 'complet')}`}
                  className={cn(
                    'hover:bg-muted focus-visible:ring-ring/50 min-h-11 w-full rounded px-1 text-sm outline-none first-letter:uppercase focus-visible:ring-3 md:min-h-8',
                    j === aujourdhui && 'text-primary font-semibold',
                  )}
                >
                  {libelle}
                </button>
              ) : (
                <span
                  className={cn(
                    'text-sm first-letter:uppercase',
                    j === aujourdhui && 'text-primary font-semibold',
                  )}
                >
                  {libelle}
                </span>
              )}
            </div>
          );
        })}

        {/* Graduation horaire (décorative : les heures figurent dans le nom de chaque rendez-vous) */}
        <div aria-hidden className="relative" style={{ height: hauteur }}>
          {heures.map((h) => (
            <span
              key={h}
              className="text-muted-foreground absolute right-1 -translate-y-1/2 text-xs tabular-nums"
              style={{ top: (h - debutH) * HAUTEUR_HEURE }}
            >
              {h > debutH ? `${h} h` : ''}
            </span>
          ))}
        </div>

        {jours.map((j) => {
          const segs = segments.get(j) ?? [];
          const disposition = new Map(disposerSegments(segs).map((d) => [d.id, d]));
          return (
            <section key={j} aria-label={formaterDateCivile(j, 'complet')} className="relative border-l">
              <div
                className={cn('relative', onCreer && 'cursor-cell', j === aujourdhui && 'bg-primary/[0.03]')}
                style={{ height: hauteur }}
                onClick={(e) => surClicColonne(e, j)}
              >
                {heures.map((h) => (
                  <div
                    key={h}
                    aria-hidden
                    className="border-border/70 pointer-events-none absolute inset-x-0 border-t"
                    style={{ top: (h - debutH) * HAUTEUR_HEURE }}
                  />
                ))}
                {j === aujourdhui &&
                  minuteMaintenant !== null &&
                  minuteMaintenant >= debutH * 60 &&
                  minuteMaintenant <= finH * 60 && (
                    <div
                      aria-hidden
                      className="bg-destructive pointer-events-none absolute inset-x-0 z-10 h-0.5"
                      style={{ top: (minuteMaintenant - debutH * 60) * PX_PAR_MIN }}
                    />
                  )}
                {segs.length === 0 ? (
                  <p className="sr-only">Aucun rendez-vous</p>
                ) : (
                  <ol>
                    {segs.map((s) => {
                      const r = parId.get(s.id);
                      const d = disposition.get(s.id);
                      if (!r || !d) return null;
                      const top = (s.debutMin - debutH * 60) * PX_PAR_MIN;
                      const height = Math.max(s.finMin - s.debutMin, 15) * PX_PAR_MIN;
                      return (
                        <li
                          key={`${s.id}-${s.date}`}
                          className="absolute px-0.5"
                          style={{
                            top,
                            height,
                            left: `${(d.colonne / d.colonnes) * 100}%`,
                            width: `${100 / d.colonnes}%`,
                          }}
                        >
                          <button
                            type="button"
                            onClick={() => onOuvrir(r)}
                            aria-label={descriptionAccessible(r, fuseau)}
                            className={cn(
                              'bg-card hover:bg-muted focus-visible:ring-ring/50 flex h-full w-full flex-col overflow-hidden rounded border border-l-4 px-1 text-left text-xs shadow-sm outline-none focus-visible:z-20 focus-visible:ring-3',
                              COULEUR_CATEGORIE[r.categorie],
                              r.statut === 'annule' && 'line-through opacity-70',
                            )}
                          >
                            <span className="font-medium tabular-nums">
                              {s.suiteVeille ? '… ' : ''}
                              {formaterHeureFuseau(enDate(r.debut), fuseau)}
                            </span>
                            <span className="truncate">{r.titre}</span>
                            {r.beneficiaireNom && (
                              <span className="text-muted-foreground truncate">{r.beneficiaireNom}</span>
                            )}
                          </button>
                        </li>
                      );
                    })}
                  </ol>
                )}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
