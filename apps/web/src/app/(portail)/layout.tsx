import type { ReactNode } from 'react';

import { CoquillePortail } from '@/components/coquille/CoquillePortail';
import { GardeRoute } from '@/lib/auth/GardeRoute';

/** Portail bénéficiaire : garde de session puis coquille du portail. */
export default function LayoutPortail({ children }: { children: ReactNode }) {
  return (
    <GardeRoute groupe="portail">
      <CoquillePortail>{children}</CoquillePortail>
    </GardeRoute>
  );
}
