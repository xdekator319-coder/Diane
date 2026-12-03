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
 */
import type { EntreeAuditSaisie, Role } from '@diane/shared';
import { doc, serverTimestamp, setDoc, type WriteBatch } from 'firebase/firestore';

import { refs } from '@/lib/firestore/refs';
import { suivreEcriture } from '@/lib/hors-ligne/ecritures';

/** Identité de l'acteur courant, posée par l'AuthProvider. */
export interface ActeurJournal {
  uid: string;
  role: Role;
  nom?: string;
  /** Dossier lié au compte (bénéficiaire) : sans dossier, aucune entrée n'est permise (N-07). */
  dossierId?: string | null;
}

/**
 * N-07 : un bénéficiaire sans dossier lié (compte auto-inscrit) ne peut créer aucune entrée d'audit (règles) ;
 * ses actions sensibles sont journalisées par l'API. On n'essaie donc pas : pas d'écriture refusée, pas de
 * bruit dans la console, et un lot ne se voit pas refuser à cause de l'entrée d'audit.
 */
export function journalisationPermise(acteur: ActeurJournal): boolean {
  return acteur.role !== 'beneficiaire' || (typeof acteur.dossierId === 'string' && acteur.dossierId !== '');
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
 * Renvoie l'identifiant de l'entrée, ou `null` si aucune session n'est active.
 */
export function journaliser(entree: EntreeAuditSaisie, lot?: WriteBatch): string | null {
  const acteur = acteurCourant;
  if (!acteur) {
    console.warn('[audit] Aucun acteur connecté : entrée non journalisée.', entree.action, entree.cible);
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
