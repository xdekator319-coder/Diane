'use client';

import { limit, query, where } from 'firebase/firestore';
import { BellIcon } from 'lucide-react';
import Link from 'next/link';
import { useMemo } from 'react';

import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/auth/AuthProvider';
import { useCollection } from '@/lib/firestore/hooks';
import { refs } from '@/lib/firestore/refs';

const MAX_COMPTE = 100;

/** Nombre de notifications non lues de l'utilisateur courant (temps réel). */
export function useNotificationsNonLues(): number {
  const { acteur } = useAuth();
  const uid = acteur?.uid ?? null;
  const requete = useMemo(
    () =>
      uid
        ? query(
            refs.notifications(),
            where('destinataireId', '==', uid),
            where('lu', '==', false),
            limit(MAX_COMPTE),
          )
        : null,
    [uid],
  );
  return useCollection(requete).donnees.length;
}

/** Cloche de la barre supérieure : lien vers /notifications/ avec le compteur des non lues. */
export function ClocheNotifications({ href = '/notifications/' }: { href?: string }) {
  const nonLues = useNotificationsNonLues();
  const libelle =
    nonLues === 0
      ? 'Notifications : aucune non lue'
      : `Notifications : ${nonLues >= MAX_COMPTE ? `plus de ${MAX_COMPTE - 1}` : nonLues} non lue${nonLues > 1 ? 's' : ''}`;
  return (
    <Button asChild variant="ghost" size="icon" className="relative size-11 md:size-9">
      <Link href={href} aria-label={libelle}>
        <BellIcon aria-hidden />
        {nonLues > 0 && (
          <span
            aria-hidden
            className="bg-destructive absolute top-1 right-1 flex min-w-5 items-center justify-center rounded-full px-1 text-[0.7rem] leading-5 font-semibold text-white"
          >
            {nonLues >= MAX_COMPTE ? '99+' : nonLues}
          </span>
        )}
      </Link>
    </Button>
  );
}
