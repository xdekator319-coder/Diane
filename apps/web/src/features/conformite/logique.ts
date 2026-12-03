/**
 * Logique PURE du module conformité (droits des personnes, conservation) — testée sans navigateur.
 */
import { analyserDateCivile, dateCivile, type StatutDossier } from '@diane/shared';

import { ligneCsv } from '@/features/statistiques';

// ---------------------------------------------------------------------------
// Durées de conservation
// ---------------------------------------------------------------------------

const JOUR_MS = 86_400_000;

/** Nombre de jours calendaires de `de` à `a` (dates civiles), ou `null` si l'une est invalide. */
export function joursEntre(de: string, a: string): number | null {
  const d1 = analyserDateCivile(de);
  const d2 = analyserDateCivile(a);
  if (!d1 || !d2) return null;
  // Arrondi : neutralise les changements d'heure.
  return Math.round((d2.getTime() - d1.getTime()) / JOUR_MS);
}

/** Date civile décalée de `jours` jours. */
export function ajouterJours(date: string, jours: number): string | null {
  const d = analyserDateCivile(date);
  if (!d) return null;
  return dateCivile(new Date(d.getFullYear(), d.getMonth(), d.getDate() + jours));
}

/** Date civile décalée de `annees` années (29 février → 28 février si nécessaire). */
export function ajouterAnnees(date: string, annees: number): string | null {
  const d = analyserDateCivile(date);
  if (!d) return null;
  const cible = new Date(d.getFullYear() + annees, d.getMonth(), 1);
  const dernierJour = new Date(cible.getFullYear(), cible.getMonth() + 1, 0).getDate();
  return dateCivile(new Date(cible.getFullYear(), cible.getMonth(), Math.min(d.getDate(), dernierJour)));
}

export const STATUTS_CONSERVATION: readonly StatutDossier[] = ['clos', 'archive'];

export interface DossierConservation {
  id: string;
  numero: string;
  statut: StatutDossier;
  conservationJusquau?: string | null;
}

export interface EcheanceConservation<D extends DossierConservation = DossierConservation> {
  dossier: D;
  echeance: string;
  /** Jours restants (négatif = dépassé). */
  joursRestants: number;
  etat: 'depassee' | 'proche';
}

/**
 * Dossiers clos ou archivés dont la durée de conservation est dépassée ou arrive à échéance dans
 * `horizonJours` jours, triés par échéance (les plus anciennes d'abord). Jamais d'effacement automatique :
 * cette liste ne sert qu'à proposer des actions au super administrateur.
 */
export function echeancesConservation<D extends DossierConservation>(
  dossiers: readonly D[],
  aujourdhui: string,
  horizonJours: number,
): EcheanceConservation<D>[] {
  const resultat: EcheanceConservation<D>[] = [];
  for (const dossier of dossiers) {
    if (!STATUTS_CONSERVATION.includes(dossier.statut)) continue;
    const echeance = dossier.conservationJusquau;
    if (!echeance) continue;
    const joursRestants = joursEntre(aujourdhui, echeance);
    if (joursRestants === null || joursRestants > horizonJours) continue;
    resultat.push({ dossier, echeance, joursRestants, etat: joursRestants < 0 ? 'depassee' : 'proche' });
  }
  return resultat.sort(
    (a, b) => a.echeance.localeCompare(b.echeance) || a.dossier.numero.localeCompare(b.dossier.numero),
  );
}

/** Libellé de l'échéance : « dépassée depuis 12 jours », « aujourd’hui », « dans 30 jours ». */
export function libelleEcheance(joursRestants: number): string {
  if (joursRestants === 0) return 'Échéance aujourd’hui';
  if (joursRestants < 0) {
    const n = -joursRestants;
    return `Dépassée depuis ${n} jour${n > 1 ? 's' : ''}`;
  }
  return `Dans ${joursRestants} jour${joursRestants > 1 ? 's' : ''}`;
}

/** Prolongation : nouvelle échéance strictement postérieure à l'actuelle et à aujourd'hui, justification ≥ 10 caractères. */
export function validerProlongation(entree: {
  nouvelleEcheance: string | undefined;
  echeanceActuelle: string;
  aujourdhui: string;
  justification: string;
}): { nouvelleEcheance?: string; justification?: string } {
  const erreurs: { nouvelleEcheance?: string; justification?: string } = {};
  const n = entree.nouvelleEcheance;
  if (!n || !analyserDateCivile(n)) {
    erreurs.nouvelleEcheance = 'Choisissez une nouvelle date d’échéance.';
  } else if (n <= entree.echeanceActuelle || n <= entree.aujourdhui) {
    erreurs.nouvelleEcheance =
      'La nouvelle échéance doit être postérieure à l’échéance actuelle et à aujourd’hui.';
  }
  const j = entree.justification.trim();
  if (j.length < 10) erreurs.justification = 'Précisez la justification (au moins 10 caractères).';
  else if (j.length > 1500) erreurs.justification = 'La justification ne doit pas dépasser 1 500 caractères.';
  return erreurs;
}

// ---------------------------------------------------------------------------
// Droit à l'effacement
// ---------------------------------------------------------------------------

/** Même règle que l'API : numéro ressaisi identique, sans tenir compte de la casse ni des espaces autour. */
export function confirmationNumeroValide(saisie: string, numero: string): boolean {
  return saisie.trim().length > 0 && saisie.trim().toUpperCase() === numero.trim().toUpperCase();
}

export interface ProgressionEffacement {
  passes: number;
  documentsSupprimes: number;
  fichiersSupprimes: number;
  termine: boolean;
}

