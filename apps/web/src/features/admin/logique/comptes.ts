/**
 * Logique pure de la gestion des comptes : filtres de la liste et garde-fous d'interface
 * (l'API applique les mêmes refus : apps/api/src/routes/admin-utilisateurs.ts).
 */
import {
  estPersonnel,
  normaliser,
  ROLES_PERSONNEL,
  type AvecId,
  type Role,
  type RolePersonnel,
  type Utilisateur,
} from '@diane/shared';

export type FiltreRole = 'tous' | Role;
export type FiltreEtat = 'tous' | 'actifs' | 'inactifs';

export interface FiltresComptes {
  role: FiltreRole;
  etat: FiltreEtat;
  recherche: string;
}

/** Nom affiché « Prénom Nom ». */
export function nomCompte(u: Pick<Utilisateur, 'prenom' | 'nom'>): string {
  return `${u.prenom} ${u.nom}`.trim();
}

/** Applique les filtres de rôle, d'état et la recherche (insensible aux accents et à la casse). */
export function filtrerComptes<T extends Pick<Utilisateur, 'prenom' | 'nom' | 'courriel' | 'role' | 'actif'>>(
  comptes: readonly T[],
  filtres: FiltresComptes,
): T[] {
  const terme = normaliser(filtres.recherche);
  return comptes
    .filter((u) => filtres.role === 'tous' || u.role === filtres.role)
    .filter((u) => filtres.etat === 'tous' || (filtres.etat === 'actifs' ? u.actif : !u.actif))
    .filter((u) => !terme || normaliser(`${u.prenom} ${u.nom} ${u.courriel}`).includes(terme))
    .sort((a, b) => nomCompte(a).localeCompare(nomCompte(b), 'fr-CA'));
}

/** Nombre de super administrateurs actifs. */
export function compterSuperadminsActifs(comptes: readonly Pick<Utilisateur, 'role' | 'actif'>[]): number {
  return comptes.filter((u) => u.role === 'superadmin' && u.actif).length;
}

/** Ce que l'interface autorise sur un compte donné. */
export interface RestrictionsCompte {
  /** Le rôle peut être changé. */
  roleModifiable: boolean;
  /** Le compte peut être désactivé (s'il est actif). */
  desactivable: boolean;
  /** Rôles proposés (un compte du personnel reste du personnel, un compte bénéficiaire reste bénéficiaire). */
  rolesProposes: readonly RolePersonnel[];
  /** Explication affichée quand une action est bloquée. */
  raison: string | null;
}

/**
 * Garde-fous : on ne se rétrograde pas soi-même, on ne se désactive pas soi-même, et on ne retire
 * ni ne désactive le dernier super administrateur actif.
 */
export function restrictionsCompte(
  acteurUid: string,
  cible: AvecId<Pick<Utilisateur, 'role' | 'actif'>>,
  superadminsActifs: number,
): RestrictionsCompte {
  if (!estPersonnel(cible.role)) {
    return {
      roleModifiable: false,
      desactivable: true,
      rolesProposes: [],
      raison: 'Un compte de personne accompagnée ne peut pas devenir un compte du personnel.',
    };
  }
  if (cible.id === acteurUid) {
    return {
      roleModifiable: false,
      desactivable: false,
      rolesProposes: ROLES_PERSONNEL,
      raison:
        'Vous ne pouvez ni modifier votre propre rôle ni désactiver votre propre compte. Demandez-le à un·e autre super administrateur·rice.',
    };
  }
  if (cible.role === 'superadmin' && cible.actif && superadminsActifs <= 1) {
    return {
      roleModifiable: false,
      desactivable: false,
      rolesProposes: ROLES_PERSONNEL,
      raison:
        'C’est le dernier super administrateur actif : son rôle ne peut pas être retiré et son compte ne peut pas être désactivé.',
    };
  }
  return { roleModifiable: true, desactivable: true, rolesProposes: ROLES_PERSONNEL, raison: null };
}
