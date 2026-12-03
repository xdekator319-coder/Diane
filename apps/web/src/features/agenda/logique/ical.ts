/**
 * Export iCalendar (RFC 5545) pour la synchronisation avec un agenda externe.
 *
 * CONFIDENTIALITÉ : le fichier quitte Diane (agenda personnel, téléphone, nuage d'un tiers). Il ne
 * contient donc QUE : un titre générique, les heures, un lieu générique (nom de la salle ou type de
 * lieu) et le statut. Jamais le nom du bénéficiaire, le numéro de dossier, la catégorie, le titre
 * saisi, l'adresse ni les notes logistiques.
 */
import { LIBELLES_TYPE_LIEU_RDV, type LieuRendezVous, type StatutRendezVous } from '@diane/shared';

export const TITRE_ICS = 'Rendez-vous — Diane';

export interface EvenementIcs {
  /** Identifiant stable (id du document) : la réimportation met à jour l'événement au lieu de le dupliquer. */
  id: string;
  debut: Date;
  fin: Date;
  lieu: LieuRendezVous;
  statut: StatutRendezVous;
  /** Dernière modification (SEQUENCE/DTSTAMP cohérents lors d'une réimportation). */
  modifieLe?: Date | null;
}

/** Lieu générique exporté : nom de la salle, sinon le type de lieu (jamais une adresse). */
export function lieuGenerique(lieu: LieuRendezVous): string {
  if (lieu.type === 'salle' && lieu.salleNom) return lieu.salleNom;
  return LIBELLES_TYPE_LIEU_RDV[lieu.type];
}

/** Échappement des valeurs TEXT (RFC 5545 §3.3.11). */
export function echapperTexte(v: string): string {
  return v
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n');
}

/** Horodatage UTC `AAAAMMJJTHHMMSSZ`. */
export function formatUtcIcs(d: Date): string {
  return d
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');
}

const encodeur = new TextEncoder();

/** Plie une ligne à 75 octets UTF-8 (continuation : CRLF + espace), sans couper un caractère. */
export function plierLigne(ligne: string): string {
  if (encodeur.encode(ligne).length <= 75) return ligne;
  const morceaux: string[] = [];
  let courant = '';
  let octets = 0;
  let limite = 75;
  for (const car of ligne) {
    const taille = encodeur.encode(car).length;
    if (octets + taille > limite) {
      morceaux.push(courant);
      courant = '';
      octets = 0;
      limite = 74; // la ligne de continuation commence par une espace
    }
    courant += car;
    octets += taille;
  }
  morceaux.push(courant);
  return morceaux.join('\r\n ');
}

/** Contenu `.ics` (CRLF) de la liste d'événements. */
export function genererIcs(evenements: readonly EvenementIcs[], maintenant: Date = new Date()): string {
  const lignes = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Diane//Agenda//FR',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
  ];
  for (const e of evenements) {
    const modifie = e.modifieLe ?? maintenant;
    lignes.push(
      'BEGIN:VEVENT',
      `UID:${echapperTexte(e.id)}@diane`,
      `DTSTAMP:${formatUtcIcs(maintenant)}`,
      `LAST-MODIFIED:${formatUtcIcs(modifie)}`,
      `SEQUENCE:${Math.max(0, Math.floor(modifie.getTime() / 1000))}`,
      `DTSTART:${formatUtcIcs(e.debut)}`,
      `DTEND:${formatUtcIcs(e.fin)}`,
      `SUMMARY:${echapperTexte(TITRE_ICS)}`,
      `LOCATION:${echapperTexte(lieuGenerique(e.lieu))}`,
      `STATUS:${e.statut === 'annule' ? 'CANCELLED' : e.statut === 'planifie' ? 'TENTATIVE' : 'CONFIRMED'}`,
      'CLASS:PRIVATE',
      'TRANSP:OPAQUE',
      'END:VEVENT',
    );
  }
  lignes.push('END:VCALENDAR');
  return `${lignes.map(plierLigne).join('\r\n')}\r\n`;
}

/** Nom de fichier neutre (aucune donnée personnelle). */
export function nomFichierIcs(suffixe: string): string {
  return `diane-agenda-${suffixe.replace(/[^0-9A-Za-z_-]/g, '')}.ics`;
}
