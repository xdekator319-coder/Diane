'use client';

import { useEffect, useState } from 'react';

import {
  formaterDateHeure,
  formaterDate,
  formaterRelatif,
  estDateCivile,
  versDate,
  type ValeurDate,
} from '@/lib/dates';

/**
 * Date relative (« il y a 3 jours ») dans un `<time>` avec la date complète en infobulle native.
 * Se met à jour chaque minute. Rendu vide si la valeur est absente.
 */
export function DateRelative({ valeur, className }: { valeur: ValeurDate; className?: string }) {
  const [maintenant, setMaintenant] = useState<Date | null>(null);

  useEffect(() => {
    const maj = () => setMaintenant(new Date());
    const premier = setTimeout(maj, 0);
    const id = setInterval(maj, 60_000);
    return () => {
      clearTimeout(premier);
      clearInterval(id);
    };
  }, []);

  const d = versDate(valeur);
  if (!d) return null;
  const civile = estDateCivile(valeur);
  const complet = civile ? formaterDate(d) : formaterDateHeure(d);
  return (
    <time dateTime={civile ? (valeur as string) : d.toISOString()} title={complet} className={className}>
      {/* Avant l'hydratation (rendu statique), on affiche la date absolue : pas d'écart d'horloge. */}
      {maintenant ? formaterRelatif(civile ? (valeur as string) : d, maintenant) : complet}
    </time>
  );
}
