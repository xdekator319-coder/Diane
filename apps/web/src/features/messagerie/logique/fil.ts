/**
 * Logique pure du fil de messages : non-lus, regroupement par jour, accusés de lecture.
 */
import type { Horodatage, RoleAuteurMessage } from '@diane/shared';

export interface MessageMinimal {
  id: string;
  auteurId: string;
  auteurRole: RoleAuteurMessage;
  auteurNom: string;
  creeLe: Horodatage;
  luPar: readonly string[];
}

const ms = (h: Horodatage) => h.seconds * 1000 + Math.floor(h.nanoseconds / 1e6);

/** Messages écrits par d'autres et pas encore lus par `uid`. */
export function messagesNonLus<M extends MessageMinimal>(messages: readonly M[], uid: string): M[] {
  return messages.filter((m) => m.auteurId !== uid && !m.luPar.includes(uid));
}

/** Identifiants à marquer comme lus par `uid` (la règle refuse un second marquage). */
export function idsAMarquerLus(messages: readonly MessageMinimal[], uid: string): string[] {
  return messagesNonLus(messages, uid).map((m) => m.id);
}

/** Clé de jour (date locale AAAA-MM-JJ). */
function cleJour(h: Horodatage): string {
  const d = new Date(ms(h));
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export interface JourMessages<M extends MessageMinimal> {
  jour: string;
  messages: M[];
}

/** Regroupe les messages par jour, dans l'ordre chronologique. */
export function regrouperParJour<M extends MessageMinimal>(messages: readonly M[]): JourMessages<M>[] {
  const tries = [...messages].sort((a, b) => ms(a.creeLe) - ms(b.creeLe));
  const jours: JourMessages<M>[] = [];
  for (const m of tries) {
    const jour = cleJour(m.creeLe);
    const dernier = jours.at(-1);
    if (dernier?.jour === jour) dernier.messages.push(m);
    else jours.push({ jour, messages: [m] });
  }
  return jours;
}

/**
 * Accusé de lecture d'un message écrit par `uid` :
 * - côté personne accompagnée : lu par au moins un membre de l'équipe ;
 * - côté équipe : lu par la personne (`beneficiaireUid`), sinon par un·e collègue.
 */
export function etatLecture(
  m: MessageMinimal,
  vue: { cote: 'beneficiaire' } | { cote: 'personnel'; beneficiaireUid: string | null },
): 'non_lu' | 'lu' | 'lu_equipe' {
  const autres = m.luPar.filter((u) => u !== m.auteurId);
  if (vue.cote === 'beneficiaire') return autres.length > 0 ? 'lu' : 'non_lu';
  if (vue.beneficiaireUid && autres.includes(vue.beneficiaireUid)) return 'lu';
  return autres.length > 0 ? 'lu_equipe' : 'non_lu';
}

/** Longueur maximale d'un message (règle Firestore). */
export const LONGUEUR_MAX_MESSAGE = 5000;
