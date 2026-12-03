'use client';

/**
 * Abonnement temps réel aux notes d'un dossier, conforme au contrat de requêtes :
 * une requête `libre` (superadmin, admin notes == 3), sinon DEUX requêtes distinctes
 * (`equipe` ; `confidentielle` + `cercle array-contains uid`), la seconde seulement si le rôle y a droit.
 *
 * Contrairement à `useCollection`, ce hook expose l'état de synchronisation PAR NOTE
 * (`metadata.hasPendingWrites` de chaque document) pour signaler « en attente de synchronisation ».
 */
import type { Note } from '@diane/shared';
import { onSnapshot, orderBy, query, where, type Query } from 'firebase/firestore';
import { useEffect, useMemo, useState } from 'react';

import { refs } from '@/lib/firestore';
import { traduireErreurFirestore, type ErreurDonnees } from '@/lib/firestore/erreurs';
import { signalerEcrituresEnAttente } from '@/lib/hors-ligne';

import { fusionnerNotes, type LectureNotes, type NoteAvecId } from './logique';

interface ResultatRequete {
  notes: NoteAvecId[];
  enAttente: ReadonlySet<string>;
  erreur: ErreurDonnees | null;
}

export interface EtatNotesDossier {
  notes: NoteAvecId[];
  /** Identifiants des notes dont l'écriture locale n'est pas encore confirmée par le serveur. */
  enAttente: ReadonlySet<string>;
  chargement: boolean;
  /** Première erreur rencontrée (les résultats des autres requêtes restent affichés). */
  erreur: ErreurDonnees | null;
  /** Toutes les requêtes ont été refusées. */
  accesRefuse: boolean;
}

const AUCUNE_ATTENTE: ReadonlySet<string> = new Set();

export function useNotesDossier(
  dossierId: string,
  uid: string | null,
  lecture: LectureNotes,
): EtatNotesDossier {
  const { libre, equipe, confidentielles } = lecture;
  const requetes = useMemo(() => {
    if (!uid) return [];
    const col = refs.notes(dossierId);
    const liste: Query<NoteAvecId, Note>[] = [];
    if (libre) {
      liste.push(query(col, orderBy('date', 'desc')));
    } else {
      if (equipe) liste.push(query(col, where('confidentialite', '==', 'equipe'), orderBy('date', 'desc')));
      if (confidentielles) {
        liste.push(
          query(
            col,
            where('confidentialite', '==', 'confidentielle'),
            where('cercle', 'array-contains', uid),
            orderBy('date', 'desc'),
          ),
        );
      }
    }
    return liste;
  }, [dossierId, uid, libre, equipe, confidentielles]);

  const [etat, setEtat] = useState<{
    pour: Query<NoteAvecId, Note>[];
    resultats: (ResultatRequete | null)[];
  } | null>(null);

  useEffect(() => {
    if (requetes.length === 0) return;
    const desabonnements = requetes.map((requete, index) =>
      onSnapshot(
        requete,
        { includeMetadataChanges: true },
        (instantane) => {
          if (instantane.metadata.hasPendingWrites) signalerEcrituresEnAttente();
          const enAttente = new Set<string>();
          for (const d of instantane.docs) if (d.metadata.hasPendingWrites) enAttente.add(d.id);
          const resultat: ResultatRequete = {
            notes: instantane.docs.map((d) => d.data()),
            enAttente,
            erreur: null,
          };
          setEtat((precedent) => remplacer(precedent, requetes, index, resultat));
        },
        (e) => {
          const resultat: ResultatRequete = {
            notes: [],
            enAttente: AUCUNE_ATTENTE,
            erreur: traduireErreurFirestore(e),
          };
          setEtat((precedent) => remplacer(precedent, requetes, index, resultat));
        },
      ),
    );
    return () => desabonnements.forEach((d) => d());
  }, [requetes]);

  return useMemo(() => {
    if (requetes.length === 0) {
      return { notes: [], enAttente: AUCUNE_ATTENTE, chargement: false, erreur: null, accesRefuse: false };
    }
    const resultats = etat && etat.pour === requetes ? etat.resultats : [];
    const recus = resultats.filter((r): r is ResultatRequete => r !== null);
    const erreurs = recus.map((r) => r.erreur).filter((e): e is ErreurDonnees => e !== null);
    const enAttente = new Set<string>();
    for (const r of recus) for (const id of r.enAttente) enAttente.add(id);
    return {
      notes: fusionnerNotes(recus.map((r) => r.notes)),
      enAttente,
      chargement: recus.length < requetes.length,
      erreur: erreurs[0] ?? null,
      accesRefuse:
        recus.length === requetes.length &&
        erreurs.length === requetes.length &&
        erreurs.every((e) => e.code === 'acces_refuse'),
    };
  }, [etat, requetes]);
}

function remplacer(
  precedent: { pour: Query<NoteAvecId, Note>[]; resultats: (ResultatRequete | null)[] } | null,
  requetes: Query<NoteAvecId, Note>[],
  index: number,
  resultat: ResultatRequete,
) {
  const resultats: (ResultatRequete | null)[] =
    precedent && precedent.pour === requetes ? [...precedent.resultats] : requetes.map(() => null);
  resultats[index] = resultat;
  return { pour: requetes, resultats };
}
