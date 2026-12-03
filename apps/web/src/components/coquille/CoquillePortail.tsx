'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';

import { InstallerPwa } from '@/components/commun/InstallerPwa';
import { ClocheNotifications } from '@/components/coquille/ClocheNotifications';
import { MenuUtilisateur } from '@/components/coquille/MenuUtilisateur';
import {
  DemarrageFileTeleversement,
  FocusApresNavigation,
  useContexteNavigation,
  useEstActif,
} from '@/components/coquille/outils';
import { BulleAri } from '@/features/ari';
import { useAuth } from '@/lib/auth/AuthProvider';
import { VerrouillageInactivite } from '@/lib/auth/VerrouillageInactivite';
import { IndicateurSynchronisation } from '@/lib/hors-ligne/IndicateurSynchronisation';
import { entreesMobile, entreesVisibles, ROUTES_PORTAIL } from '@/lib/navigation';
import { cn } from '@/lib/utils';

/**
 * Coquille du portail bénéficiaire : en-tête simple, navigation selon les modules actifs de
 * `config/portail` (onglets sur bureau, barre basse sur mobile).
 */
export function CoquillePortail({ children }: { children: ReactNode }) {
  const ctx = useContexteNavigation();
  const { config } = useAuth();
  const estActif = useEstActif();
  const entrees = ctx ? entreesVisibles(ROUTES_PORTAIL, 'principal', ctx) : [];
  const mobile = ctx ? entreesMobile(ROUTES_PORTAIL, ctx, 5) : [];

  return (
    <div className="flex min-h-full flex-1 flex-col">
      <header className="bg-background sticky top-0 z-30 border-b">
        <div className="mx-auto flex h-14 max-w-5xl items-center gap-2 px-4">
          <Link href="/portail/" className="flex min-h-11 items-center gap-2 font-semibold">
            {/* eslint-disable-next-line @next/next/no-img-element -- export statique, icône locale */}
            <img src="/icons/icon.svg" alt="" className="size-6" />
            <span className="truncate">{config.organisme.nom}</span>
          </Link>
          <div className="ml-auto flex items-center gap-1">
            <InstallerPwa className="hidden sm:inline-flex" />
            <IndicateurSynchronisation />
            <ClocheNotifications href="/portail/notifications/" />
            <MenuUtilisateur lienProfil="/portail/profil/" />
          </div>
        </div>
        <nav aria-label="Navigation du portail" className="mx-auto hidden max-w-5xl px-4 md:block">
          <ul className="flex gap-1">
            {entrees.map((e) => {
              const actif = estActif(e.href, e.href === '/portail/');
              return (
                <li key={e.href}>
                  <Link
                    href={e.href}
                    aria-current={actif ? 'page' : undefined}
                    className={cn(
                      'inline-flex min-h-10 items-center border-b-2 px-3 text-sm',
                      actif
                        ? 'border-primary text-foreground font-medium'
                        : 'text-muted-foreground border-transparent hover:text-foreground',
                    )}
                  >
                    {e.libelle}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      </header>
      <main
        id="contenu-principal"
        tabIndex={-1}
        className="mx-auto w-full max-w-5xl flex-1 p-4 pb-24 outline-none md:p-6"
      >
        {children}
      </main>
      {mobile.length > 1 && (
        <nav
          aria-label="Navigation rapide"
          className="bg-background fixed inset-x-0 bottom-0 z-40 border-t pb-[env(safe-area-inset-bottom)] md:hidden"
        >
          <ul className="grid" style={{ gridTemplateColumns: `repeat(${mobile.length}, minmax(0, 1fr))` }}>
            {mobile.map((e) => {
              const actif = estActif(e.href, e.href === '/portail/');
              const Icone = e.icone;
              return (
                <li key={e.href}>
                  <Link
                    href={e.href}
                    aria-current={actif ? 'page' : undefined}
                    className={cn(
                      'flex min-h-14 flex-col items-center justify-center gap-0.5 px-1 text-[0.7rem]',
                      actif ? 'text-primary font-semibold' : 'text-muted-foreground',
                    )}
                  >
                    <Icone aria-hidden className="size-5" />
                    <span className="max-w-full truncate">{e.libelle}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      )}
      <BulleAri />
      <VerrouillageInactivite />
      <DemarrageFileTeleversement />
      <FocusApresNavigation />
    </div>
  );
}
