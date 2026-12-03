'use client';

/**
 * Téléchargement local de fichiers iCalendar (aucun envoi réseau, aucune URL contenant de donnée).
 */
import { journaliser } from '@/lib/audit';

import { enDate, type RendezVousAvecId } from './donnees';
import { genererIcs, nomFichierIcs, type EvenementIcs } from './logique/ical';

function telechargerTexte(contenu: string, nomFichier: string, type: string): void {
  const url = URL.createObjectURL(new Blob([contenu], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = nomFichier;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function evenementIcs(r: RendezVousAvecId): EvenementIcs {
  return {
    id: r.id,
    debut: enDate(r.debut),
    fin: enDate(r.fin),
    lieu: r.lieu,
    statut: r.statut,
    modifieLe: r.modifieLe ? enDate(r.modifieLe) : null,
  };
}

/** Télécharge un `.ics` (contenu minimal, voir `logique/ical.ts`) et journalise l'export. */
export function exporterIcs(rendezVous: readonly RendezVousAvecId[], suffixe: string): void {
  telechargerTexte(
    genererIcs(rendezVous.map(evenementIcs)),
    nomFichierIcs(suffixe),
    'text/calendar;charset=utf-8',
  );
  journaliser({
    action: 'export',
    cible: { type: 'rendezVous', ...(rendezVous.length === 1 ? { id: rendezVous[0]!.id } : {}) },
    details: `Export iCalendar : ${rendezVous.length} rendez-vous`,
  });
}
