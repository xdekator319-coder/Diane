'use client';

import { ACCEPT_FICHIERS } from '@diane/shared';
import { CameraIcon, FolderOpenIcon } from 'lucide-react';
import { useId, useRef, useState, type ChangeEvent } from 'react';

import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { cn } from '@/lib/utils';

import { preparerFichier } from '../logique/fichiers';

/**
 * Choix d'un document : « Prendre une photo » (appareil photo arrière sur téléphone) ou
 * « Choisir un fichier ». Le fichier est vérifié et, pour une photo, allégé avant d'être remis.
 */
export function SelecteurFichier({
  onFichier,
  desactive = false,
  className,
}: {
  onFichier: (fichier: File) => void;
  desactive?: boolean;
  className?: string;
}) {
  const photo = useRef<HTMLInputElement>(null);
  const fichier = useRef<HTMLInputElement>(null);
  const idAide = useId();
  const [preparation, setPreparation] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  const choisi = async (e: ChangeEvent<HTMLInputElement>) => {
    const brut = e.target.files?.[0];
    e.target.value = '';
    if (!brut) return;
    setErreur(null);
    setPreparation(true);
    const resultat = await preparerFichier(brut);
    setPreparation(false);
    if (resultat.ok) onFichier(resultat.fichier);
    else setErreur(resultat.message);
  };

  const inactif = desactive || preparation;
  return (
    <div className={cn('space-y-2', className)}>
      <div className="grid gap-2 sm:grid-cols-2">
        <Button
          type="button"
          className="h-12 text-base"
          disabled={inactif}
          aria-describedby={idAide}
          onClick={() => photo.current?.click()}
        >
          <CameraIcon aria-hidden />
          Prendre une photo
        </Button>
        <Button
          type="button"
          variant="outline"
          className="h-12 text-base"
          disabled={inactif}
          aria-describedby={idAide}
          onClick={() => fichier.current?.click()}
        >
          <FolderOpenIcon aria-hidden />
          Choisir un fichier
        </Button>
      </div>
      <input
        ref={photo}
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={choisi}
      />
      <input
        ref={fichier}
        type="file"
        accept={ACCEPT_FICHIERS}
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={choisi}
      />
      <p id={idAide} className="text-sm text-muted-foreground">
        Photo, PDF ou document Word, 15 Mo au maximum. Vérifiez que le texte est bien lisible.
      </p>
      {preparation && (
        <p className="flex items-center gap-2 text-sm" role="status">
          <Spinner aria-hidden />
          Préparation du fichier…
        </p>
      )}
      {erreur && (
        <p className="text-sm font-medium text-destructive" role="alert">
          {erreur}
        </p>
      )}
    </div>
  );
}
