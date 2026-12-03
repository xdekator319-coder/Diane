import { cn } from '@/lib/utils';

/** Barre de progression accessible (`role="progressbar"`, valeur annoncée). */
export function BarreProgression({
  valeur,
  libelle,
  texteValeur,
  className,
}: {
  /** 0 à 100. */
  valeur: number;
  libelle: string;
  /** Texte lu par les lecteurs d'écran (ex. « Étape 2 sur 6 »). */
  texteValeur?: string;
  className?: string;
}) {
  const v = Math.min(100, Math.max(0, Math.round(valeur)));
  return (
    <div
      role="progressbar"
      aria-label={libelle}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={v}
      aria-valuetext={texteValeur ?? `${v} %`}
      className={cn('h-2.5 w-full overflow-hidden rounded-full bg-muted', className)}
    >
      <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${v}%` }} />
    </div>
  );
}
