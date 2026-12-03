'use client';

/**
 * Mémoire de session du portail (JAMAIS `localStorage` : données sensibles). Tout est perdu au
 * rechargement de la page ou à la déconnexion, ce qui est voulu.
 *
 * - Brouillon de la pré-demande : conservé si la personne change de page en cours de route.
 * - Suite de la pré-demande : après l'envoi, la page de pré-demande n'est plus accessible (le compte
 *   est désormais lié à un dossier) ; l'envoi des pièces et la proposition de rendez-vous se
 *   poursuivent sur l'accueil du portail. Les envois continuent même si la personne navigue.
 */
import { useCallback, useSyncExternalStore } from 'react';

import { deposerNouvellePiece } from './depot';
import { messageErreurPortail } from './erreurs';
import type { BrouillonPreDemande, PieceBrouillon } from './preDemande';

type Ecouteur = () => void;

function creerMagasin<V>() {
  const valeurs = new Map<string, V>();
  const ecouteurs = new Set<Ecouteur>();
  const notifier = () => ecouteurs.forEach((e) => e());
  return {
    lire: (cle: string): V | undefined => valeurs.get(cle),
    ecrire: (cle: string, valeur: V) => {
      valeurs.set(cle, valeur);
      notifier();
    },
    effacer: (cle: string) => {
      if (valeurs.delete(cle)) notifier();
    },
    abonner: (e: Ecouteur) => {
      ecouteurs.add(e);
      return () => {
        ecouteurs.delete(e);
      };
    },
  };
}

// ---------------------------------------------------------------------------
// Brouillon de la pré-demande
// ---------------------------------------------------------------------------

export interface BrouillonMemorise {
  brouillon: BrouillonPreDemande;
  indexEtape: number;
}

const brouillons = creerMagasin<BrouillonMemorise>();

export function lireBrouillon(uid: string): BrouillonMemorise | undefined {
  return brouillons.lire(uid);
}

export function garderBrouillon(uid: string, valeur: BrouillonMemorise): void {
  brouillons.ecrire(uid, valeur);
}

export function oublierBrouillon(uid: string): void {
  brouillons.effacer(uid);
}

// ---------------------------------------------------------------------------
// Suite de la pré-demande (envoi des pièces, premier rendez-vous)
// ---------------------------------------------------------------------------

export type StatutEnvoiPiece = 'attente' | 'envoi' | 'envoyee' | 'echec' | 'ignoree';

export interface EnvoiPiece {
  piece: PieceBrouillon;
  statut: StatutEnvoiPiece;
  message?: string;
}

export type EtapeSuite = 'pieces' | 'rendez_vous' | 'terminee';

export interface SuitePreDemande {
  dossierId: string;
  numero: string;
  envois: EnvoiPiece[];
  etape: EtapeSuite;
  /** Un rendez-vous a été réservé pendant la suite. */
  rendezVousReserve: boolean;
}

const suites = creerMagasin<SuitePreDemande>();
const executions = new Set<string>();

function majSuite(uid: string, transformer: (s: SuitePreDemande) => SuitePreDemande): void {
  const s = suites.lire(uid);
  if (s) suites.ecrire(uid, transformer(s));
}

function majEnvoi(uid: string, cle: string, modif: Partial<EnvoiPiece>): void {
  majSuite(uid, (s) => ({
    ...s,
    envois: s.envois.map((e) => (e.piece.cle === cle ? { ...e, ...modif } : e)),
  }));
}

/** Démarre la suite après une pré-demande acceptée. */
export function demarrerSuite(
  uid: string,
  dossierId: string,
  numero: string,
  pieces: PieceBrouillon[],
): void {
  suites.ecrire(uid, {
    dossierId,
    numero,
    envois: pieces.map((piece) => ({ piece, statut: 'attente' })),
    etape: pieces.length > 0 ? 'pieces' : 'rendez_vous',
    rendezVousReserve: false,
  });
}

/** Envoie, une par une, les pièces en attente ou en échec. Sans effet si un envoi est déjà en cours. */
export async function envoyerPiecesSuite(uid: string): Promise<void> {
  if (executions.has(uid)) return;
  executions.add(uid);
  try {
    for (;;) {
      const s = suites.lire(uid);
      const suivant = s?.envois.find((e) => e.statut === 'attente');
      if (!s || !suivant) break;
      majEnvoi(uid, suivant.piece.cle, { statut: 'envoi', message: undefined });
      try {
        await deposerNouvellePiece({
          uid,
          dossierId: s.dossierId,
          // Suite immédiate d'une pré-demande : la fiche de la pièce est créée par l'API (R-06).
          statutDossier: 'pre_dossier',
          categorie: suivant.piece.categorie,
          nom: suivant.piece.nom,
          fichier: suivant.piece.fichier,
        });
        majEnvoi(uid, suivant.piece.cle, { statut: 'envoyee' });
      } catch (e) {
        majEnvoi(uid, suivant.piece.cle, {
          statut: 'echec',
          message: messageErreurPortail(e, 'envoi_fichier'),
        });
      }
    }
  } finally {
    executions.delete(uid);
  }
}

/** Remet une pièce en échec dans la file, puis relance les envois. */
export function reessayerPiece(uid: string, cle: string): void {
  majEnvoi(uid, cle, { statut: 'attente', message: undefined });
  void envoyerPiecesSuite(uid);
}

/** La personne renonce à envoyer cette pièce maintenant (elle pourra le faire dans « Mes documents »). */
export function ignorerPiece(uid: string, cle: string): void {
  majEnvoi(uid, cle, { statut: 'ignoree', message: undefined });
}

export function changerEtapeSuite(uid: string, etape: EtapeSuite, rendezVousReserve?: boolean): void {
  majSuite(uid, (s) => ({ ...s, etape, rendezVousReserve: rendezVousReserve ?? s.rendezVousReserve }));
}

export function terminerSuite(uid: string): void {
  suites.effacer(uid);
}

/** Suite en cours pour ce compte (temps réel), ou `null`. */
export function useSuitePreDemande(uid: string | null): SuitePreDemande | null {
  const lire = useCallback(() => (uid ? (suites.lire(uid) ?? null) : null), [uid]);
  return useSyncExternalStore(suites.abonner, lire, () => null);
}
