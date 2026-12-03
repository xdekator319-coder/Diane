'use client';

import type { CategorieDocument, DossierAvecId } from '@diane/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { CheckCircle2Icon, CloudOffIcon, FileIcon, FileWarningIcon, Trash2Icon } from 'lucide-react';
import { useState } from 'react';
import { useFieldArray, useForm, type DefaultValues } from 'react-hook-form';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { Spinner } from '@/components/ui/spinner';
import { ErreurApi } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useEtatReseau } from '@/lib/hors-ligne';

import { creerPiece, envoyerFichierPiece, ErreurEnregistrementPiece } from '../donnees';
import { formaterTaille, nomDocumentDepuisFichier } from '../logique/validation';
import { schemaFormulairePiece, type PieceValidee, type ValeursFormulairePiece } from '../schemaFormulaire';
import { SelecteurFichier, type FichierPrepare } from '../SelecteurFichier';
import { ChampsMetadonnees } from './ChampsMetadonnees';

type EtatEnvoi =
  | { etape: 'attente' }
  | { etape: 'envoi' }
  | { etape: 'envoye' }
  | { etape: 'en_file' }
  | { etape: 'echec'; message: string };

interface LigneEnvoi {
  nom: string;
  etat: EtatEnvoi;
}

const VALEURS_INITIALES: DefaultValues<ValeursFormulairePiece> = {
  pieces: [],
  description: '',
  visiblePortail: false,
};

function messageErreurEnvoi(e: unknown): string {
  if (e instanceof ErreurEnregistrementPiece || e instanceof ErreurApi) return e.message;
  if (e instanceof DOMException && e.name === 'QuotaExceededError') {
    return 'Espace insuffisant sur l’appareil pour conserver le fichier hors-ligne.';
  }
  return 'L’envoi a échoué. Vous pourrez téléverser le fichier de nouveau depuis la pièce.';
}

/**
 * Ajout d'une ou plusieurs pièces : sélection/numérisation, métadonnées communes, puis pour chaque
 * fichier : création des métadonnées (non bloquante) et téléversement (direct ou différé).
 * Monté à l'ouverture (état neuf) ; un envoi en cours se poursuit après la fermeture et reste visible
 * sur les pièces (`useEnvoisEnCours`, file chiffrée).
 */
