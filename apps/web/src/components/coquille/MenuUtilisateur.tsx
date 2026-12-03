'use client';

import { LIBELLES_ROLE } from '@diane/shared';
import { LogOutIcon, MonitorIcon, MoonIcon, SunIcon, UserIcon } from 'lucide-react';
import { useTheme } from 'next-themes';
import Link from 'next/link';

import { useConfirmation } from '@/components/commun/Confirmation';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useAuth } from '@/lib/auth/AuthProvider';
import { deconnecter } from '@/lib/auth/session';
import { aDesEcrituresEnAttente } from '@/lib/hors-ligne/ecritures';
import { useFileTeleversement } from '@/lib/hors-ligne/file-televersement';

/**
 * Déconnexion avec avertissement si des écritures ou des téléversements ne sont pas synchronisés
 * (la déconnexion purge le cache local : ils seraient perdus).
 */
export function useDeconnexionSecurisee() {
  const confirmer = useConfirmation();
  const { elements } = useFileTeleversement();
  return async () => {
    const ecritures = await aDesEcrituresEnAttente();
    const fichiers = elements.length;
    if (ecritures || fichiers > 0) {
      const ok = await confirmer({
        titre: 'Des données ne sont pas encore synchronisées',
        description: `${ecritures ? 'Des modifications n’ont pas encore été envoyées au serveur. ' : ''}${
          fichiers > 0
            ? `${fichiers} fichier${fichiers > 1 ? 's attendent' : ' attend'} d’être téléversé${fichiers > 1 ? 's' : ''}. `
            : ''
        }La déconnexion efface les données de cet appareil : elles seront définitivement perdues. Reconnectez-vous au réseau et attendez la synchronisation si possible.`,
        libelleConfirmer: 'Se déconnecter quand même',
        libelleAnnuler: 'Rester connecté·e',
        destructif: true,
      });
      if (!ok) return;
    }
    await deconnecter();
  };
}

/** Menu utilisateur (avatar) : profil, thème, déconnexion. */
export function MenuUtilisateur({ lienProfil = '/profil/' }: { lienProfil?: string }) {
  const { profil } = useAuth();
  const { theme, setTheme } = useTheme();
  const seDeconnecter = useDeconnexionSecurisee();
  if (!profil) return null;
  const initiales = `${profil.prenom.charAt(0)}${profil.nom.charAt(0)}`.toUpperCase();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="size-11 rounded-full md:size-9"
          aria-label="Menu utilisateur"
        >
          <Avatar className="size-8">
            <AvatarFallback>{initiales}</AvatarFallback>
          </Avatar>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel className="flex flex-col">
          <span className="truncate">
            {profil.prenom} {profil.nom}
          </span>
          <span className="text-muted-foreground truncate text-xs font-normal">
            {LIBELLES_ROLE[profil.role]}
          </span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild className="min-h-11 md:min-h-8">
          <Link href={lienProfil}>
            <UserIcon aria-hidden /> Mon profil
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="text-muted-foreground text-xs font-normal">Thème</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={theme ?? 'system'} onValueChange={setTheme}>
          <DropdownMenuRadioItem value="light" className="min-h-11 md:min-h-8">
            <SunIcon aria-hidden /> Clair
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="dark" className="min-h-11 md:min-h-8">
            <MoonIcon aria-hidden /> Sombre
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="system" className="min-h-11 md:min-h-8">
            <MonitorIcon aria-hidden /> Selon l’appareil
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem className="min-h-11 md:min-h-8" onSelect={() => void seDeconnecter()}>
          <LogOutIcon aria-hidden /> Se déconnecter
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
