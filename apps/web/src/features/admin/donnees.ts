/**
 * Accès aux données du module d'administration.
 *
 * Toutes les MUTATIONS passent par l'API (`/api/admin/*`), qui contrôle les droits et journalise côté
 * serveur : aucune écriture client dans `utilisateurs`, `equipe` ou `config/*` (firebase/REQUETES.md).
 * Les lectures du journal d'audit sont paginées par curseur (getDocs) avec les seules formes indexées.
 */
import {
  reponseConfigSchema,
  reponseCreerUtilisateurSchema,
  reponseLienMotDePasseSchema,
  reponseModifierUtilisateurSchema,
  reponseReinitialiserMfaSchema,
  reponseStatutAriSchema,
  requeteCreerUtilisateurSchema,
  requeteModifierUtilisateurSchema,
  type AvecId,
  type EntreeAudit,
  type NomConfig,
  type ReponseCreerUtilisateur,
  type ReponseLienMotDePasse,
  type ReponseStatutAri,
  type RequeteCreerUtilisateur,
  type RequeteModifierUtilisateur,
} from '@diane/shared';
import {
  getDocs,
  limit,
  orderBy,
  query,
  startAfter,
  Timestamp,
  where,
  type QueryConstraint,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';

import { appelApi, ErreurApi } from '@/lib/api';
import { refs } from '@/lib/firestore';

import type { RequeteAudit } from './logique/audit';

/** Message affichable d'une erreur d'appel (message français de l'API, sinon message générique). */
export function messageErreur(e: unknown, defaut = 'L’opération a échoué. Réessayez.'): string {
  return e instanceof ErreurApi ? e.message : defaut;
}

// ---------------------------------------------------------------------------
// Comptes (superadmin)
// ---------------------------------------------------------------------------

/** POST /api/admin/utilisateurs */
export function creerCompte(corps: RequeteCreerUtilisateur): Promise<ReponseCreerUtilisateur> {
  return appelApi('POST', '/admin/utilisateurs', {
    corps: requeteCreerUtilisateurSchema.parse(corps),
    schema: reponseCreerUtilisateurSchema,
  });
}

/** PATCH /api/admin/utilisateurs/:uid */
export async function modifierCompte(uid: string, corps: RequeteModifierUtilisateur): Promise<void> {
  await appelApi('PATCH', `/admin/utilisateurs/${encodeURIComponent(uid)}`, {
    corps: requeteModifierUtilisateurSchema.parse(corps),
    schema: reponseModifierUtilisateurSchema,
  });
}

/** POST /api/admin/utilisateurs/:uid/reinitialiser-mfa */
export async function reinitialiserMfa(uid: string): Promise<void> {
  await appelApi('POST', `/admin/utilisateurs/${encodeURIComponent(uid)}/reinitialiser-mfa`, {
    corps: {},
    schema: reponseReinitialiserMfaSchema,
  });
}

/** POST /api/admin/utilisateurs/:uid/lien-mot-de-passe */
export function genererLienMotDePasse(uid: string): Promise<ReponseLienMotDePasse> {
  return appelApi('POST', `/admin/utilisateurs/${encodeURIComponent(uid)}/lien-mot-de-passe`, {
    corps: { envoyerCourriel: true },
    schema: reponseLienMotDePasseSchema,
  });
}

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

/** PUT /api/admin/config/:nom (le corps est validé par l'appelant avec le schéma de saisie partagé). */
export async function enregistrerConfig(nom: NomConfig, corps: unknown): Promise<void> {
  await appelApi('PUT', `/admin/config/${nom}`, { corps, schema: reponseConfigSchema });
}

/** GET /api/ari/statut */
export function lireStatutAri(signal?: AbortSignal): Promise<ReponseStatutAri> {
  return appelApi('GET', '/ari/statut', { schema: reponseStatutAriSchema, signal });
}

// ---------------------------------------------------------------------------
// Journal d'audit (lecture superadmin)
// ---------------------------------------------------------------------------

export interface PageAudit {
  entrees: AvecId<EntreeAudit>[];
  /** Curseur de la page suivante (dernier document lu). */
  curseur: QueryDocumentSnapshot<AvecId<EntreeAudit>, EntreeAudit> | null;
  /** Il n'y a plus d'entrée après celle-ci. */
  fin: boolean;
}

/** Lit une page du journal pour une requête indexée (voir `construireRequeteAudit`). */
export async function chargerPageAudit(
  requete: RequeteAudit,
  apres: PageAudit['curseur'],
  taille: number,
): Promise<PageAudit> {
  const contraintes: QueryConstraint[] = [];
  if (requete.egalite) contraintes.push(where(requete.egalite.champ, '==', requete.egalite.valeur));
  if (requete.depuis) contraintes.push(where('date', '>=', Timestamp.fromDate(requete.depuis)));
  if (requete.avant) contraintes.push(where('date', '<', Timestamp.fromDate(requete.avant)));
  contraintes.push(orderBy(requete.tri.champ, requete.tri.ordre));
  if (apres) contraintes.push(startAfter(apres));
  contraintes.push(limit(taille));
  const instantane = await getDocs(query(refs.audit(), ...contraintes));
  const docs = instantane.docs;
  return {
    entrees: docs.map((d) => d.data()),
    curseur: docs.at(-1) ?? apres,
    fin: docs.length < taille,
  };
}

/** Identifiant du dossier portant ce numéro (lecture superadmin), ou `null`. */
export async function trouverDossierParNumero(numero: string): Promise<string | null> {
  const instantane = await getDocs(query(refs.dossiers(), where('numero', '==', numero), limit(1)));
  return instantane.docs[0]?.id ?? null;
}
