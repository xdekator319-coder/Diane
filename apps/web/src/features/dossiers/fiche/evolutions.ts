'use client';

/**
 * « Dernières évolutions » de la synthèse : quelques éléments récents de chaque source LISIBLE par
 * l'utilisateur (requêtes conformes à `firebase/REQUETES.md`, index existants), fusionnés par date.
 * Aucune requête n'est lancée pour une source non permise.
 */
import {
  LIBELLES_CATEGORIE_DOCUMENT,
  LIBELLES_MODALITE_NOTE,
  LIBELLES_MODE_CONSENTEMENT,
  LIBELLES_STATUT_DOCUMENT,
  LIBELLES_STATUT_ORIENTATION,
  LIBELLES_STATUT_RDV,
  LIBELLES_TYPE_EVALUATION,
  type DossierAvecId,
} from '@diane/shared';
import { limit, orderBy, query, Timestamp, where } from 'firebase/firestore';
import { useMemo, useState } from 'react';

import { refs, useCollection } from '@/lib/firestore';

import type { DroitsFiche } from './droits';
import { ms } from './logique';

export type SourceEvolution =
  'note' | 'evaluation' | 'consentement' | 'document' | 'orientation' | 'rendezVous';

export interface ElementEvolution {
  cle: string;
  source: SourceEvolution;
  titre: string;
  detail?: string;
  /** Millisecondes ; 0 pour une écriture locale pas encore horodatée par le serveur. */
  dateMs: number;
  onglet: string;
}

const PAR_SOURCE = 4;

/** Extrait court d'un texte (aperçu d'une note). */
function extrait(texte: string, max = 140): string {
  const t = texte.replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

export function useEvolutions(dossier: DossierAvecId, droits: DroitsFiche) {
  const id = dossier.id;
  // Borne « à venir » fixée au montage : une valeur changeant à chaque rendu relancerait l'abonnement.
  const [maintenant] = useState(() => Timestamp.now());

  const qNotes = useMemo(
    () =>
      droits.lireNotesEquipe
        ? query(
            refs.notes(id),
            where('confidentialite', '==', 'equipe'),
            orderBy('date', 'desc'),
            limit(PAR_SOURCE),
          )
        : null,
    [droits.lireNotesEquipe, id],
  );
  const qEvaluations = useMemo(
    () =>
      droits.lireSensible ? query(refs.evaluations(id), orderBy('date', 'desc'), limit(PAR_SOURCE)) : null,
    [droits.lireSensible, id],
  );
  const qConsentements = useMemo(
    () => query(refs.consentements(id), orderBy('date', 'desc'), limit(PAR_SOURCE)),
    [id],
  );
  const qDocuments = useMemo(() => {
    if (droits.lireDocumentsSensibles)
      return query(refs.documents(id), orderBy('creeLe', 'desc'), limit(PAR_SOURCE));
    if (droits.lireDocumentsAdministratifs) {
      return query(
        refs.documents(id),
        where('sensibilite', '==', 'administratif'),
        orderBy('creeLe', 'desc'),
        limit(PAR_SOURCE),
      );
    }
    return null;
  }, [droits.lireDocumentsSensibles, droits.lireDocumentsAdministratifs, id]);
  const qOrientations = useMemo(
    () =>
      droits.lireOrientations
        ? query(refs.orientations(id), orderBy('dateEnvoi', 'desc'), limit(PAR_SOURCE))
        : null,
    [droits.lireOrientations, id],
  );
  const qRendezVous = useMemo(
    () =>
      droits.lireAgenda
        ? query(
            refs.rendezVous(),
            where('dossierId', '==', id),
            where('debut', '>=', maintenant),
            orderBy('debut'),
            limit(3),
          )
        : null,
    [droits.lireAgenda, id, maintenant],
  );

  const notes = useCollection(qNotes);
  const evaluations = useCollection(qEvaluations);
  const consentements = useCollection(qConsentements);
  const documents = useCollection(qDocuments);
  const orientations = useCollection(qOrientations);
  const rendezVous = useCollection(qRendezVous);

  const recents = useMemo(() => {
    const elements: ElementEvolution[] = [
      ...notes.donnees.map((n) => ({
        cle: `note-${n.id}`,
        source: 'note' as const,
        titre: `Note — ${LIBELLES_MODALITE_NOTE[n.modalite]}${n.auteurNom ? `, ${n.auteurNom}` : ''}`,
        detail: extrait(n.contenu),
        dateMs: ms(n.date),
        onglet: 'notes',
      })),
      ...evaluations.donnees.map((e) => ({
        cle: `evaluation-${e.id}`,
        source: 'evaluation' as const,
        titre: `Évaluation — ${LIBELLES_TYPE_EVALUATION[e.type]}${e.valide ? ' (validée)' : ''}`,
        dateMs: ms(e.date),
        onglet: 'evaluations',
      })),
      ...consentements.donnees.map((c) => ({
        cle: `consentement-${c.id}`,
        source: 'consentement' as const,
        titre: c.revocation ? 'Consentement retiré' : 'Consentement recueilli',
        detail: LIBELLES_MODE_CONSENTEMENT[c.mode],
        dateMs: c.revocation ? ms(c.revocation.date) || ms(c.date) : ms(c.date),
        onglet: 'consentement',
      })),
      ...documents.donnees.map((d) => ({
        cle: `document-${d.id}`,
        source: 'document' as const,
        titre: `Document — ${d.nom}`,
        detail: `${LIBELLES_CATEGORIE_DOCUMENT[d.categorie]} · ${LIBELLES_STATUT_DOCUMENT[d.statut]}`,
        dateMs: ms(d.creeLe),
        onglet: 'documents',
      })),
      ...orientations.donnees.map((o) => ({
        cle: `orientation-${o.id}`,
        source: 'orientation' as const,
        titre: `Orientation — ${o.partenaireNom}`,
        detail: LIBELLES_STATUT_ORIENTATION[o.statut],
        dateMs: ms(o.dateEnvoi),
        onglet: 'orientations',
      })),
    ];
    // Écritures locales sans horodatage serveur : affichées en tête.
    const rang = (e: ElementEvolution) => e.dateMs || Number.POSITIVE_INFINITY;
    return elements.sort((a, b) => rang(b) - rang(a) || 0).slice(0, 8);
  }, [notes.donnees, evaluations.donnees, consentements.donnees, documents.donnees, orientations.donnees]);

  const aVenir = useMemo<ElementEvolution[]>(
    () =>
      rendezVous.donnees.map((r) => ({
        cle: `rdv-${r.id}`,
        source: 'rendezVous',
        titre: r.titre,
        detail: LIBELLES_STATUT_RDV[r.statut],
        dateMs: ms(r.debut),
        onglet: 'rendez-vous',
      })),
    [rendezVous.donnees],
  );

  const sources = [notes, evaluations, consentements, documents, orientations];
  const chargement = sources.some((e) => e.chargement);
  // Q-32 : un échec de lecture n'est jamais présenté comme « aucune activité ».
  const erreur = sources.find((e) => e.erreur)?.erreur ?? null;
  return {
    recents,
    aVenir,
    chargement,
    erreur,
    chargementAVenir: rendezVous.chargement,
    erreurAVenir: rendezVous.erreur,
  };
}
