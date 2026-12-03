'use client';

import { TAILLE_MAX_SIGNATURE_OCTETS } from '@diane/shared';
import { CheckIcon, EraserIcon } from 'lucide-react';
import { useEffect, useId, useRef, useState, type PointerEvent } from 'react';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/** Taille approximative (octets) du contenu d'une data URL. */
export function tailleDataUrl(dataUrl: string): number {
  return dataUrl.length;
}

export interface ChampSignatureProps {
  /** Signature validée (data URL PNG) ou `null`. */
  valeur?: string | null;
  /** Reçoit la data URL PNG (≤ 150 Ko) à la validation, `null` à l'effacement. */
  onChange: (dataUrl: string | null) => void;
  /** Libellé visible au-dessus de la zone (ex. « Signature de la personne »). */
  libelle: string;
  /** Texte d'aide sous la zone. */
  aide?: string;
  disabled?: boolean;
  className?: string;
}

const HAUTEUR = 180;

/**
 * Zone de signature tactile / souris / stylet → PNG (data URL ≤ 150 Ko, contrat `signatureDataUrl`).
 * Accessibilité : la signature manuscrite n'a pas d'équivalent clavier ; proposez toujours une autre
 * modalité (consentement papier téléversé ou verbal consigné), ce que rappelle le texte d'aide.
 */
export function ChampSignature({
  valeur,
  onChange,
  libelle,
  aide = 'Signez avec le doigt, un stylet ou la souris, puis touchez « Valider la signature ». Si la signature à l’écran n’est pas possible, utilisez le consentement papier ou verbal.',
  disabled,
  className,
}: ChampSignatureProps) {
  const canevas = useRef<HTMLCanvasElement>(null);
  const dessin = useRef(false);
  const [aTrace, setATrace] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const idLibelle = useId();
  const idAide = useId();

  // Dimensionne le canevas à sa taille affichée (net sur écrans haute densité).
  useEffect(() => {
    const c = canevas.current;
    if (!c) return;
    const ajuster = () => {
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      const largeur = c.clientWidth;
      c.width = Math.round(largeur * ratio);
      c.height = Math.round(HAUTEUR * ratio);
      const ctx = c.getContext('2d');
      if (!ctx) return;
      ctx.scale(ratio, ratio);
      ctx.lineWidth = 2.2;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#111827';
    };
    ajuster();
    // Redimensionner efface le canevas : on repart d'une zone vierge.
    const obs = new ResizeObserver(() => {
      ajuster();
      setATrace(false);
    });
    obs.observe(c);
    return () => obs.disconnect();
    // Le canevas est remonté quand la signature validée est effacée (`valeur` repasse à null).
  }, [valeur]);

  const point = (e: PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const debut = (e: PointerEvent<HTMLCanvasElement>) => {
    if (disabled) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const ctx = e.currentTarget.getContext('2d');
    if (!ctx) return;
    const { x, y } = point(e);
    ctx.beginPath();
    ctx.moveTo(x, y);
    dessin.current = true;
  };
  const deplacer = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!dessin.current) return;
    const ctx = e.currentTarget.getContext('2d');
    if (!ctx) return;
    const { x, y } = point(e);
    ctx.lineTo(x, y);
    ctx.stroke();
    if (!aTrace) setATrace(true);
  };
  const fin = () => {
    dessin.current = false;
  };

  const effacer = () => {
    const c = canevas.current;
    const ctx = c?.getContext('2d');
    if (c && ctx) {
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, c.width, c.height);
      ctx.restore();
    }
    setATrace(false);
    setErreur(null);
    onChange(null);
  };

  const valider = () => {
    const c = canevas.current;
    if (!c || !aTrace) return;
    // Fond blanc (PNG lisible à l'impression) et réduction progressive si la limite est dépassée.
    for (const echelle of [1, 0.75, 0.5, 0.35]) {
      const tmp = document.createElement('canvas');
      tmp.width = Math.max(1, Math.round(c.width * echelle));
      tmp.height = Math.max(1, Math.round(c.height * echelle));
      const ctx = tmp.getContext('2d');
      if (!ctx) break;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, tmp.width, tmp.height);
      ctx.drawImage(c, 0, 0, tmp.width, tmp.height);
      const url = tmp.toDataURL('image/png');
      if (tailleDataUrl(url) <= TAILLE_MAX_SIGNATURE_OCTETS) {
        setErreur(null);
        onChange(url);
        return;
      }
    }
    setErreur('La signature est trop détaillée. Effacez-la et signez de nouveau.');
  };

  return (
    <div className={cn('flex flex-col gap-2', className)}>
      <span id={idLibelle} className="text-sm font-medium">
        {libelle}
      </span>
      {valeur ? (
        <div className="flex flex-col gap-2">
          {/* eslint-disable-next-line @next/next/no-img-element -- data URL locale */}
          <img
            src={valeur}
            alt={`${libelle} : signature enregistrée`}
            className="h-auto max-h-44 w-full rounded-md border bg-white object-contain"
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="min-h-11 self-start md:min-h-8"
            onClick={effacer}
            disabled={disabled}
          >
            <EraserIcon aria-hidden /> Recommencer la signature
          </Button>
        </div>
      ) : (
        <>
          <canvas
            ref={canevas}
            role="img"
            aria-labelledby={idLibelle}
            aria-describedby={idAide}
            style={{ height: HAUTEUR, touchAction: 'none' }}
            className={cn(
              'w-full rounded-md border border-dashed bg-white',
              disabled ? 'cursor-not-allowed opacity-60' : 'cursor-crosshair',
            )}
            onPointerDown={debut}
            onPointerMove={deplacer}
            onPointerUp={fin}
            onPointerCancel={fin}
            onPointerLeave={fin}
          />
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="min-h-11 md:min-h-8"
              onClick={effacer}
              disabled={disabled || !aTrace}
            >
              <EraserIcon aria-hidden /> Effacer
            </Button>
            <Button
              type="button"
              size="sm"
              className="min-h-11 md:min-h-8"
              onClick={valider}
              disabled={disabled || !aTrace}
            >
              <CheckIcon aria-hidden /> Valider la signature
            </Button>
          </div>
        </>
      )}
      <p id={idAide} className="text-muted-foreground text-xs">
        {aide}
      </p>
      {erreur && (
        <p role="alert" className="text-destructive text-sm">
          {erreur}
        </p>
      )}
    </div>
  );
}
