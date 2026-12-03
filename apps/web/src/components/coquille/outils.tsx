'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useMemo, useRef } from 'react';

import { useAuth } from '@/lib/auth/AuthProvider';
import { cheminSous } from '@/lib/auth/redirections';
import { demarrerFileTeleversement } from '@/lib/hors-ligne/file-televersement';
import type { ContexteNavigation } from '@/lib/navigation';

/** Contexte de navigation (droits) de l'utilisateur courant, ou `null` avant la session. */
export function useContexteNavigation(): ContexteNavigation | null {
  const { acteur, peut, config, profil } = useAuth();
  return useMemo(
    () =>
      acteur
        ? { role: acteur.role, peut, portail: config.portail, dossierId: profil?.dossierId ?? null }
        : null,
    [acteur, peut, config.portail, profil?.dossierId],
  );
}

/** Vrai si `href` correspond à la page courante (pour `aria-current="page"`). */
export function useEstActif() {
  const pathname = usePathname();
  return (href: string, exact = false) =>
    exact ? cheminSous(pathname, href) && cheminSous(href, pathname) : cheminSous(pathname, href);
}

/**
 * Après une navigation côté client, place le focus sur le titre de la page (`#titre-page`) ou, à
 * défaut, sur le contenu principal — les lecteurs d'écran annoncent ainsi la nouvelle page (WCAG 2.4.3).
 */
export function FocusApresNavigation() {
  const pathname = usePathname();
  const premier = useRef(true);
  useEffect(() => {
    if (premier.current) {
      premier.current = false;
      return;
    }
    const t = setTimeout(() => {
      const cible =
        document.getElementById('titre-page') ??
        (document.getElementById('contenu-principal') as HTMLElement | null);
      cible?.focus({ preventScroll: false });
    }, 50);
    return () => clearTimeout(t);
  }, [pathname]);
  return null;
}

/** Démarre la file de téléversement hors-ligne une fois la session prête. */
export function DemarrageFileTeleversement() {
  const { statut } = useAuth();
  useEffect(() => {
    if (statut === 'pret') void demarrerFileTeleversement();
  }, [statut]);
  return null;
}
