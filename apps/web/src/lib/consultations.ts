/**
 * Journal de consultation des dossiers (Q-34) : UNE entrée `lecture` par session de connexion et par dossier,
 * au lieu d'une par ouverture de fiche (première source de croissance du journal d'audit).
 *
 * La « session » est identifiée par l'utilisateur et l'instant de sa dernière connexion
 * (`metadata.lastSignInTime`) : une nouvelle connexion, même dans le même onglet, rejournalise.
 * Mémoire : `sessionStorage` (propre à l'onglet, effacée à sa fermeture) — un autre onglet peut donc
 * produire une entrée de plus pour le même dossier, ce qui reste conforme (aucune consultation omise).
 */
import { journaliser } from '@/lib/audit';
import { obtenirAuth } from '@/lib/firebase';

const CLE = 'diane.consultations';
const MAX_DOSSIERS = 500;

interface MemoireConsultations {
  session: string;
  dossiers: string[];
}

type Stockage = Pick<Storage, 'getItem' | 'setItem'>;

function lire(stockage: Stockage): MemoireConsultations | null {
  try {
    const v = JSON.parse(stockage.getItem(CLE) ?? 'null') as unknown;
    if (
      v &&
      typeof v === 'object' &&
      typeof (v as MemoireConsultations).session === 'string' &&
      Array.isArray((v as MemoireConsultations).dossiers)
    ) {
      return v as MemoireConsultations;
    }
  } catch {
    /* valeur illisible : repartir de zéro */
  }
  return null;
}

/**
 * Vrai si la consultation de ce dossier n'a pas encore été journalisée pour cette session ;
 * la marque alors comme journalisée. Fonction pure à l'égard de son `stockage` (testée).
 */
export function premiereConsultation(stockage: Stockage, session: string, dossierId: string): boolean {
  const memoire = lire(stockage);
  const dossiers = memoire && memoire.session === session ? memoire.dossiers : [];
  if (dossiers.includes(dossierId)) return false;
  const suivants = [...dossiers, dossierId].slice(-MAX_DOSSIERS);
  try {
    stockage.setItem(CLE, JSON.stringify({ session, dossiers: suivants }));
  } catch {
    /* stockage plein ou interdit : on journalise quand même */
  }
  return true;
}

/** Journalise la consultation d'un dossier, au plus une fois par session de connexion. */
export function journaliserConsultation(dossierId: string): void {
  let session = '';
  try {
    const u = obtenirAuth().currentUser;
    session = u ? `${u.uid}|${u.metadata.lastSignInTime ?? ''}` : '';
  } catch {
    session = '';
  }
  const stockage = typeof sessionStorage === 'undefined' ? null : sessionStorage;
  if (session && stockage && !premiereConsultation(stockage, session, dossierId)) return;
  journaliser({ action: 'lecture', cible: { type: 'dossier', id: dossierId, dossierId } });
}
