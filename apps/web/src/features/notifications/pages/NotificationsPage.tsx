'use client';

import { ConstructionIcon } from 'lucide-react';

import { EnTetePage, EtatVide } from '@/components/commun';

/** Notifications — SQUELETTE fourni par la coquille : à remplacer par le module. */
export default function NotificationsPage() {
  return (
    <>
      <EnTetePage
        titre="Notifications"
        description="Alertes et rappels qui vous sont destinés."
      />
      <EtatVide
        icone={ConstructionIcon}
        titre="Module en cours de construction"
        description="Cette page sera bientôt disponible."
      />
    </>
  );
}
