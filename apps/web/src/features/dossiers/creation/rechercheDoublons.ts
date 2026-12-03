'use client';

import type { AvecId, Dossier, EntreeDoublon } from '@diane/shared';
import { getDocs, getDocsFromCache, limit, query, where, type Query } from 'firebase/firestore';

import { refs } from '@/lib/firestore';
import { estEnLigne } from '@/lib/hors-ligne';

import { correspondancesDoublons, criteresDoublons, type CorrespondanceDoublon } from './doublons';

/** Taille maximale de chaque requête ciblée. */
const LIMITE_REQUETE = 50;
/** Taille maximale de la requête « mon équipe » (intervenant sans partage d'équipe). */
const LIMITE_EQUIPE = 300;

export interface ResultatVerificationDoublons {
  correspondances: CorrespondanceDoublon[];
  /** Vérification partielle : hors-ligne (cache local) ou une requête a échoué. */
  partielle: boolean;
  /** La vérification ne porte que sur les dossiers de l'équipe de l'utilisateur. */
  limiteeEquipe: boolean;
}

/**
 * Cherche les doublons potentiels d'une personne parmi les dossiers que l'utilisateur a le droit de lire.
 * `restreintEquipe` : intervenant sans `partageEquipeBase` — toute requête doit porter
 * `equipeIds array-contains uid` (une seule clause `array-contains` permise : comparaison locale).
 */
export async function verifierDoublons(
  candidat: EntreeDoublon,
  ctx: { uid: string; restreintEquipe: boolean },
): Promise<ResultatVerificationDoublons> {
  const col = refs.dossiers();
  const requetes: Query<AvecId<Dossier>, Dossier>[] = [];
  if (ctx.restreintEquipe) {
    requetes.push(query(col, where('equipeIds', 'array-contains', ctx.uid), limit(LIMITE_EQUIPE)));
  } else {
    const c = criteresDoublons(candidat);
    requetes.push(query(col, where('cleDoublon', '==', c.cle), limit(LIMITE_REQUETE)));
    for (const j of c.jetons) {
      requetes.push(query(col, where('recherche', 'array-contains', j), limit(LIMITE_REQUETE)));
    }
    if (c.courriel) {
      requetes.push(query(col, where('coordonnees.courriel', '==', c.courriel), limit(LIMITE_REQUETE)));
    }
  }

  const enLigne = estEnLigne();
  // Hors-ligne, `getDocs` attendrait le serveur : on interroge explicitement le cache local.
  const resultats = await Promise.allSettled(
    requetes.map((r) => (enLigne ? getDocs(r) : getDocsFromCache(r))),
  );
  const dossiers: AvecId<Dossier>[] = [];
  let echecs = 0;
  for (const r of resultats) {
    if (r.status === 'fulfilled') dossiers.push(...r.value.docs.map((d) => d.data()));
    else echecs++;
  }
  return {
    correspondances: correspondancesDoublons(candidat, dossiers),
    partielle: !enLigne || echecs > 0,
    limiteeEquipe: ctx.restreintEquipe,
  };
}
