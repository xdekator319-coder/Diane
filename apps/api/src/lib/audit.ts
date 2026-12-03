/**
 * Journal d'audit côté serveur (`audit/{id}`, `source: 'serveur'`, `date` = heure du serveur Firestore).
 *
 * Ne JAMAIS y consigner de contenu sensible : ni contenu de note, ni motif d'accompagnement, ni pièce,
 * ni coordonnées ; seulement l'action, la cible (type + identifiants) et un détail technique court.
 * Préférer `ecritureAudit()` pour journaliser dans le même commit que la mutation (atomique, 0 sous-requête de plus).
 */
import type { ActionAudit, Role } from '@diane/shared';

import { nomActeur, type ActeurApi } from './acteur';
import { HEURE_SERVEUR, idAleatoire, type Ecriture, type Firestore } from './firestore';

export interface EntreeAuditServeur {
  acteur: Pick<ActeurApi, 'uid' | 'role'> & Partial<Pick<ActeurApi, 'nom' | 'prenom'>>;
  action: ActionAudit;
  cible: { type: string; id?: string; dossierId?: string };
  /** Détail technique court (≤ 500 caractères), sans donnée personnelle. */
  details?: string;
}

/** Écriture de création d'une entrée d'audit (à inclure dans un `ecrireLot`). */
export function ecritureAudit(e: EntreeAuditServeur): Ecriture {
  const nom =
    e.acteur.nom !== undefined || e.acteur.prenom !== undefined
      ? nomActeur({ nom: e.acteur.nom ?? '', prenom: e.acteur.prenom ?? '' })
      : '';
  const cible: Record<string, string> = { type: e.cible.type.slice(0, 60) };
  if (e.cible.id) cible.id = e.cible.id.slice(0, 200);
  if (e.cible.dossierId) cible.dossierId = e.cible.dossierId.slice(0, 200);
  return {
    type: 'creer',
    chemin: `audit/${idAleatoire()}`,
    donnees: {
      date: HEURE_SERVEUR,
      acteurId: e.acteur.uid,
      acteurRole: e.acteur.role satisfies Role,
      ...(nom ? { acteurNom: nom.slice(0, 200) } : {}),
      action: e.action,
      cible,
      ...(e.details ? { details: e.details.slice(0, 500) } : {}),
      source: 'serveur',
    },
  };
}

/** Journalise seule (une sous-requête). */
export async function journaliserServeur(fs: Firestore, e: EntreeAuditServeur): Promise<void> {
  await fs.ecrireLot([ecritureAudit(e)]);
}
