import type { ReactNode } from 'react';

import { CoquillePersonnel } from '@/components/coquille/CoquillePersonnel';
import { GardeRoute } from '@/lib/auth/GardeRoute';

/** Espace du personnel (et des bénévoles) : garde de session puis coquille (barre latérale, barre supérieure). */
export default function LayoutPersonnel({ children }: { children: ReactNode }) {
  return (
    <GardeRoute groupe="personnel">
      <CoquillePersonnel>{children}</CoquillePersonnel>
    </GardeRoute>
  );
}
