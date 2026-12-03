'use client';

import { limit, orderBy, query, where, type QueryConstraint } from 'firebase/firestore';
import { useMemo } from 'react';

import { useAuth } from '@/lib/auth';
import { refs, useCollection } from '@/lib/firestore';

import {
  filtrerLocalement,
  peutChargerPlus,
  planRequete,
  trierDossiers,
  type DossierListe,
  type FiltresListe,
  type TriListe,
} from './planRequete';

/**
 * Liste paginée des dossiers (« charger plus » = limite augmentée) selon le plan autorisé pour le rôle.
 * `limite` = nombre de dossiers demandés au serveur.
 */
export function useListeDossiers(filtres: FiltresListe, tri: TriListe, limite: number) {
  const { acteur, config, peut } = useAuth();
  const uid = acteur?.uid ?? null;
  const autorise = peut('dossier.lireBase');
  const restreintEquipe = acteur?.role === 'intervenant' && !config.securite.partageEquipeBase;

  const plan = useMemo(
    () => (uid ? planRequete(filtres, { uid, restreintEquipe }) : null),
    [filtres, uid, restreintEquipe],
  );

  const requete = useMemo(() => {
    if (!plan || !autorise) return null;
    const contraintes: QueryConstraint[] = [];
    if (plan.contient) contraintes.push(where(plan.contient.champ, 'array-contains', plan.contient.valeur));
    for (const e of plan.egalites) contraintes.push(where(e.champ, '==', e.valeur));
    if (plan.triServeur) contraintes.push(orderBy('modifieLe', 'desc'));
    contraintes.push(limit(limite));
    return query(refs.dossiers(), ...contraintes);
  }, [plan, autorise, limite]);

  const etat = useCollection(requete);
  const dossiers = useMemo<DossierListe[]>(
    () => (plan ? trierDossiers(filtrerLocalement(etat.donnees, plan.local), tri) : []),
    [etat.donnees, plan, tri],
  );

  return {
    dossiers,
    autorise,
    restreintEquipe,
    chargement: etat.chargement,
    erreur: etat.erreur,
    depuisCache: etat.depuisCache,
    ecrituresEnAttente: etat.ecrituresEnAttente,
    /** Nombre reçu du serveur (avant filtres locaux). */
    recus: etat.donnees.length,
    plusDisponible: peutChargerPlus(etat.donnees.length, limite),
    /** Des dossiers reçus ont été écartés par les filtres appliqués localement. */
    filtresLocaux: dossiers.length < etat.donnees.length,
  };
}
