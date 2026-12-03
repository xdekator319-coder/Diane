'use client';

import { MenuIcon } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';

import { BoutonRechercheDossier } from '@/components/commun/RechercheDossier';
import { InstallerPwa } from '@/components/commun/InstallerPwa';
import { ClocheNotifications, useNotificationsNonLues } from '@/components/coquille/ClocheNotifications';
import { MenuUtilisateur } from '@/components/coquille/MenuUtilisateur';
import {
  DemarrageFileTeleversement,
  FocusApresNavigation,
  useContexteNavigation,
  useEstActif,
} from '@/components/coquille/outils';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
  useSidebar,
} from '@/components/ui/sidebar';
import { BulleAri } from '@/features/ari';
import { useAuth } from '@/lib/auth/AuthProvider';
import { VerrouillageInactivite } from '@/lib/auth/VerrouillageInactivite';
import { IndicateurSynchronisation } from '@/lib/hors-ligne/IndicateurSynchronisation';
import { entreesMobile, entreesVisibles, ROUTES_PERSONNEL, type EntreeRoute } from '@/lib/navigation';
import { cn } from '@/lib/utils';

function ElementMenu({ entree, badge }: { entree: EntreeRoute; badge?: number }) {
  const estActif = useEstActif();
  const { setOpenMobile } = useSidebar();
  const actif = estActif(entree.href);
  const Icone = entree.icone;
  return (
    <SidebarMenuItem>
      <SidebarMenuButton asChild isActive={actif} tooltip={entree.libelle} className="min-h-11 md:min-h-8">
        <Link
          href={entree.href}
          aria-current={actif ? 'page' : undefined}
          onClick={() => setOpenMobile(false)}
        >
          <Icone aria-hidden />
          <span>{entree.libelle}</span>
        </Link>
      </SidebarMenuButton>
      {badge !== undefined && badge > 0 && (
        <SidebarMenuBadge aria-label={`${badge} non lue${badge > 1 ? 's' : ''}`}>
          {badge > 99 ? '99+' : badge}
        </SidebarMenuBadge>
      )}
    </SidebarMenuItem>
  );
}

function BarreLaterale() {
  const ctx = useContexteNavigation();
  const { config } = useAuth();
  const nonLues = useNotificationsNonLues();
  if (!ctx) return null;
  const principal = entreesVisibles(ROUTES_PERSONNEL, 'principal', ctx);
  const administration = entreesVisibles(ROUTES_PERSONNEL, 'administration', ctx);

  return (
    <Sidebar collapsible="icon" aria-label="Navigation principale">
      <SidebarHeader>
        <Link
          href={ctx.role === 'benevole' ? '/missions/' : '/tableau-de-bord/'}
          className="flex min-h-11 items-center gap-2 rounded-md px-2 font-semibold md:min-h-8"
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- export statique, icône locale */}
          <img src="/icons/icon.svg" alt="" className="size-6 shrink-0" />
          <span className="truncate group-data-[collapsible=icon]:hidden">Diane</span>
        </Link>
        <p className="text-muted-foreground truncate px-2 text-xs group-data-[collapsible=icon]:hidden">
          {config.organisme.nom}
        </p>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              {principal.map((e) => (
                <ElementMenu
                  key={e.href}
                  entree={e}
                  badge={e.href === '/notifications/' ? nonLues : undefined}
                />
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
        {administration.length > 0 && (
          <SidebarGroup>
            <SidebarGroupLabel>Administration</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {administration.map((e) => (
                  <ElementMenu key={e.href} entree={e} />
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        )}
      </SidebarContent>
      <SidebarFooter className="group-data-[collapsible=icon]:hidden">
        <InstallerPwa className="w-full" />
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}

function BarreSuperieure() {
  const { peut } = useAuth();
  return (
    <header className="bg-background/95 supports-backdrop-filter:bg-background/80 sticky top-0 z-30 flex h-14 items-center gap-2 border-b px-3 backdrop-blur md:px-4">
      <SidebarTrigger className="hidden size-9 md:inline-flex" />
      {peut('dossier.lireBase') && <BoutonRechercheDossier />}
      <div className="ml-auto flex items-center gap-1">
        <IndicateurSynchronisation />
        <ClocheNotifications />
        <MenuUtilisateur />
      </div>
    </header>
  );
}

/** Barre de navigation basse (mobile) : 4 destinations prioritaires + « Menu » (barre latérale). */
function BarreNavigationMobile() {
  const ctx = useContexteNavigation();
  const estActif = useEstActif();
  const { setOpenMobile } = useSidebar();
  if (!ctx) return null;
  const entrees = entreesMobile(ROUTES_PERSONNEL, ctx);
  return (
    <nav
      aria-label="Navigation rapide"
      className="bg-background fixed inset-x-0 bottom-0 z-40 border-t pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      <ul className="grid" style={{ gridTemplateColumns: `repeat(${entrees.length + 1}, minmax(0, 1fr))` }}>
        {entrees.map((e) => {
          const actif = estActif(e.href);
          const Icone = e.icone;
          return (
            <li key={e.href}>
              <Link
                href={e.href}
                aria-current={actif ? 'page' : undefined}
                className={cn(
                  'flex min-h-14 flex-col items-center justify-center gap-0.5 px-1 text-[0.7rem] leading-tight',
                  actif ? 'text-primary font-semibold' : 'text-muted-foreground',
                )}
              >
                <Icone aria-hidden className="size-5" />
                <span className="max-w-full truncate">{e.libelle}</span>
              </Link>
            </li>
          );
        })}
        <li>
          <button
            type="button"
            onClick={() => setOpenMobile(true)}
            className="text-muted-foreground flex min-h-14 w-full flex-col items-center justify-center gap-0.5 px-1 text-[0.7rem]"
          >
            <MenuIcon aria-hidden className="size-5" />
            <span>Menu</span>
          </button>
        </li>
      </ul>
    </nav>
  );
}

/**
 * Coquille du personnel (bureau : barre latérale ; mobile : barre basse + menu latéral).
 * Monte aussi : verrouillage d'inactivité, file de téléversement, bulle Ari, focus après navigation.
 */
export function CoquillePersonnel({ children }: { children: ReactNode }) {
  return (
    <SidebarProvider>
      <BarreLaterale />
      {/* min-w-0 : sans lui, un élément large (tableau) impose sa largeur minimale à la colonne
          flex et fait déborder toute la page au lieu de défiler dans son propre conteneur. */}
      <SidebarInset className="min-w-0">
        <BarreSuperieure />
        <main
          id="contenu-principal"
          tabIndex={-1}
          className="min-w-0 flex-1 p-4 pb-24 outline-none md:p-6 md:pb-8 lg:p-8"
        >
          {children}
        </main>
      </SidebarInset>
      <BarreNavigationMobile />
      <BulleAri />
      <VerrouillageInactivite />
      <DemarrageFileTeleversement />
      <FocusApresNavigation />
    </SidebarProvider>
  );
}