export function DialogueAjoutPieces({
  dossier,
  categories,
  ouvert,
  surChangementOuvert,
}: {
  dossier: DossierAvecId;
  categories: readonly CategorieDocument[];
  ouvert: boolean;
  surChangementOuvert: (ouvert: boolean) => void;
}) {
  const { acteur } = useAuth();
  const { enLigne } = useEtatReseau();
  const [fichiers, setFichiers] = useState<FichierPrepare[]>([]);
  const [envoi, setEnvoi] = useState<LigneEnvoi[] | null>(null);
  const form = useForm<ValeursFormulairePiece, unknown, PieceValidee>({
    resolver: zodResolver(schemaFormulairePiece),
    defaultValues: VALEURS_INITIALES,
  });
  const lignes = useFieldArray({ control: form.control, name: 'pieces' });

  const reinitialiser = () => {
    form.reset(VALEURS_INITIALES);
    setFichiers([]);
    setEnvoi(null);
  };

  const ajouterFichiers = (nouveaux: FichierPrepare[]) => {
    setFichiers((actuels) => [...actuels, ...nouveaux]);
    lignes.append(nouveaux.map((f) => ({ nom: nomDocumentDepuisFichier(f.nom) })));
    form.clearErrors('pieces');
  };

  const retirerFichier = (index: number) => {
    setFichiers((actuels) => actuels.filter((_, i) => i !== index));
    lignes.remove(index);
  };

  const enCours = envoi !== null && envoi.some((l) => l.etat.etape === 'attente' || l.etat.etape === 'envoi');

  const enregistrer = async (valeurs: PieceValidee) => {
    if (!acteur) return;
    const aEnvoyer = fichiers.map((f, i) => ({ fichier: f, nom: valeurs.pieces[i]!.nom }));
    let etats: LigneEnvoi[] = aEnvoyer.map((p) => ({ nom: p.nom, etat: { etape: 'attente' } }));
    setEnvoi(etats);
    const majEtat = (i: number, etat: EtatEnvoi) => {
      etats = etats.map((l, j) => (j === i ? { ...l, etat } : l));
      setEnvoi(etats);
    };

    // Métadonnées d'abord (non bloquant ; hors-ligne, Firestore les met en file), puis les fichiers un par un.
    const crees = aEnvoyer.map((p) =>
      creerPiece(
        dossier.id,
        acteur.uid,
        {
          nom: p.nom,
          categorie: valeurs.categorie,
          description: valeurs.description,
          dateExpiration: valeurs.dateExpiration,
          visiblePortail: valeurs.visiblePortail,
        },
        'depot',
      ),
    );
    for (const [i, p] of aEnvoyer.entries()) {
      majEtat(i, { etape: 'envoi' });
      try {
        const resultat = await envoyerFichierPiece({
          dossierId: dossier.id,
          documentId: crees[i]!.id,
          fichier: p.fichier.fichier,
          nom: p.fichier.nom,
          confirmation: crees[i]!.confirmation,
        });
        majEtat(i, { etape: resultat });
      } catch (e) {
        majEtat(i, { etape: 'echec', message: messageErreurEnvoi(e) });
      }
    }

    const envoyes = etats.filter((l) => l.etat.etape === 'envoye').length;
    const differes = etats.filter((l) => l.etat.etape === 'en_file').length;
    const echecs = etats.length - envoyes - differes;
    if (envoyes > 0) toast.success(envoyes > 1 ? `${envoyes} pièces enregistrées` : 'Pièce enregistrée');
    if (differes > 0) {
      toast.info(differes > 1 ? `${differes} fichiers en attente d’envoi` : 'Fichier en attente d’envoi', {
        description: 'Chiffré sur cet appareil, il sera envoyé automatiquement au retour du réseau.',
      });
    }
    if (echecs > 0) toast.error(echecs > 1 ? `${echecs} envois ont échoué` : 'L’envoi a échoué');
  };

  const termines = envoi?.filter((l) => l.etat.etape !== 'attente' && l.etat.etape !== 'envoi').length ?? 0;

  return (
    <Dialog open={ouvert} onOpenChange={surChangementOuvert}>
      <DialogContent className="max-h-[95dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Ajouter des pièces</DialogTitle>
          <DialogDescription>
            {enLigne
              ? 'Numérisez ou choisissez les fichiers, puis complétez leur classement.'
              : 'Hors-ligne : les fichiers seront chiffrés sur cet appareil et envoyés automatiquement au retour du réseau.'}
          </DialogDescription>
        </DialogHeader>

        {envoi ? (
          <div className="space-y-4">
            <div className="space-y-1">
              <p className="text-sm" id="progression-envoi">
                {enCours ? 'Envoi en cours' : 'Envoi terminé'} : {termines} sur {envoi.length}
              </p>
              <Progress value={(termines / envoi.length) * 100} aria-labelledby="progression-envoi" />
            </div>
            <ul className="space-y-2" aria-live="polite">
              {envoi.map((l, i) => (
                <li key={`${l.nom}-${i}`} className="flex items-start gap-2 text-sm">
                  {l.etat.etape === 'envoi' || l.etat.etape === 'attente' ? (
                    <Spinner aria-hidden className={l.etat.etape === 'attente' ? 'opacity-40' : undefined} />
                  ) : l.etat.etape === 'envoye' ? (
                    <CheckCircle2Icon aria-hidden className="size-4 text-succes" />
                  ) : l.etat.etape === 'en_file' ? (
                    <CloudOffIcon aria-hidden className="size-4" />
                  ) : (
                    <FileWarningIcon aria-hidden className="size-4 text-destructive" />
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{l.nom}</span>
                    <span className="text-muted-foreground">
                      {l.etat.etape === 'attente' && 'En attente'}
                      {l.etat.etape === 'envoi' && 'Envoi…'}
                      {l.etat.etape === 'envoye' && 'Enregistrée'}
                      {l.etat.etape === 'en_file' && 'En attente d’envoi (reprise automatique)'}
                      {l.etat.etape === 'echec' && <span className="text-destructive">{l.etat.message}</span>}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
            <DialogFooter>
              {enCours ? (
                <p className="text-xs text-muted-foreground">
                  Vous pouvez fermer : l’envoi se poursuit en arrière-plan.
                </p>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11 md:min-h-9"
                  onClick={reinitialiser}
                >
                  Ajouter d’autres pièces
                </Button>
              )}
              <Button
                type="button"
                className="min-h-11 md:min-h-9"
                onClick={() => surChangementOuvert(false)}
              >
                Fermer
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <Form {...form}>
            <form onSubmit={form.handleSubmit(enregistrer)} noValidate className="space-y-4">
              <SelecteurFichier surSelection={ajouterFichiers} />

              {lignes.fields.length > 0 && (
                <ul className="space-y-3" aria-label="Fichiers à envoyer">
                  {lignes.fields.map((ligne, i) => (
                    <li key={ligne.id} className="rounded-lg border p-3">
                      <div className="mb-2 flex items-center gap-2 text-xs text-muted-foreground">
                        <FileIcon aria-hidden className="size-4 shrink-0" />
                        <span className="min-w-0 flex-1 truncate">
                          {fichiers[i]?.nom} · {formaterTaille(fichiers[i]?.taille ?? 0)}
                        </span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          onClick={() => retirerFichier(i)}
                        >
                          <Trash2Icon aria-hidden />
                          <span className="sr-only">Retirer {fichiers[i]?.nom}</span>
                        </Button>
                      </div>
                      <FormField
                        control={form.control}
                        name={`pieces.${i}.nom`}
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Nom de la pièce</FormLabel>
                            <FormControl>
                              <Input {...field} maxLength={200} className="min-h-11 md:min-h-9" />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </li>
                  ))}
                </ul>
              )}
              {form.formState.errors.pieces?.root?.message || form.formState.errors.pieces?.message ? (
                <p role="alert" className="text-sm text-destructive">
                  {form.formState.errors.pieces?.root?.message ?? form.formState.errors.pieces?.message}
                </p>
              ) : null}

              <ChampsMetadonnees control={form.control} categories={categories} mode="depot" />

              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11 md:min-h-9"
                  onClick={() => surChangementOuvert(false)}
                >
                  Annuler
                </Button>
                <Button type="submit" className="min-h-11 md:min-h-9" disabled={fichiers.length === 0}>
                  {fichiers.length > 1 ? `Enregistrer les ${fichiers.length} pièces` : 'Enregistrer la pièce'}
                </Button>
              </DialogFooter>
            </form>
          </Form>
        )}
      </DialogContent>
    </Dialog>
  );
}
