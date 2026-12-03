/**
 * Logique pure du journal d'audit global : construction des critères de requête (formes INDEXÉES
 * uniquement, voir firebase/firestore.indexes.json), bornes de période et lignes de l'export CSV.
 *
 * Formes indexées de `audit` (toutes triées par `date` décroissante, avec bornes de période facultatives) :
 * - aucun filtre d'égalité (index simple automatique sur `date`) ;
 * - `acteurId ==` (index composite acteurId ↑ + date ↓) ;
 * - `action ==` (index composite action ↑ + date ↓) ;
 * - `cible.dossierId ==` (index composite cible.dossierId ↑ + date ↓).
 * Un seul filtre d'égalité à la fois : les combinaisons exigeraient d'autres index composites.
 */
import {
  ACTIONS_AUDIT,
  LIBELLES_ACTION_AUDIT,
  LIBELLES_ROLE,
  type ActionAudit,
  type EntreeAudit,
} from '@diane/shared';

import { ligneCsv, type OptionsCsv } from './csv';

/** Champs de `audit` sur lesquels un filtre d'égalité est indexé (avec `date` décroissante). */
export const CHAMPS_EGALITE_AUDIT = ['acteurId', 'action', 'cible.dossierId'] as const;
export type ChampEgaliteAudit = (typeof CHAMPS_EGALITE_AUDIT)[number];

/** Taille d'une page de consultation. */
export const TAILLE_PAGE_AUDIT = 50;
/** Taille des lots lus pour l'export. */
export const TAILLE_LOT_EXPORT_AUDIT = 500;
/** Nombre maximal d'entrées exportées en une fois (quota de lectures du palier gratuit). */
export const MAX_ENTREES_EXPORT_AUDIT = 5000;

/** Critère principal (un seul à la fois). */
export type CritereAudit =
  | { type: 'aucun' }
  | { type: 'acteur'; uid: string }
  | { type: 'action'; action: ActionAudit }
  | { type: 'dossier'; dossierId: string; numero: string };

export interface FiltresAudit {
  critere: CritereAudit;
  /** Date civile `AAAA-MM-JJ` de début (incluse). */
  debut?: string;
  /** Date civile `AAAA-MM-JJ` de fin (incluse). */
  fin?: string;
}

/** Description d'une requête indexée, indépendante du SDK. */
export interface RequeteAudit {
  egalite: { champ: ChampEgaliteAudit; valeur: string } | null;
  /** Borne inférieure incluse (`date >=`). */
  depuis: Date | null;
  /** Borne supérieure exclue (`date <`). */
  avant: Date | null;
  /** Toujours `date` décroissante. */
  tri: { champ: 'date'; ordre: 'desc' };
}

const RE_DATE_CIVILE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Début de la journée civile (heure locale), ou `null` si la date est invalide. */
export function debutJournee(dateCivile: string): Date | null {
  const m = RE_DATE_CIVILE.exec(dateCivile);
  if (!m) return null;
  const [a, mo, j] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const d = new Date(a, mo - 1, j, 0, 0, 0, 0);
  return d.getFullYear() === a && d.getMonth() === mo - 1 && d.getDate() === j ? d : null;
}

/** Bornes `[depuis, avant[` d'une période civile ; erreur si la période est incohérente. */
export function bornesPeriode(
  debut: string | undefined,
  fin: string | undefined,
): { depuis: Date | null; avant: Date | null; erreur: string | null } {
  const depuis = debut ? debutJournee(debut) : null;
  const finJour = fin ? debutJournee(fin) : null;
  if ((debut && !depuis) || (fin && !finJour)) {
    return { depuis: null, avant: null, erreur: 'Date invalide (format attendu : AAAA-MM-JJ).' };
  }
  const avant = finJour ? new Date(finJour.getFullYear(), finJour.getMonth(), finJour.getDate() + 1) : null;
  if (depuis && avant && depuis >= avant) {
    return {
      depuis: null,
      avant: null,
      erreur: 'La date de fin doit être postérieure ou égale à la date de début.',
    };
  }
  return { depuis, avant, erreur: null };
}

/** Vrai si la valeur est une action d'audit du contrat. */
export function estActionAudit(v: string): v is ActionAudit {
  return (ACTIONS_AUDIT as readonly string[]).includes(v);
}

/**
 * Construit la requête indexée correspondant aux filtres.
 * @throws {Error} si la période est incohérente ou si un critère est vide.
 */
