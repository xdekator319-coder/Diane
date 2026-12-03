'use client';

/**
 * Sélecteur de fichiers réutilisable (sans logique Firestore) :
 * - choix de fichiers (multiple) et glisser-déposer sur bureau ;
 * - numérisation à l'appareil photo (`capture="environment"`), compression, assemblage de plusieurs
 *   prises de vue en un seul PDF ;
 * - validation AVANT envoi (type, 15 Mo, octets magiques — mêmes règles que l'API).
 *
 * Les fichiers validés sont remis à `surSelection` ; les refus sont expliqués sur place.
 */
import { ACCEPT_FICHIERS, TAILLE_MAX_FICHIER } from '@diane/shared';
import { CameraIcon, FileUpIcon, FileTextIcon, ImagesIcon, Trash2Icon, XIcon } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState, type DragEvent } from 'react';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { cn } from '@/lib/utils';

import { MAX_PAGES_NUMERISATION } from './logique/numerisation';
import { formaterTaille, validerFichier } from './logique/validation';
import { preparerFichier, type FichierPrepare } from './outils/preparation';
import { assemblerPdf } from './outils/traitementImages';

export type { FichierPrepare } from './outils/preparation';

export interface SelecteurFichierProps {
  /** Reçoit les fichiers validés (et compressés s'il s'agit d'images). */
  surSelection: (fichiers: FichierPrepare[]) => void;
  /** Plusieurs fichiers à la fois (défaut : oui). Sinon, une numérisation multipage produit un seul PDF. */
  multiple?: boolean;
  /** Propose la numérisation à l'appareil photo (défaut : oui). */
  numerisation?: boolean;
  desactive?: boolean;
  className?: string;
}

interface PageNumerisee {
  id: string;
  fichier: File;
  url: string;
}

let compteurPages = 0;

