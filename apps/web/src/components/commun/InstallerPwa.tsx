'use client';

import { DownloadIcon } from 'lucide-react';
import { useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';

/** Événement `beforeinstallprompt` (Chromium ; absent de lib.dom). */
interface EvenementInstallation extends Event {
  prompt(): Promise<void>;
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

/**
 * Bouton « Installer l'application » : n'apparaît que si le navigateur propose l'installation
 * (`beforeinstallprompt`) et que l'application n'est pas déjà installée. Sur iOS (Safari), l'installation
 * se fait par « Partager → Sur l'écran d'accueil » : rien n'est affiché.
 */
export function InstallerPwa({ className }: { className?: string }) {
  const [invite, setInvite] = useState<EvenementInstallation | null>(null);

  useEffect(() => {
    const surInvite = (e: Event) => {
      e.preventDefault();
      setInvite(e as EvenementInstallation);
    };
    const surInstallee = () => setInvite(null);
    window.addEventListener('beforeinstallprompt', surInvite);
    window.addEventListener('appinstalled', surInstallee);
    return () => {
      window.removeEventListener('beforeinstallprompt', surInvite);
      window.removeEventListener('appinstalled', surInstallee);
    };
  }, []);

  if (!invite) return null;

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className={className}
      onClick={async () => {
        await invite.prompt();
        await invite.userChoice.catch(() => undefined);
        setInvite(null);
      }}
    >
      <DownloadIcon aria-hidden />
      Installer l’application
    </Button>
  );
}
