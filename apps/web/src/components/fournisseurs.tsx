'use client';

import { ThemeProvider } from 'next-themes';
import type { ReactNode } from 'react';

import { FournisseurConfirmation } from '@/components/commun/Confirmation';
import { EnregistrementServiceWorker } from '@/components/enregistrement-sw';
import { Toaster } from '@/components/ui/sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import { AuthProvider } from '@/lib/auth/AuthProvider';

/** Fournisseurs transverses (thème, session, confirmations, infobulles, notifications éphémères, PWA). */
export function Fournisseurs({ children }: { children: ReactNode }) {
  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
      <TooltipProvider delayDuration={300}>
        <AuthProvider>
          <FournisseurConfirmation>{children}</FournisseurConfirmation>
        </AuthProvider>
        <Toaster richColors closeButton position="top-center" />
        <EnregistrementServiceWorker />
      </TooltipProvider>
    </ThemeProvider>
  );
}
