/**
 * Acteur authentifié : `Acteur` du moteur de permissions partagé, enrichi du profil `utilisateurs/{uid}`.
 */
import {
  DOMAINES,
  estCompteAutoInscrit,
  permissionsSchema,
  ROLES,
  type Acteur,
  type Domaine,
  type Permissions,
  type Role,
} from '@diane/shared';

import type { DocFs } from './firestore';

export interface ActeurApi extends Acteur {
  role: Role;
  courriel: string;
  nom: string;
  prenom: string;
  permissions: Permissions | null;
  poles: Domaine[];
  /** Dossier du bénéficiaire (rôle `beneficiaire`). */
  dossierId: string | null;
  /** Rôle porté par le custom claim du jeton. */
  claimRole: string | null;
  /** La session courante a été validée par TOTP. */
  mfaVerifiee: boolean;
  /** `updateTime` du document `utilisateurs/{uid}` (précondition d'écriture optimiste). */
  majProfil: string;
  /** Profil créé par l'inscription en ligne (`origine: 'auto_inscription'`, `estCompteAutoInscrit`). */
  autoInscrit: boolean;
}

/** Construit l'acteur depuis le document `utilisateurs/{uid}` (valeurs hostiles neutralisées). */
export function acteurDepuisDoc(
  uid: string,
  doc: DocFs,
  jeton: { role: string | null; secondFacteur: string | null },
): ActeurApi {
  const d = doc.donnees;
  const role = (ROLES as readonly string[]).includes(d.role as string) ? (d.role as Role) : null;
  const perm = permissionsSchema.safeParse(d.permissions);
  const poles = Array.isArray(d.poles)
    ? (d.poles.filter((p) => (DOMAINES as readonly unknown[]).includes(p)) as Domaine[])
    : [];
  return {
    uid,
    // Rôle inconnu → bénéficiaire inactif : aucune capacité.
    role: role ?? 'beneficiaire',
    actif: role !== null && d.actif === true,
    courriel: typeof d.courriel === 'string' ? d.courriel : '',
    nom: typeof d.nom === 'string' ? d.nom : '',
    prenom: typeof d.prenom === 'string' ? d.prenom : '',
    permissions: perm.success ? perm.data : null,
    poles,
    dossierId: typeof d.dossierId === 'string' && d.dossierId ? d.dossierId : null,
    claimRole: jeton.role,
    mfaVerifiee: jeton.secondFacteur === 'totp',
    majProfil: doc.majLe,
    autoInscrit: estCompteAutoInscrit(d),
  };
}

/**
 * Adresse courriel comparable : espaces retirés, minuscules. Les profils bénéficiaires stockent leur courriel
 * sous cette forme (R-02) ; les règles Firestore comparent avec `.lower()`.
 */
export const normaliserCourriel = (v: unknown): string =>
  typeof v === 'string' ? v.replace(/\s+/g, '').toLowerCase() : '';

export const nomActeur = (a: Pick<ActeurApi, 'prenom' | 'nom'>): string => `${a.prenom} ${a.nom}`.trim();
