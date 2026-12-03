'use client';

import { ThemeProvider } from 'next-themes';
import type { ReactNode } from 'react';

import { EnregistrementServiceWorker } from '@/components/enregistrement-sw';
import { Toaster } from '@/components/ui/sonner';
import { TooltipProvider } from '@/components/ui/tooltip';

/** Fournisseurs transverses (thème clair/sombre, infobulles, notifications éphémères, PWA). */
export function Fournisseurs({ children }: { children: ReactNode }) {
  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
      <TooltipProvider delayDuration={300}>
        {children}
        <Toaster richColors closeButton position="top-center" />
        <EnregistrementServiceWorker />
      </TooltipProvider>
    </ThemeProvider>
  );
}
