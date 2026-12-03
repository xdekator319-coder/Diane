import type { NextConfig } from 'next';

/**
 * Export statique (docs/ARCHITECTURE.md §1, §6) : aucune route dynamique `[id]`,
 * paramètres de requête uniquement (`/dossiers/fiche/?id=…`).
 */
const nextConfig: NextConfig = {
  output: 'export',
  trailingSlash: true,
  reactStrictMode: true,
  images: { unoptimized: true },
  transpilePackages: ['@diane/shared'],
  turbopack: {
    rules: {
      '*.css': {
        loaders: ['@tailwindcss/turbopack'],
        as: '*.css',
      },
    },
  },
};

export default nextConfig;
