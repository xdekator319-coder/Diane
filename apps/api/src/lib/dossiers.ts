/**
 * Utilitaires liés aux dossiers côté serveur (sous-collections connues, contexte de permission).
 */
import type { ConfigPortailSaisie, ConfigSecuriteSaisie, ContextePermission } from '@diane/shared';

import type { DocFs } from './firestore';

/** Sous-collections d'un dossier (docs/ARCHITECTURE.md §4). */
export const SOUS_COLLECTIONS_DOSSIER = [
  'contacts',
  'foyer',
  'consentements',
  'evaluations',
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
