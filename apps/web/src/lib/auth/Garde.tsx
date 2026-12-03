'use client';

import type { Capacite, ContextePermission, Role } from '@diane/shared';
import type { ReactNode } from 'react';

import { useAuth } from '@/lib/auth/AuthProvider';

export interface GardeProps {
  /** Capacité exigée (évaluée avec `contexte` et la configuration courante). */
  capacite?: Capacite;
  contexte?: ContextePermission;
  /** Rôle(s) exigé(s), en plus de la capacité éventuelle. */
  role?: Role | readonly Role[];
  /** Rendu si refusé (défaut : rien). Ex. `<AccesRefuse />` pour une page, rien pour un bouton. */
  repli?: ReactNode;
  children: ReactNode;
}

/**
 * Affiche `children` seulement si l'utilisateur a la capacité (et/ou le rôle) demandés.
 * L'UI n'est pas une frontière de sécurité : les règles Firestore et l'API revérifient toujours.
 * ```tsx
 * <Garde capacite="note.ecrire" contexte={{ dossier }}><Button>Nouvelle note</Button></Garde>
 * <Garde capacite="stats.export" repli={<AccesRefuse />}>…</Garde>
 * ```
 */
export function Garde({ capacite, contexte, role, repli = null, children }: GardeProps) {
  const { acteur, peut } = useAuth();
  if (!acteur) return <>{repli}</>;
  if (role) {
    const roles: readonly Role[] = typeof role === 'string' ? [role] : role;
    if (!roles.includes(acteur.role)) return <>{repli}</>;
  }
  if (capacite && !peut(capacite, contexte)) return <>{repli}</>;
  return <>{children}</>;
}
