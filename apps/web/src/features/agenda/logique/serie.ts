/**
 * Génération de créneaux réservables en série (jours de semaine × plage horaire × durée, sur N semaines),
 * dans le fuseau de l'organisme. Fonction pure.
 */
import {
  ajouterJours,
  analyserDate,
  analyserHeure,
  heureDepuisMinutes,
  instantCivil,
  jourSemaine,
} from './fuseau';

/** Plafond d'une série (un lot Firestore compte au plus 500 opérations, audit compris). */
export const MAX_CRENEAUX_SERIE = 200;
export const MAX_SEMAINES_SERIE = 26;

export interface ParametresSerie {
  /** Première date civile de la série (`AAAA-MM-JJ`). */
  dateDebut: string;
  /** Nombre de semaines couvertes à partir de `dateDebut` (1 à 26). */
  semaines: number;
  /** Jours ISO retenus : 1 = lundi … 7 = dimanche. */
  jours: readonly number[];
  /** Début et fin de la plage quotidienne (`HH:MM`). */
  heureDebut: string;
  heureFin: string;
  /** Durée d'un créneau (minutes). */
  dureeMin: number;
  /** Battement entre deux créneaux (minutes, défaut 0). */
  pauseMin?: number;
}

export interface CreneauGenere {
  date: string;
  heureDebut: string;
  heureFin: string;
  debut: Date;
  fin: Date;
}

export type ResultatSerie = { ok: true; creneaux: CreneauGenere[] } | { ok: false; erreur: string };

/** Génère la série (triée) ou explique pourquoi elle est invalide. */
export function genererSerie(p: ParametresSerie, fuseau: string): ResultatSerie {
  if (!analyserDate(p.dateDebut)) return { ok: false, erreur: 'Date de début invalide.' };
  if (!Number.isInteger(p.semaines) || p.semaines < 1 || p.semaines > MAX_SEMAINES_SERIE) {
    return { ok: false, erreur: `Le nombre de semaines doit être compris entre 1 et ${MAX_SEMAINES_SERIE}.` };
  }
  const jours = new Set(p.jours.filter((j) => Number.isInteger(j) && j >= 1 && j <= 7));
  if (jours.size === 0) return { ok: false, erreur: 'Choisissez au moins un jour de la semaine.' };
  const debutPlage = analyserHeure(p.heureDebut);
  const finPlage = analyserHeure(p.heureFin);
  if (debutPlage === null || finPlage === null)
    return { ok: false, erreur: 'Heures invalides (format HH:MM).' };
  if (finPlage <= debutPlage) return { ok: false, erreur: 'L’heure de fin doit suivre l’heure de début.' };
  if (!Number.isInteger(p.dureeMin) || p.dureeMin < 5 || p.dureeMin > 480) {
    return { ok: false, erreur: 'La durée d’un créneau doit être comprise entre 5 et 480 minutes.' };
  }
  const pause = p.pauseMin ?? 0;
  if (!Number.isInteger(pause) || pause < 0 || pause > 240) {
    return { ok: false, erreur: 'Le battement doit être compris entre 0 et 240 minutes.' };
  }
  if (debutPlage + p.dureeMin > finPlage) {
    return { ok: false, erreur: 'La plage horaire est plus courte qu’un créneau.' };
  }

  const creneaux: CreneauGenere[] = [];
  for (let i = 0; i < p.semaines * 7; i++) {
    const date = ajouterJours(p.dateDebut, i);
    if (!jours.has(jourSemaine(date))) continue;
    for (let m = debutPlage; m + p.dureeMin <= finPlage; m += p.dureeMin + pause) {
      const heureDebut = heureDepuisMinutes(m);
      const heureFin = heureDepuisMinutes(m + p.dureeMin);
      creneaux.push({
        date,
        heureDebut,
        heureFin,
        debut: instantCivil(date, heureDebut, fuseau),
        fin: instantCivil(date, heureFin, fuseau),
      });
      if (creneaux.length > MAX_CRENEAUX_SERIE) {
        return {
          ok: false,
          erreur: `La série dépasse ${MAX_CRENEAUX_SERIE} créneaux : réduisez le nombre de semaines, de jours ou la plage horaire.`,
        };
      }
    }
  }
  if (creneaux.length === 0) return { ok: false, erreur: 'Aucun créneau ne correspond à ces paramètres.' };
  return { ok: true, creneaux };
}
