/**
 * Journal d'audit côté client (docs/ARCHITECTURE.md §4 `audit/{id}`, §8).
 *
 * `journaliser(entree, lot?)` écrit une entrée `audit` avec EXACTEMENT les champs du contrat :
 * `date: serverTimestamp()`, `acteurId`, `acteurRole`, `acteurNom`, `action`, `cible`, `details`, `source: 'client'`.
 * - Avec un lot : l'entrée est ajoutée au lot (atomique avec la mutation journalisée — à privilégier).
 * - Sans lot : écriture indépendante, NON bloquante (hors-ligne : mise en file par Firestore).
 *
 * L'acteur est fourni par l'`AuthProvider` (`definirActeurJournal`) dès que la session est prête :
 * les modules n'ont pas à le passer.
 *
 * Compte auto-inscrit (`estCompteAutoInscrit`) : aucune écriture directe (refusée par les règles, N-07).
 * L'entrée part par `POST /api/portail/journal`, au mieux : jamais ajoutée au lot (le lot ne peut donc pas
 * être refusé à cause d'elle), un échec ou un 429 est ignoré sans rien afficher.
 */
import {
  reponseJournalPortailSchema,
  requeteJournalPortailSchema,
  type EntreeAuditSaisie,
  type RequeteJournalPortail,
  type Role,
} from '@diane/shared';
import { doc, serverTimestamp, setDoc, type WriteBatch } from 'firebase/firestore';

import { appelApi } from '@/lib/api';
import { refs } from '@/lib/firestore/refs';
import { suivreEcriture } from '@/lib/hors-ligne/ecritures';

/** Identité de l'acteur courant, posée par l'AuthProvider. */
export interface ActeurJournal {
  uid: string;
  role: Role;
  nom?: string;
  /** Dossier lié au compte (bénéficiaire) : sans dossier, aucune entrée n'est permise (N-07). */
  dossierId?: string | null;
  /** Compte auto-inscrit (profil `origine: 'auto_inscription'`) : journal écrit par l'API. */
  autoInscrit?: boolean;
}

/**
 * N-07 : un bénéficiaire sans dossier lié (compte auto-inscrit) ne peut créer aucune entrée d'audit (règles) ;
 * ses actions sensibles sont journalisées par l'API. On n'essaie donc pas : pas d'écriture refusée, pas de
 * bruit dans la console, et un lot ne se voit pas refuser à cause de l'entrée d'audit.
 */
export function journalisationPermise(acteur: ActeurJournal): boolean {
  return acteur.role !== 'beneficiaire' || (typeof acteur.dossierId === 'string' && acteur.dossierId !== '');
}

/**
 * Corps de `POST /api/portail/journal` pour une entrée, ou `null` si le couple action/cible n'est pas admis
 * par la route (l'entrée n'est alors pas envoyée). L'identifiant n'est transmis que pour une pièce ou un
 * consentement : pour `utilisateur`, la cible est toujours l'appelant.
 */
export function requeteJournalPortail(entree: EntreeAuditSaisie): RequeteJournalPortail | null {
  const type = entree.cible.type;
  if (type !== 'document' && type !== 'utilisateur' && type !== 'droits' && type !== 'consentement') {
    return null;
  }
  const details = entree.details?.trim().slice(0, 500);
  const requete: RequeteJournalPortail = {
    action: entree.action as RequeteJournalPortail['action'],
    cibleType: type,
    ...(entree.cible.id && (type === 'document' || type === 'consentement')
      ? { cibleId: entree.cible.id }
      : {}),
    ...(details ? { details } : {}),
  };
  return requeteJournalPortailSchema.safeParse(requete).success ? requete : null;
}

/** Envoi au mieux par l'API (compte auto-inscrit) : jamais bloquant, aucune erreur affichée. */
function journaliserParApi(acteur: ActeurJournal, entree: EntreeAuditSaisie): void {
  const requete = requeteJournalPortail(entree);
  if (!requete) return;
  // Hors `utilisateur`, la cible est le dossier de l'appelant : sans dossier lié, l'API répondrait 409.
  if (requete.cibleType !== 'utilisateur' && !acteur.dossierId) return;
  appelApi('POST', '/portail/journal', { corps: requete, schema: reponseJournalPortailSchema }).catch(
    () => undefined,
  );
}

let acteurCourant: ActeurJournal | null = null;

/** Réservé à l'AuthProvider : définit (ou efface) l'acteur des entrées d'audit. */
export function definirActeurJournal(acteur: ActeurJournal | null): void {
  acteurCourant = acteur;
}

/**
 * Journalise une action. Exemple, dans le même lot que la mutation :
 * ```ts
 * const lot = nouveauLot();
 * const { id } = creerDocument(refs.notes(dossierId), donnees, { lot });
 * journaliser({ action: 'creation', cible: { type: 'note', id, dossierId } }, lot);
 * validerLot(lot);
 * ```
 * Renvoie l'identifiant de l'entrée, ou `null` si aucune entrée n'est écrite dans Firestore (pas de
 * session, bénéficiaire sans dossier, ou compte auto-inscrit dont l'entrée part par l'API).
 */
export function journaliser(entree: EntreeAuditSaisie, lot?: WriteBatch): string | null {
  const acteur = acteurCourant;
  if (!acteur) {
    console.warn('[audit] Aucun acteur connecté : entrée non journalisée.', entree.action, entree.cible);
    return null;
  }
  if (acteur.role === 'beneficiaire' && acteur.autoInscrit) {
    // Le lot éventuel n'est pas touché : l'action de la personne ne dépend pas du journal.
    journaliserParApi(acteur, entree);
    return null;
  }
  if (!journalisationPermise(acteur)) return null;
  const ref = doc(refs.audit()).withConverter(null);
  const donnees = {
    date: serverTimestamp(),
    acteurId: acteur.uid,
    acteurRole: acteur.role,
    ...(acteur.nom ? { acteurNom: acteur.nom.slice(0, 200) } : {}),
    action: entree.action,
    cible: {
      type: entree.cible.type,
      ...(entree.cible.id ? { id: entree.cible.id } : {}),
      ...(entree.cible.dossierId ? { dossierId: entree.cible.dossierId } : {}),
    },
    ...(entree.details ? { details: entree.details.slice(0, 2000) } : {}),
    source: 'client' as const,
  };
  if (lot) {
    lot.set(ref, donnees);
  } else {
    suivreEcriture(setDoc(ref, donnees)).catch((e: unknown) => {
      // Ne jamais bloquer ni interrompre l'utilisateur pour un échec de journalisation.
      console.error('[audit] Échec de la journalisation', e);
    });
  }
  return ref.id;
}
