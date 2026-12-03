/**
 * Filtres initiaux de la liste lus dans l'URL (liens du tableau de bord).
 * Seuls des paramètres NON sensibles sont acceptés : statut, urgence, « mes dossiers ».
 * La saisie de recherche (nom, téléphone…) n'est jamais placée dans l'URL.
 */
import { STATUTS_DOSSIER, URGENCES, type StatutDossier } from '@diane/shared';

import { FILTRES_DEFAUT, type FiltresListe, type FiltreUrgence } from './planRequete';

interface ParametresLecture {
  get(nom: string): string | null;
}

function estStatut(v: string | null): v is StatutDossier | 'tous' {
  return v === 'tous' || (STATUTS_DOSSIER as readonly (string | null)[]).includes(v);
}

function estUrgence(v: string | null): v is FiltreUrgence {
  return v === 'toutes' || v === 'non_evaluee' || (URGENCES as readonly (string | null)[]).includes(v);
}

export function filtresDepuisUrl(params: ParametresLecture): FiltresListe {
  const statut = params.get('statut');
  const urgence = params.get('urgence');
  return {
    ...FILTRES_DEFAUT,
    statut: estStatut(statut) ? statut : FILTRES_DEFAUT.statut,
    urgence: estUrgence(urgence) ? urgence : FILTRES_DEFAUT.urgence,
    mesDossiers: params.get('mes') === '1',
  };
}

/** Lien vers la liste avec des filtres non sensibles (barre finale obligatoire). */
export function lienListeDossiers(filtres: {
  statut?: StatutDossier | 'tous';
  urgence?: FiltreUrgence;
  mesDossiers?: boolean;
}): string {
  const p = new URLSearchParams();
  if (filtres.statut) p.set('statut', filtres.statut);
  if (filtres.urgence) p.set('urgence', filtres.urgence);
  if (filtres.mesDossiers) p.set('mes', '1');
  const qs = p.toString();
  return qs ? `/dossiers/?${qs}` : '/dossiers/';
}
