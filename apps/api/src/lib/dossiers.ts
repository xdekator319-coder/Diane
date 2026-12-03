/**
 * Utilitaires liés aux dossiers côté serveur (sous-collections connues, contexte de permission).
 */
import type { ConfigPortailSaisie, ConfigSecuriteSaisie, ContextePermission } from '@diane/shared';

import type { DocFs } from './firestore';

/**
 * Sous-collections d'un dossier (docs/ARCHITECTURE.md §4), parcourues par l'effacement définitif et l'export
 * (droit d'accès). Toute sous-collection déclarée sous `match /dossiers/{dossierId}` dans
 * `firebase/firestore.rules` doit y figurer, ou dans `SOUS_COLLECTIONS_HORS_EFFACEMENT` avec sa raison
 * (contrôlé par `test/sous-collections.test.ts`, N-06).
 */
export const SOUS_COLLECTIONS_DOSSIER = [
  'contacts',
  'foyer',
  'consentements',
  'evaluations',
  'clotures',
  'historique',
  'documents',
  'notes',
  'objectifs',
  'etapes',
  'planRevisions',
  'orientations',
  'messages',
  'interne',
] as const;
export type SousCollectionDossier = (typeof SOUS_COLLECTIONS_DOSSIER)[number];

/**
 * Sous-collections des règles volontairement absentes de `SOUS_COLLECTIONS_DOSSIER` (nom → raison).
 * Vide aujourd'hui : toute exception doit être justifiée ici.
 */
export const SOUS_COLLECTIONS_HORS_EFFACEMENT: Readonly<Record<string, string>> = {};

export interface DossierServeur {
  id: string;
  numero: string;
  statut: string;
  equipeIds: string[];
  referentId: string | null;
  beneficiaireUid: string | null;
  donnees: Record<string, unknown>;
  majLe: string;
}

export function dossierDepuisDoc(doc: DocFs): DossierServeur {
  const d = doc.donnees;
  const chaines = (v: unknown): string[] =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  return {
    id: doc.id,
    numero: typeof d.numero === 'string' ? d.numero : '',
    statut: typeof d.statut === 'string' ? d.statut : '',
    equipeIds: chaines(d.equipeIds),
    referentId: typeof d.referentId === 'string' && d.referentId ? d.referentId : null,
    beneficiaireUid: typeof d.beneficiaireUid === 'string' && d.beneficiaireUid ? d.beneficiaireUid : null,
    donnees: d,
    majLe: doc.majLe,
  };
}

/** Contexte de permission d'un dossier. */
export function contexteDossier(
  dossier: DossierServeur,
  config: { securite?: ConfigSecuriteSaisie; portail?: ConfigPortailSaisie } = {},
): ContextePermission {
  return {
    dossier: { equipeIds: dossier.equipeIds, beneficiaireUid: dossier.beneficiaireUid },
    config: {
      ...(config.securite ? { securite: { partageEquipeBase: config.securite.partageEquipeBase } } : {}),
      ...(config.portail ? { portail: { modules: config.portail.modules } } : {}),
    },
  };
}