export function construireRequeteAudit(filtres: FiltresAudit): RequeteAudit {
  const { depuis, avant, erreur } = bornesPeriode(filtres.debut, filtres.fin);
  if (erreur) throw new Error(erreur);
  const c = filtres.critere;
  let egalite: RequeteAudit['egalite'] = null;
  switch (c.type) {
    case 'aucun':
      break;
    case 'acteur':
      if (!c.uid) throw new Error('Choisissez la personne dont vous voulez consulter les actions.');
      egalite = { champ: 'acteurId', valeur: c.uid };
      break;
    case 'action':
      if (!estActionAudit(c.action)) throw new Error('Action inconnue.');
      egalite = { champ: 'action', valeur: c.action };
      break;
    case 'dossier':
      if (!c.dossierId) throw new Error('Indiquez un numéro de dossier existant.');
      egalite = { champ: 'cible.dossierId', valeur: c.dossierId };
      break;
  }
  return { egalite, depuis, avant, tri: { champ: 'date', ordre: 'desc' } };
}

/** Période par défaut : les 30 derniers jours (aujourd'hui inclus). */
export function periodeParDefaut(maintenant: Date = new Date()): { debut: string; fin: string } {
  const p = (n: number) => String(n).padStart(2, '0');
  const civile = (d: Date) => `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  const debut = new Date(maintenant.getFullYear(), maintenant.getMonth(), maintenant.getDate() - 29);
  return { debut: civile(debut), fin: civile(maintenant) };
}

/**
 * Interprète la saisie du critère « dossier » : un numéro `D-AAMMJJ-XXXX` (à résoudre en identifiant),
 * ou directement l'identifiant technique (utile pour un dossier effacé, dont le numéro n'existe plus).
 */
export function analyserSaisieDossier(
  saisie: string,
): { type: 'numero'; numero: string } | { type: 'identifiant'; dossierId: string } | null {
  const numero = normaliserNumeroDossier(saisie);
  if (numero) return { type: 'numero', numero };
  const v = saisie.trim();
  return /^[A-Za-z0-9_-]{6,200}$/.test(v) ? { type: 'identifiant', dossierId: v } : null;
}

/** Numéro de dossier normalisé (`D-AAMMJJ-XXXX`), ou `null` s'il est mal formé. */
export function normaliserNumeroDossier(saisie: string): string | null {
  const v = saisie.trim().toUpperCase();
  return /^D-\d{6}-[A-Z0-9]{4}$/.test(v) ? v : null;
}

/** Résumé lisible des filtres (journalisation de l'export, sans donnée nominative). */
export function resumeFiltresAudit(filtres: FiltresAudit): string {
  const morceaux: string[] = [];
  morceaux.push(
    filtres.debut || filtres.fin
      ? `période ${filtres.debut ?? 'origine'} → ${filtres.fin ?? 'aujourd’hui'}`
      : 'toute période',
  );
  const c = filtres.critere;
  if (c.type === 'acteur') morceaux.push(`acteur ${c.uid}`);
  if (c.type === 'action') morceaux.push(`action ${c.action}`);
  if (c.type === 'dossier') morceaux.push(`dossier ${c.numero}`);
  return morceaux.join(', ');
}

/** Libellé de la source d'une entrée. */
export const LIBELLES_SOURCE_AUDIT = {
  client: 'Navigateur (au mieux)',
  serveur: 'Serveur (API)',
} as const;

/** En-têtes de l'export CSV. */
export const ENTETES_CSV_AUDIT = [
  'Date',
  'Acteur',
  'Rôle',
  'Identifiant de l’acteur',
  'Action',
  'Type de cible',
  'Identifiant de la cible',
  'Dossier',
  'Détails',
  'Source',
] as const;

/** Date et heure locales `AAAA-MM-JJ HH:MM:SS` (tri lexicographique = chronologique). */
export function horodatageLocal(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

/** Cellules d'une entrée pour l'export CSV. `nomActeur` sert de repli si l'entrée ne porte pas de nom. */
export function cellulesEntreeAudit(entree: EntreeAudit, nomActeur?: string): string[] {
  const date = new Date(entree.date.seconds * 1000 + Math.floor(entree.date.nanoseconds / 1e6));
  return [
    horodatageLocal(date),
    entree.acteurNom ?? nomActeur ?? '',
    LIBELLES_ROLE[entree.acteurRole] ?? entree.acteurRole,
    entree.acteurId,
    LIBELLES_ACTION_AUDIT[entree.action] ?? entree.action,
    entree.cible.type,
    entree.cible.id ?? '',
    entree.cible.dossierId ?? '',
    entree.details ?? '',
    LIBELLES_SOURCE_AUDIT[entree.source] ?? entree.source,
  ];
}

/** Fichier CSV complet du journal (en-têtes + une ligne par entrée). */
export function csvJournalAudit(
  entrees: readonly EntreeAudit[],
  nomsActeurs: ReadonlyMap<string, string>,
  options?: OptionsCsv,
): string {
  const lignes = [
    ligneCsv(ENTETES_CSV_AUDIT, options),
    ...entrees.map((e) => ligneCsv(cellulesEntreeAudit(e, nomsActeurs.get(e.acteurId)), options)),
  ];
  return lignes.join('\r\n') + '\r\n';
}
