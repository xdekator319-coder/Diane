import type { Metadata } from 'next';

export { default } from '@/features/tableau-de-bord/pages/TableauDeBordPage';

// Titre de l'onglet par route (WCAG 2.4.2), présent dans le HTML exporté.
export const metadata: Metadata = { title: 'Tableau de bord' };
