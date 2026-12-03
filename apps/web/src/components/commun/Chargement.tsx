import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { cn } from '@/lib/utils';

export interface ChargementProps {
  /** Texte annoncé et affiché (défaut : « Chargement… »). */
  libelle?: string;
  /** `page` : centré, plein espace ; `bloc` : dans un conteneur ; `lignes` : squelette de liste. */
  variante?: 'page' | 'bloc' | 'lignes';
  /** Nombre de lignes du squelette (`variante="lignes"`). */
  lignes?: number;
  className?: string;
}

/** Indicateur de chargement accessible (`role="status"`, annonce polie). */
export function Chargement({
  libelle = 'Chargement…',
  variante = 'bloc',
  lignes = 5,
  className,
}: ChargementProps) {
  if (variante === 'lignes') {
    return (
      <div role="status" aria-live="polite" className={cn('flex flex-col gap-3', className)}>
        <span className="sr-only">{libelle}</span>
        {Array.from({ length: lignes }, (_, i) => (
          <Skeleton key={i} className="h-12 w-full" />
        ))}
      </div>
    );
  }
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        'text-muted-foreground flex items-center justify-center gap-3 text-sm',
        variante === 'page' ? 'min-h-[50vh] flex-1' : 'py-8',
        className,
      )}
    >
      <Spinner aria-hidden className="size-5" />
      <span>{libelle}</span>
    </div>
  );
}
