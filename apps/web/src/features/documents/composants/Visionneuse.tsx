'use client';

import {
  descriptionPiece,
  estMimeAutorise,
  motifRefusPiece,
  LIBELLES_CATEGORIE_DOCUMENT,
  LIBELLES_ORIGINE_DOCUMENT,
  LIBELLES_SENSIBILITE_DOCUMENT,
  LIBELLES_TYPE_FICHIER,
  type DocumentDossierAvecId,
  type TypeMimeAutorise,
} from '@diane/shared';
import { DownloadIcon, ExternalLinkIcon, FileIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { Chargement } from '@/components/commun';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ErreurApi, telechargerFichier, type FichierTelecharge } from '@/lib/api';
import { formaterDate, formaterDateHeure } from '@/lib/dates';

import { typeApercu } from '../logique/etats';
import { formaterTaille } from '../logique/validation';

/** Délai avant révocation d'une URL `blob:` ouverte dans un nouvel onglet (le temps qu'il la charge). */
const DELAI_REVOCATION_ONGLET_MS = 60_000;

function messageErreur(e: unknown): string {
  return e instanceof ErreurApi ? e.message : 'Le fichier n’a pas pu être chargé.';
}

/**
 * Consultation d'une pièce : aperçu intégré des images ; PDF ouvert dans un nouvel onglet (la CSP de
 * l'application interdit `<iframe>`/`<object>`) ; téléchargement ; métadonnées.
 * L'aperçu est demandé à l'API (`?apercu=1`, journalisé côté serveur) ; l'URL `blob:` est révoquée à la fermeture.
 */
export function Visionneuse({
  dossierId,
  piece,
  nomDeposant,
  ouvert,
  surChangementOuvert,
  surTelecharger,
}: {
  dossierId: string;
  piece: DocumentDossierAvecId;
  nomDeposant: string | null;
  ouvert: boolean;
  surChangementOuvert: (ouvert: boolean) => void;
  surTelecharger: () => void;
}) {
  const apercu = typeApercu(piece.fichier?.mime);
  const [etat, setEtat] = useState<
    | { type: 'chargement' }
    | { type: 'pret'; fichier: FichierTelecharge }
    | { type: 'erreur'; message: string }
    | null
  >(apercu && ouvert ? { type: 'chargement' } : null);
  const ouvertDansOnglet = useRef(false);
  const fichierCourant = useRef<FichierTelecharge | null>(null);

  useEffect(() => {
    if (!ouvert || !apercu) return;
    const controleur = new AbortController();
    telechargerFichier(dossierId, piece.id, { apercu: true, signal: controleur.signal })
      .then((fichier) => {
        if (controleur.signal.aborted) {
          fichier.liberer();
          return;
        }
        fichierCourant.current = fichier;
        setEtat({ type: 'pret', fichier });
      })
      .catch((e: unknown) => {
        if (!controleur.signal.aborted) setEtat({ type: 'erreur', message: messageErreur(e) });
      });
    return () => {
      controleur.abort();
      const f = fichierCourant.current;
      fichierCourant.current = null;
      if (f) {
        if (ouvertDansOnglet.current) setTimeout(f.liberer, DELAI_REVOCATION_ONGLET_MS);
        else f.liberer();
      }
    };
  }, [ouvert, apercu, dossierId, piece.id]);

  const ouvrirDansOnglet = (fichier: FichierTelecharge) => {
    ouvertDansOnglet.current = true;
    window.open(fichier.url, '_blank', 'noopener,noreferrer');
  };

  const f = piece.fichier;
  const mime =
    f?.mime && estMimeAutorise(f.mime) ? LIBELLES_TYPE_FICHIER[f.mime as TypeMimeAutorise] : f?.mime;

  return (
    <Dialog open={ouvert} onOpenChange={surChangementOuvert}>
      <DialogContent className="max-h-[95dvh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="pr-8 break-words">{piece.nom}</DialogTitle>
          <DialogDescription>
            {LIBELLES_CATEGORIE_DOCUMENT[piece.categorie]} ·{' '}
            {LIBELLES_SENSIBILITE_DOCUMENT[piece.sensibilite]}
          </DialogDescription>
        </DialogHeader>

        {apercu === 'image' && etat?.type === 'pret' && (
          // URL `blob:` éphémère : next/image ne s'applique pas.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={etat.fichier.url}
            alt={`Aperçu de la pièce « ${piece.nom} »`}
            className="max-h-[65dvh] w-full rounded-md border bg-muted object-contain"
          />
        )}
        {apercu === 'pdf' && etat?.type === 'pret' && (
          <div className="flex flex-col items-start gap-3 rounded-md border p-4">
            <p className="text-sm text-muted-foreground">
              Le PDF s’ouvre dans un nouvel onglet, avec la visionneuse de votre navigateur.
            </p>
            <Button
              type="button"
              className="min-h-11 md:min-h-9"
              onClick={() => ouvrirDansOnglet(etat.fichier)}
            >
              <ExternalLinkIcon aria-hidden data-icon="inline-start" />
              Ouvrir le PDF
            </Button>
          </div>
        )}
        {etat?.type === 'chargement' && <Chargement variante="bloc" libelle="Chargement de l’aperçu…" />}
        {etat?.type === 'erreur' && (
          <Alert variant="destructive">
            <AlertTitle>Aperçu indisponible</AlertTitle>
            <AlertDescription>{etat.message}</AlertDescription>
          </Alert>
        )}
        {!apercu && f && (
          <div className="flex items-center gap-3 rounded-md border p-4 text-sm text-muted-foreground">
            <FileIcon aria-hidden className="size-5 shrink-0" />
            Pas d’aperçu pour ce type de fichier : téléchargez-le pour l’ouvrir.
          </div>
        )}

        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          {f && (
            <>
              <dt className="text-muted-foreground">Fichier</dt>
              <dd className="break-all">{f.nomOriginal}</dd>
              <dt className="text-muted-foreground">Type et taille</dt>
              <dd>
                {mime} · {formaterTaille(f.taille)}
              </dd>
              <dt className="text-muted-foreground">Déposé le</dt>
              <dd>{formaterDateHeure(f.televerseLe)}</dd>
            </>
          )}
          <dt className="text-muted-foreground">Déposé par</dt>
          <dd>{nomDeposant ?? LIBELLES_ORIGINE_DOCUMENT[piece.origine]}</dd>
          {piece.dateExpiration && (
            <>
              <dt className="text-muted-foreground">Expire le</dt>
              <dd>{formaterDate(piece.dateExpiration)}</dd>
            </>
          )}
          <dt className="text-muted-foreground">Portail</dt>
          <dd>{piece.visiblePortail ? 'Visible par la personne' : 'Non visible'}</dd>
          {motifRefusPiece(piece) && (
            <>
              <dt className="text-muted-foreground">Motif du refus</dt>
              <dd className="whitespace-pre-line">{motifRefusPiece(piece)}</dd>
            </>
          )}
          {descriptionPiece(piece) && (
            <>
              <dt className="text-muted-foreground">Note</dt>
              <dd className="whitespace-pre-line">{descriptionPiece(piece)}</dd>
            </>
          )}
        </dl>

        {f && (
          <div className="flex justify-end">
            <Button type="button" variant="outline" className="min-h-11 md:min-h-9" onClick={surTelecharger}>
              <DownloadIcon aria-hidden data-icon="inline-start" />
              Télécharger
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
