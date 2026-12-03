/**
 * Synchronisation entre onglets de la file de téléversement (`BroadcastChannel`).
 *
 * Les messages sont MINIMAUX et ne portent aucune donnée : « la file a changé ». Les autres onglets
 * relisent alors IndexedDB (source de vérité) et notifient leurs abonnés. Repli silencieux si
 * `BroadcastChannel` est absent ou inutilisable (l'onglet reste simplement autonome).
 */

export const CANAL_FILE_TELEVERSEMENT = 'diane-file-televersement';

/** Seul message échangé. */
export const MESSAGE_FILE_MODIFIEE = 'file-modifiee' as const;

/** Sous-ensemble de `BroadcastChannel` utilisé (facilite la simulation en test). */
export interface CanalDiffusion {
  postMessage: (message: unknown) => void;
  close: () => void;
  onmessage: ((evenement: MessageEvent) => void) | null;
}

export type FabriqueCanal = new (nom: string) => CanalDiffusion;

export interface DiffusionFile {
  /** Prévient les autres onglets que la file a changé. */
  signaler: () => void;
  /** Ferme le canal. */
  fermer: () => void;
  /** Faux si le repli silencieux est actif (aucun canal). */
  readonly active: boolean;
}

/**
 * Ouvre le canal dédié (`fabrique` : `BroadcastChannel` par défaut, `null` si absent). `surModification` est appelé quand UN AUTRE onglet signale un changement
 * (un canal ne reçoit pas ses propres messages).
 */
export function creerDiffusionFile(
  surModification: () => void,
  fabrique: FabriqueCanal | null = typeof BroadcastChannel === 'undefined'
    ? null
    : (BroadcastChannel as unknown as FabriqueCanal),
): DiffusionFile {
  let canal: CanalDiffusion | null = null;
  if (fabrique) {
    try {
      canal = new fabrique(CANAL_FILE_TELEVERSEMENT);
      canal.onmessage = (evenement) => {
        const donnees: unknown = evenement.data;
        if (
          donnees &&
          typeof donnees === 'object' &&
          (donnees as { type?: unknown }).type === MESSAGE_FILE_MODIFIEE
        ) {
          surModification();
        }
      };
    } catch {
      canal = null;
    }
  }
  return {
    get active() {
      return canal !== null;
    },
    signaler: () => {
      try {
        canal?.postMessage({ type: MESSAGE_FILE_MODIFIEE });
      } catch {
        /* canal fermé : ignoré */
      }
    },
    fermer: () => {
      try {
        canal?.close();
      } catch {
        /* déjà fermé */
      }
      canal = null;
    },
  };
}
