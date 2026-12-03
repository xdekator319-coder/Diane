/**
 * Logique pure du centre de notifications : validation des liens, tri, filtres.
 */
import type { Horodatage, TypeNotification } from '@diane/shared';

/**
 * Vrai si `lien` est un chemin INTERNE sûr : commence par un seul `/` (pas `//hote`, pas de schéma
 * `javascript:`/`https:`), sans barre oblique inverse, espace ni caractère de contrôle (C0, DEL, C1).
 * Même contrainte que les règles Firestore (`lienInterneOpt`, S-06).
 */
export function estLienInterne(lien: string | null | undefined): lien is string {
  if (typeof lien !== 'string' || lien.length === 0 || lien.length > 500) return false;
  if (!/^\/([^/].*)?$/.test(lien)) return false;
  return !/[\\\s\u0000-\u001f\u007f-\u009f]/.test(lien);
}

/**
 * Émetteur affiché d'une notification (S-06) : les règles imposent `emetteurId` = auteur réel pour toute
 * création client ; son absence signale une notification produite par le serveur (API).
 */
export function libelleEmetteur(
  emetteurId: string | null | undefined,
  uidCourant: string | null,
  nomDe: (uid: string) => string | null,
  type?: TypeNotification,
): string {
  if (!emetteurId) return 'Système (Diane)';
  if (emetteurId === uidCourant) return 'Vous';
  const nom = nomDe(emetteurId);
  if (nom) return nom;
  // Un message notifié au personnel par un compte hors personnel vient du portail (messagerie/envoi.ts).
  return type === 'message' ? 'Personne accompagnée (portail)' : 'Compte hors équipe';
}

interface NotificationTriable {
  lu: boolean;
  creeLe: Horodatage | null | undefined;
}

function millis(h: Horodatage | null | undefined): number {
  return h ? h.seconds * 1000 + Math.floor(h.nanoseconds / 1e6) : 0;
}

/** Non lues d'abord, puis de la plus récente à la plus ancienne. */
export function trierNotifications<T extends NotificationTriable>(liste: readonly T[]): T[] {
  return [...liste].sort((a, b) => Number(a.lu) - Number(b.lu) || millis(b.creeLe) - millis(a.creeLe));
}

export type FiltreLecture = 'toutes' | 'non_lues';

/** Filtre par type (`'tous'`) et par état de lecture. */
export function filtrerNotifications<T extends NotificationTriable & { type: TypeNotification }>(
  liste: readonly T[],
  filtre: { type: TypeNotification | 'tous'; lecture: FiltreLecture },
): T[] {
  return liste.filter(
    (n) => (filtre.type === 'tous' || n.type === filtre.type) && (filtre.lecture === 'toutes' || !n.lu),
  );
}

/** Découpe en paquets (un lot Firestore est limité à 500 opérations). */
export function enPaquets<T>(liste: readonly T[], taille: number): T[][] {
  const paquets: T[][] = [];
  for (let i = 0; i < liste.length; i += taille) paquets.push(liste.slice(i, i + taille));
  return paquets;
}
