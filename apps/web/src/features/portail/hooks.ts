'use client';

/**
 * Abonnements Firestore du portail. Chaque requête respecte exactement les filtres exigés par les
 * règles (sinon Firestore refuse la requête entière) et se coupe dès que le module concerné est fermé.
 */
import { estCompteAutoInscrit } from '@diane/shared';
import { limit, orderBy, query, Timestamp, where } from 'firebase/firestore';
import { useMemo, useState } from 'react';

import { useAuth } from '@/lib/auth';
import { refs, useCollection, useDocument } from '@/lib/firestore';

import { DELAI_RESERVATION_HEURES } from './logique/rendezVous';

/** Compte, dossier lié et état des modules du portail. */
export function usePortail() {
  const { profil, utilisateurFirebase, config, peut } = useAuth();
  const uid = utilisateurFirebase?.uid ?? null;
  const dossierId = profil?.dossierId ?? null;
  const dossier = useDocument(useMemo(() => (dossierId ? refs.dossier(dossierId) : null), [dossierId]));
  const modules = config.portail.modules;
  return {
    uid,
    profil,
    dossierId,
    dossier,
    /**
     * Compte auto-inscrit (titulaire d'un pré-dossier, ou sans dossier) : ni message, ni notification, ni
     * entrée de journal écrits directement (règles) ; la messagerie s'ouvre avec le compte définitif.
     */
    autoInscrit: estCompteAutoInscrit(profil),
    modules,
    organisme: config.organisme,
    peut,
  };
}

/** Membre de l'équipe référent (seul le référent du dossier est lisible par la personne). */
export function useReferent(referentId: string | null | undefined) {
  return useDocument(useMemo(() => (referentId ? refs.membreEquipe(referentId) : null), [referentId]));
}

/** Rendez-vous visibles sur le portail. */
export function useRendezVousPortail(uid: string | null) {
  const requete = useMemo(
    () =>
      uid
        ? query(
            refs.rendezVous(),
            where('beneficiaireUid', '==', uid),
            where('visiblePortail', '==', true),
            orderBy('debut', 'asc'),
            limit(200),
          )
        : null,
    [uid],
  );
  return useCollection(requete);
}

/** Créneaux libres réservables (module « prise de rendez-vous »). */
export function useCreneauxLibres(actif: boolean) {
  // Borne fixée au montage : une requête stable (les créneaux trop proches sont filtrés à l'affichage).
  const [depuis] = useState(() => Timestamp.fromMillis(Date.now() + DELAI_RESERVATION_HEURES * 3_600_000));
  const requete = useMemo(
    () =>
      actif
        ? query(
            refs.creneaux(),
            where('statut', '==', 'libre'),
            where('debut', '>=', depuis),
            orderBy('debut', 'asc'),
            limit(150),
          )
        : null,
    [actif, depuis],
  );
  return useCollection(requete);
}

/** Pièces visibles sur le portail, les plus récentes d'abord. */
export function useDocumentsPortail(dossierId: string | null) {
  const requete = useMemo(
    () =>
      dossierId
        ? query(
            refs.documents(dossierId),
            where('visiblePortail', '==', true),
            orderBy('creeLe', 'desc'),
            limit(200),
          )
        : null,
    [dossierId],
  );
  return useCollection(requete);
}

/** Objectifs et étapes partagés (module « plan partagé »). */
export function usePlanPartage(dossierId: string | null, actif: boolean) {
  const id = actif ? dossierId : null;
  const objectifs = useCollection(
    useMemo(
      () =>
        id
          ? query(refs.objectifs(id), where('partageBeneficiaire', '==', true), orderBy('ordre', 'asc'))
          : null,
      [id],
    ),
  );
  const etapes = useCollection(
    useMemo(
      () =>
        id ? query(refs.etapes(id), where('partageBeneficiaire', '==', true), orderBy('ordre', 'asc')) : null,
      [id],
    ),
  );
  return { objectifs, etapes };
}

/** Consentements du dossier, le plus récent d'abord. */
export function useConsentements(dossierId: string | null) {
  return useCollection(
    useMemo(
      () => (dossierId ? query(refs.consentements(dossierId), orderBy('date', 'desc'), limit(20)) : null),
      [dossierId],
    ),
  );
}
