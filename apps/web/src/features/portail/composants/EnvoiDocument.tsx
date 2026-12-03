'use client';

import { FileIcon, UploadIcon, XIcon } from 'lucide-react';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';

import { tailleLisible } from '../logique/documents';
import { messageErreurPortail } from '../logique/erreurs';
import { SelecteurFichier } from './SelecteurFichier';

/**
 * Choix puis envoi d'un fichier en deux gestes (choisir, vérifier, envoyer), avec un message
 * d'erreur clair et la possibilité de réessayer.
 */
export function EnvoiDocument({
  libelleOuvrir,
  onEnvoyer,
  ouvertParDefaut = false,
  desactive = false,
}: {
  libelleOuvrir: string;
  onEnvoyer: (fichier: File) => Promise<void>;
  ouvertParDefaut?: boolean;
  desactive?: boolean;
}) {
  const [ouvert, setOuvert] = useState(ouvertParDefaut);
  const [fichier, setFichier] = useState<File | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  if (!ouvert) {
    return (
      <Button
        type="button"
        className="h-12 w-full text-base sm:w-auto"
        disabled={desactive}
        onClick={() => setOuvert(true)}
      >
        <UploadIcon aria-hidden />
        {libelleOuvrir}
      </Button>
    );
  }

  const envoyer = async () => {
    if (!fichier) return;
    setEnvoi(true);
    setErreur(null);
    try {
      await onEnvoyer(fichier);
      setFichier(null);
      setOuvert(ouvertParDefaut);
    } catch (e) {
      setErreur(messageErreurPortail(e, 'envoi_fichier'));
    } finally {
      setEnvoi(false);
    }
  };

  return (
    <div className="space-y-3 rounded-lg border bg-muted/30 p-3">
      {fichier ? (
        <>
          <div className="flex items-start gap-3 rounded-md border bg-background p-3">
            <FileIcon className="mt-0.5 size-5 shrink-0" aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="font-medium break-words">{fichier.name}</p>
              <p className="text-sm text-muted-foreground">{tailleLisible(fichier.size)} · prêt à envoyer</p>
            </div>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <Button
              type="button"
              className="h-12 text-base"
              onClick={() => void envoyer()}
              disabled={envoi || desactive}
            >
              {envoi ? <Spinner aria-hidden /> : <UploadIcon aria-hidden />}
              {envoi ? 'Envoi en cours…' : 'Envoyer ce document'}
            </Button>
            <Button
              type="button"
              variant="outline"
              className="h-12 text-base"
              disabled={envoi}
              onClick={() => {
                setFichier(null);
                setErreur(null);
              }}
            >
              Choisir un autre fichier
            </Button>
          </div>
        </>
      ) : (
        <SelecteurFichier onFichier={setFichier} desactive={desactive} />
      )}
      {erreur && (
        <p className="text-sm font-medium text-destructive" role="alert">
          {erreur}
        </p>
      )}
      {!ouvertParDefaut && !envoi && (
        <Button
          type="button"
          variant="ghost"
          className="h-11"
          onClick={() => {
            setOuvert(false);
            setFichier(null);
            setErreur(null);
          }}
        >
          <XIcon aria-hidden />
          Fermer
        </Button>
      )}
    </div>
  );
}