export function SelecteurFichier({
  surSelection,
  multiple = true,
  numerisation = true,
  desactive = false,
  className,
}: SelecteurFichierProps) {
  const idAide = useId();
  const champFichiers = useRef<HTMLInputElement>(null);
  const champCamera = useRef<HTMLInputElement>(null);
  const [survol, setSurvol] = useState(false);
  const [traitement, setTraitement] = useState<string | null>(null);
  const [erreurs, setErreurs] = useState<string[]>([]);
  const [pages, setPages] = useState<PageNumerisee[]>([]);
  const pagesRef = useRef<PageNumerisee[]>([]);
  const annulation = useRef<AbortController | null>(null);

  useEffect(() => {
    pagesRef.current = pages;
  }, [pages]);

  // Libère les URL d'aperçu et interrompt un traitement en cours au démontage.
  useEffect(
    () => () => {
      annulation.current?.abort();
      for (const p of pagesRef.current) URL.revokeObjectURL(p.url);
    },
    [],
  );

  const occupe = desactive || traitement !== null;

  const traiter = useCallback(
    async (fichiers: File[]) => {
      if (fichiers.length === 0) return;
      const retenus = multiple ? fichiers : fichiers.slice(0, 1);
      const controleur = new AbortController();
      annulation.current = controleur;
      const refus: string[] =
        multiple || fichiers.length === 1
          ? []
          : ['Un seul fichier est attendu : seul le premier a été retenu.'];
      const prets: FichierPrepare[] = [];
      try {
        for (const [i, fichier] of retenus.entries()) {
          setTraitement(
            retenus.length > 1
              ? `Vérification des fichiers (${i + 1} sur ${retenus.length})…`
              : 'Vérification du fichier…',
          );
          const r = await preparerFichier(fichier, 'fichier', controleur.signal);
          if (r.ok) prets.push(r.prepare);
          else refus.push(r.message);
        }
      } catch (e) {
        if (e instanceof DOMException && e.name === 'AbortError') return;
        refus.push('Le traitement des fichiers a échoué. Réessayez.');
      } finally {
        setTraitement(null);
      }
      setErreurs(refus);
      if (prets.length > 0) surSelection(prets);
    },
    [multiple, surSelection],
  );

  const ajouterPriseDeVue = useCallback(
    async (fichier: File) => {
      const controleur = new AbortController();
      annulation.current = controleur;
      setTraitement('Optimisation de la photo…');
      try {
        const r = await preparerFichier(fichier, 'camera', controleur.signal);
        if (!r.ok) {
          setErreurs([r.message]);
          return;
        }
        if (r.prepare.mime !== 'image/jpeg') {
          // Format non convertible par ce navigateur (ex. HEIC) : remis tel quel, hors assemblage PDF.
          setErreurs([]);
          surSelection([r.prepare]);
          return;
        }
        setErreurs([]);
        compteurPages += 1;
        const page = {
          id: `page-${compteurPages}`,
          fichier: r.prepare.fichier,
          url: URL.createObjectURL(r.prepare.fichier),
        };
        setPages((actuelles) => [...actuelles, page]);
      } catch (e) {
        if (!(e instanceof DOMException && e.name === 'AbortError'))
          setErreurs(['La photo n’a pas pu être traitée. Réessayez.']);
      } finally {
        setTraitement(null);
      }
    },
    [surSelection],
  );

  const retirerPage = (id: string) => {
    const page = pages.find((p) => p.id === id);
    if (page) URL.revokeObjectURL(page.url);
    setPages(pages.filter((p) => p.id !== id));
  };

  const viderPages = () => {
    for (const p of pages) URL.revokeObjectURL(p.url);
    setPages([]);
  };

  const terminerEnPdf = async () => {
    setTraitement(`Création du PDF (${pages.length} page${pages.length > 1 ? 's' : ''})…`);
    try {
      const pdf = await assemblerPdf(pages.map((p) => p.fichier));
      const verifie = await validerFichier(pdf, pdf.name);
      if (!verifie.ok) {
        setErreurs([
          pdf.size > TAILLE_MAX_FICHIER
            ? `Le PDF obtenu est trop volumineux (${formaterTaille(pdf.size)}). Retirez des pages ou créez plusieurs documents.`
            : verifie.message,
        ]);
        return;
      }
      setErreurs([]);
      surSelection([
        { fichier: pdf, nom: pdf.name, mime: 'application/pdf', taille: pdf.size, origine: 'camera' },
      ]);
      viderPages();
    } catch {
      setErreurs(['Le PDF n’a pas pu être créé. Réessayez ou envoyez les photos séparément.']);
    } finally {
      setTraitement(null);
    }
  };

  const terminerEnImages = () => {
    surSelection(
      pages.map((p) => ({
        fichier: p.fichier,
        nom: p.fichier.name,
        mime: 'image/jpeg',
        taille: p.fichier.size,
        origine: 'camera',
      })),
    );
    viderPages();
  };

  const surDepot = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setSurvol(false);
    if (occupe) return;
    void traiter(Array.from(e.dataTransfer.files));
  };

  const plusieursPages = pages.length > 1;
  const limitePages = pages.length >= MAX_PAGES_NUMERISATION;

  return (
    <div className={cn('space-y-3', className)}>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (!occupe) setSurvol(true);
        }}
        onDragLeave={() => setSurvol(false)}
        onDrop={surDepot}
        className={cn(
          'rounded-lg border border-dashed p-4 transition-colors',
          survol ? 'border-primary bg-primary/5' : 'border-border',
        )}
      >
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          {numerisation && (
            <Button
              type="button"
              className="min-h-11 md:min-h-9"
              disabled={occupe || limitePages}
              onClick={() => champCamera.current?.click()}
              aria-describedby={idAide}
            >
              <CameraIcon aria-hidden data-icon="inline-start" />
              {pages.length > 0 ? 'Numériser une autre page' : 'Numériser avec l’appareil photo'}
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            className="min-h-11 md:min-h-9"
            disabled={occupe}
            onClick={() => champFichiers.current?.click()}
            aria-describedby={idAide}
          >
            <FileUpIcon aria-hidden data-icon="inline-start" />
            {multiple ? 'Choisir des fichiers' : 'Choisir un fichier'}
          </Button>
        </div>
        <p id={idAide} className="mt-2 text-xs text-muted-foreground">
          PDF, images (JPEG, PNG, WebP, HEIC), Word, Excel, OpenDocument ou texte ;{' '}
          {formaterTaille(TAILLE_MAX_FICHIER)} au plus par fichier. Les photos sont optimisées et leurs
          métadonnées (dont la position) retirées.
          <span className="hidden md:inline"> Vous pouvez aussi glisser-déposer des fichiers ici.</span>
        </p>
        <input
          ref={champFichiers}
          type="file"
          className="sr-only"
          tabIndex={-1}
          aria-hidden
          accept={ACCEPT_FICHIERS}
          multiple={multiple}
          onChange={(e) => {
            const fichiers = Array.from(e.target.files ?? []);
            e.target.value = '';
            void traiter(fichiers);
          }}
        />
        {numerisation && (
          <input
            ref={champCamera}
            type="file"
            className="sr-only"
            tabIndex={-1}
            aria-hidden
            accept="image/*"
            capture="environment"
            onChange={(e) => {
              const fichier = e.target.files?.[0];
              e.target.value = '';
              if (fichier) void ajouterPriseDeVue(fichier);
            }}
          />
        )}
      </div>

      <div aria-live="polite" className="text-sm">
        {traitement && (
          <p className="flex items-center gap-2 text-muted-foreground">
            <Spinner aria-hidden />
            {traitement}
          </p>
        )}
      </div>

      {erreurs.length > 0 && (
        <Alert variant="destructive">
          <AlertTitle>Fichier refusé</AlertTitle>
          <AlertDescription>
            <ul className="list-disc space-y-1 pl-4">
              {erreurs.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
            <Button type="button" variant="ghost" size="sm" className="mt-2" onClick={() => setErreurs([])}>
              <XIcon aria-hidden data-icon="inline-start" />
              Masquer
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {pages.length > 0 && (
        <section aria-label="Numérisation en cours" className="space-y-3 rounded-lg border p-3">
          <p className="text-sm font-medium">
            {pages.length} page{plusieursPages ? 's' : ''} numérisée{plusieursPages ? 's' : ''}
            {limitePages && ` (maximum ${MAX_PAGES_NUMERISATION})`}
          </p>
          <ol className="grid grid-cols-3 gap-2 sm:grid-cols-4">
            {pages.map((page, i) => (
              <li key={page.id} className="relative">
                {/* URL `blob:` locale ; next/image ne s'applique pas à une prévisualisation éphémère. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={page.url}
                  alt={`Page ${i + 1}`}
                  className="aspect-[3/4] w-full rounded-md border object-cover"
                />
                <Button
                  type="button"
                  variant="secondary"
                  size="icon-sm"
                  className="absolute top-1 right-1"
                  disabled={occupe}
                  onClick={() => retirerPage(page.id)}
                >
                  <Trash2Icon aria-hidden />
                  <span className="sr-only">Retirer la page {i + 1}</span>
                </Button>
              </li>
            ))}
          </ol>
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
            <Button
              type="button"
              className="min-h-11 md:min-h-9"
              disabled={occupe}
              onClick={() => void terminerEnPdf()}
            >
              <FileTextIcon aria-hidden data-icon="inline-start" />
              {plusieursPages ? `Assembler en un PDF (${pages.length} pages)` : 'Enregistrer en PDF'}
            </Button>
            {(multiple || !plusieursPages) && (
              <Button
                type="button"
                variant="outline"
                className="min-h-11 md:min-h-9"
                disabled={occupe}
                onClick={terminerEnImages}
              >
                <ImagesIcon aria-hidden data-icon="inline-start" />
                {plusieursPages ? 'Garder en images séparées' : 'Garder en image'}
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              className="min-h-11 md:min-h-9"
              disabled={occupe}
              onClick={viderPages}
            >
              Abandonner la numérisation
            </Button>
          </div>
        </section>
      )}
    </div>
  );
}
