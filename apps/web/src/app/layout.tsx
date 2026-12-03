import type { Metadata, Viewport } from 'next';
import { GeistMono } from 'geist/font/mono';
import { GeistSans } from 'geist/font/sans';

import { Fournisseurs } from '@/components/fournisseurs';

import './globals.css';

export const metadata: Metadata = {
  title: {
    default: 'Diane',
    template: '%s · Diane',
  },
  description: 'Diane — gestion des dossiers sociaux et suivi de l’accompagnement.',
  applicationName: 'Diane',
  manifest: '/manifest.webmanifest',
  icons: {
    icon: [
      { url: '/icons/icon.svg', type: 'image/svg+xml' },
      { url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
    ],
    apple: [{ url: '/icons/apple-touch-icon.png', sizes: '180x180' }],
  },
  appleWebApp: {
    capable: true,
    title: 'Diane',
    statusBarStyle: 'default',
  },
  formatDetection: { telephone: false },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#0f5f66' },
    { media: '(prefers-color-scheme: dark)', color: '#141c20' },
  ],
};

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html
      lang="fr-CA"
      className={`${GeistSans.variable} ${GeistMono.variable} h-full`}
      suppressHydrationWarning
    >
      <body className="flex min-h-full flex-col">
        {/* Lien d'évitement (WCAG 2.4.1) : visible au focus clavier, mène au contenu principal. */}
        <a
          href="#contenu-principal"
          className="bg-primary text-primary-foreground sr-only z-[100] rounded-md px-4 py-2 focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
        >
          Aller au contenu principal
        </a>
        <Fournisseurs>{children}</Fournisseurs>
      </body>
    </html>
  );
}
