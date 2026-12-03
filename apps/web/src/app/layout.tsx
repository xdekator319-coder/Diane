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
        <Fournisseurs>{children}</Fournisseurs>
      </body>
    </html>
  );
}
