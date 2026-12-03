/**
 * Lectures ponctuelles pour la pseudonymisation, faites **au clic seulement** (jamais au rendu, donc jamais quand
 * Ari est coupée) et **seulement si `peut()` les autorise** : foyer et contacts du dossier (noms, téléphones,
 * courriels à masquer), référent·e (nom à remplacer par un jeton). En cas d'échec d'une lecture autorisée, la
 * préparation échoue (on n'envoie pas un texte dont les noms n'auraient pas pu être masqués).
 */
import type { DossierAvecId } from '@diane/shared';
import { getDoc, getDocs, query } from 'firebase/firestore';

import { refs } from '@/lib/firestore';

import type { PersonnesDossier } from './logique';

export interface OptionsPersonnes {
  /** `peut('dossier.lireBase', { dossier })`. */
  lireBase: boolean;
  /** Membres du personnel déjà connus sans lecture (ex. profil de l'utilisateur courant). */
  personnel?: readonly { prenom: string; nom: string }[];
}

export async function chargerPersonnesDossier(
  dossier: DossierAvecId,
  o: OptionsPersonnes,
): Promise<PersonnesDossier> {
  const base: PersonnesDossier = {
    identite: dossier.identite,
    coordonnees: dossier.coordonnees,
    personnel: [...(o.personnel ?? [])],
  };
  if (!o.lireBase) return base;
  const [foyer, contacts, referent] = await Promise.all([
    getDocs(query(refs.foyer(dossier.id))),
    getDocs(query(refs.contacts(dossier.id))),
    dossier.referentId
      ? getDoc(refs.membreEquipe(dossier.referentId)).catch(() => null)
      : Promise.resolve(null),
  ]);
  const r = referent?.exists() ? referent.data() : null;
  return {
    ...base,
    foyer: foyer.docs.map((d) => d.data()),
    contacts: contacts.docs.map((d) => d.data()),
    personnel: [...(base.personnel ?? []), ...(r ? [{ prenom: r.prenom, nom: r.nom }] : [])],
  };
}