/** Réponse d'un appel `DELETE /api/admin/dossiers/:id`. */
export interface ReponsePasseEffacement {
  documentsSupprimes: number;
  fichiersSupprimes: number;
  termine: boolean;
}

/** Nombre maximal d'appels successifs (garde-fou contre une boucle infinie si le serveur ne progresse plus). */
export const MAX_PASSES_EFFACEMENT = 40;

/**
 * Rappelle la route d'effacement tant que la réponse vaut `{ termine: false }`, en cumulant la progression.
 * S'arrête (sans lever) si `MAX_PASSES_EFFACEMENT` est atteint ou si une passe ne supprime plus rien.
 * Les erreurs de l'appel sont propagées (la progression déjà notifiée reste valable : l'effacement peut être repris).
 */
export async function effacerJusquaFin(
  passe: () => Promise<ReponsePasseEffacement>,
  surProgression: (p: ProgressionEffacement) => void,
  maxPasses = MAX_PASSES_EFFACEMENT,
): Promise<ProgressionEffacement> {
  let p: ProgressionEffacement = { passes: 0, documentsSupprimes: 0, fichiersSupprimes: 0, termine: false };
  while (!p.termine && p.passes < maxPasses) {
    const r = await passe();
    p = {
      passes: p.passes + 1,
      documentsSupprimes: p.documentsSupprimes + r.documentsSupprimes,
      fichiersSupprimes: p.fichiersSupprimes + r.fichiersSupprimes,
      termine: r.termine,
    };
    surProgression(p);
    if (!r.termine && r.documentsSupprimes === 0 && r.fichiersSupprimes === 0) break;
  }
  return p;
}

// ---------------------------------------------------------------------------
// Droit d'accès : version lisible de l'export
// ---------------------------------------------------------------------------

const estObjet = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Valeur scalaire lisible. */
function texteValeur(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'boolean') return v ? 'Oui' : 'Non';
  if (typeof v === 'number') return String(v).replace('.', ',');
  if (typeof v === 'string') {
    if (v.startsWith('data:')) return '[image intégrée]';
    return v;
  }
  return JSON.stringify(v);
}

/**
 * Aplatit un objet JSON en paires « chemin → valeur » lisibles (`identite.nom`, `telephones[1].numero`).
 * Les tableaux vides et objets vides sont omis ; les signatures (`data:`) sont remplacées par une mention.
 */
export function aplatir(valeur: unknown, prefixe = ''): [string, string][] {
  if (Array.isArray(valeur)) {
    return valeur.flatMap((v, i) => aplatir(v, `${prefixe}[${i + 1}]`));
  }
  if (estObjet(valeur)) {
    return Object.keys(valeur)
      .sort((a, b) => a.localeCompare(b, 'fr'))
      .flatMap((cle) => aplatir(valeur[cle], prefixe ? `${prefixe}.${cle}` : cle));
  }
  const texte = texteValeur(valeur);
  return texte === '' ? [] : [[prefixe || 'valeur', texte]];
}

export const LIBELLES_SOUS_COLLECTION: Record<string, string> = {
  contacts: 'Personnes-ressources',
  foyer: 'Composition du foyer',
  consentements: 'Consentements',
  evaluations: 'Évaluations',
  historique: 'Historique des accompagnements',
  documents: 'Pièces justificatives (métadonnées)',
  notes: 'Notes d’intervention',
  objectifs: 'Objectifs du plan',
  etapes: 'Étapes du plan',
  planRevisions: 'Révisions du plan',
  orientations: 'Orientations',
  messages: 'Messages',
  rendezVous: 'Rendez-vous',
};

/** Nom de fichier de l'export d'un dossier (numéro de dossier uniquement, jamais le nom de la personne). */
export function nomFichierExportDossier(numero: string, date: string, extension: 'json' | 'pdf'): string {
  const n = numero.replace(/[^A-Za-z0-9-]/g, '');
  return `export-dossier-${n || 'inconnu'}-${date}.${extension}`;
}

// ---------------------------------------------------------------------------
// Registre des incidents de confidentialité
// ---------------------------------------------------------------------------

/**
 * Colonnes du registre des incidents de confidentialité (Loi 25 du Québec, art. 3.8 de la Loi sur le
 * privé et Règlement sur les incidents de confidentialité ; LPRPDE, registre des atteintes).
 */
export const COLONNES_REGISTRE_INCIDENTS = [
  'Numéro de l’incident',
  'Date ou période de l’incident',
  'Date de prise de connaissance',
  'Description de l’incident et circonstances',
  'Renseignements personnels visés',
  'Nombre de personnes concernées',
  'Évaluation du risque de préjudice sérieux (gravité, probabilité)',
  'Risque de préjudice sérieux (oui/non)',
  'Date de l’avis à la Commission d’accès à l’information',
  'Date de l’avis aux personnes concernées',
  'Autres avis (organismes, assureur, police)',
  'Mesures prises pour diminuer le risque de préjudice',
  'Mesures pour éviter que l’incident se reproduise',
  'Responsable du suivi',
  'Date de mise à jour',
] as const;

/** Registre vierge structuré (CSV UTF-8 avec BOM, séparateur `;`). */
export function genererRegistreIncidentsCsv(organisme: string): string {
  const lignes = [
    ligneCsv([`Registre des incidents de confidentialité — ${organisme}`]),
    ligneCsv([
      'À conserver au moins 5 ans après la prise de connaissance de chaque incident. Ne pas y inscrire de renseignements identifiant les personnes concernées.',
    ]),
    '',
    ligneCsv([...COLONNES_REGISTRE_INCIDENTS]),
  ];
  return `﻿${lignes.join('\r\n')}\r\n`;
}
