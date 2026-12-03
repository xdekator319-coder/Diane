'use client';

import type { Domaine, DossierAvecId } from '@diane/shared';
import { DownloadIcon, FileTextIcon, SaveIcon, ShieldAlertIcon, WandSparklesIcon } from 'lucide-react';
import Link from 'next/link';
import { createContext, useContext, useId, useMemo, useState, type ReactNode } from 'react';
import { toast } from 'sonner';

import { lienFicheDossier, nomMembre, useConfirmation } from '@/components/commun';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/lib/auth';
import { dateCivileAujourdhui, formaterDate } from '@/lib/dates';
import { refs, useDocument } from '@/lib/firestore';

import { enregistrerFicheLiaison, useDerniereEvaluation } from '../donnees';
import {
  besoinsDepuisEvaluation,
  etatConsentementPartage,
  genererTexteFicheLiaison,
  LIBELLES_OPTIONS_FICHE,
  nomFichierFicheLiaison,
  OPTIONS_FICHE_DEFAUT,
  personneDepuisDossier,
  type OptionsFicheLiaison,
  type OrientationAvecId,
} from '../logique';
import { telechargerFicheLiaisonPdf } from '../pdf';

// ---------------------------------------------------------------------------
// Point d'extension (assistante Ari) : contexte de l'éditeur
// ---------------------------------------------------------------------------

export interface ContexteFicheLiaison {
  dossierId: string;
  orientationId: string;
  partenaireNom: string;
  domaine: Domaine;
  motif: string;
  /** Texte courant de la fiche. */
  texte: string;
  /**
   * Remplace le texte de la fiche par un brouillon. Le brouillon reste éditable : rien n'est enregistré
   * ni exporté sans action explicite de l'utilisateur (consentement vérifié compris).
   */
  injecterBrouillon: (brouillon: string) => void;
}

const ContexteEditeur = createContext<ContexteFicheLiaison | null>(null);

/**
 * Accès au contexte de l'éditeur de fiche de liaison, depuis un composant rendu dans
 * `actionsSupplementaires` (ex. bouton « Brouillon par Ari »). `null` hors de l'éditeur.
 */
export function useFicheLiaison(): ContexteFicheLiaison | null {
  return useContext(ContexteEditeur);
}

export interface EditeurFicheLiaisonProps {
  dossier: DossierAvecId;
  orientation: OrientationAvecId;
  /** Actions affichées à côté du champ de texte (point d'extension ; voir `useFicheLiaison`). */
  actionsSupplementaires?: ReactNode;
}

/**
 * Fiche de liaison : bloquée sans consentement valide au partage avec les partenaires ; sinon texte
 * pré-rempli (renseignements minimaux, sur option), éditable, enregistré puis exporté en PDF.
 */
export function EditeurFicheLiaison({
  dossier,
  orientation,
  actionsSupplementaires,
}: EditeurFicheLiaisonProps) {
  const consentement = etatConsentementPartage(dossier.consentement, dateCivileAujourdhui());
  if (!consentement.autorise) {
    return (
      <Alert variant="destructive">
        <ShieldAlertIcon aria-hidden />
        <AlertTitle>Fiche de liaison bloquée : consentement insuffisant</AlertTitle>
        <AlertDescription>
          <ul className="list-disc pl-5">
            {consentement.motifs.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
          <p className="mt-2">
            Aucun renseignement ne peut être transmis à un partenaire sans l’accord de la personne.{' '}
            <Link
              className="underline underline-offset-4"
              href={lienFicheDossier(dossier.id, 'consentement')}
            >
              Voir l’onglet Consentement
            </Link>
          </p>
        </AlertDescription>
      </Alert>
    );
  }
  return (
    <Editeur dossier={dossier} orientation={orientation} actionsSupplementaires={actionsSupplementaires} />
  );
}

function Editeur({ dossier, orientation, actionsSupplementaires }: EditeurFicheLiaisonProps) {
  const { acteur, peut, profil, config } = useAuth();
  const confirmer = useConfirmation();
  const contexteDossier = { equipeIds: dossier.equipeIds, beneficiaireUid: dossier.beneficiaireUid };
  const evaluation = useDerniereEvaluation(
    dossier.id,
    peut('dossier.lireSensible', { dossier: contexteDossier }),
  );
  const referent = useDocument(dossier.referentId ? refs.membreEquipe(dossier.referentId) : null);
  const partenaire = useDocument(refs.partenaire(orientation.partenaireId));

  const [options, setOptions] = useState<OptionsFicheLiaison>(OPTIONS_FICHE_DEFAUT);
  const [besoins, setBesoins] = useState('');
  const [texte, setTexte] = useState(orientation.ficheLiaison ?? '');
  const [verifie, setVerifie] = useState(false);
  const [exportEnCours, setExportEnCours] = useState(false);
  const idBesoins = useId();
  const idTexte = useId();
  const idVerifie = useId();

  const besoinsEvaluation = useMemo(() => besoinsDepuisEvaluation(evaluation), [evaluation]);

  const contexte = useMemo<ContexteFicheLiaison>(
    () => ({
      dossierId: dossier.id,
      orientationId: orientation.id,
      partenaireNom: orientation.partenaireNom,
      domaine: orientation.domaine,
      motif: orientation.motif,
      texte,
      injecterBrouillon: (brouillon: string) => {
        setTexte(brouillon.slice(0, 20000));
        setVerifie(false);
      },
    }),
    [dossier.id, orientation.id, orientation.partenaireNom, orientation.domaine, orientation.motif, texte],
  );

  if (!acteur) return null;

  const preRemplir = async () => {
    if (texte.trim()) {
      const ok = await confirmer({
        titre: 'Remplacer le texte actuel ?',
        description: 'Le texte de la fiche sera remplacé par une version pré-remplie à partir du dossier.',
        libelleConfirmer: 'Remplacer',
      });
      if (!ok) return;
    }
    const organisme = config.organisme;
    setTexte(
      genererTexteFicheLiaison(
        {
          date: formaterDate(new Date()),
          organisme: {
            nom: organisme.nom,
            telephone: organisme.telephone,
            courriel: organisme.courriel,
            adresse: organisme.adresse,
          },
          referent: referent.donnees ? nomMembre(referent.donnees) : null,
          redacteur: {
            nom: profil ? `${profil.prenom} ${profil.nom}` : '',
            telephone: profil?.telephone,
            courriel: profil?.courriel,
          },
          partenaire: { nom: orientation.partenaireNom, adresse: partenaire.donnees?.adresse },
          domaine: orientation.domaine,
          motif: orientation.motif,
          besoins,
          personne: personneDepuisDossier(dossier),
        },
        options,
      ),
    );
    setVerifie(false);
  };

  const pret = verifie && texte.trim().length > 0;

  const enregistrer = () => {
    enregistrerFicheLiaison(acteur, dossier.id, orientation.id, texte, { export: false });
    toast.success('Fiche de liaison enregistrée');
  };

  const exporter = async () => {
    setExportEnCours(true);
    try {
      await telechargerFicheLiaisonPdf(texte, nomFichierFicheLiaison(dossier.numero, new Date()));
      enregistrerFicheLiaison(acteur, dossier.id, orientation.id, texte, { export: true });
      toast.success('Fiche de liaison téléchargée');
    } catch {
      toast.error('Le PDF n’a pas pu être généré.');
    } finally {
      setExportEnCours(false);
    }
  };

  return (
    <ContexteEditeur.Provider value={contexte}>
      <div className="flex flex-col gap-5">
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-medium">Renseignements sur la personne à inclure</legend>
          <p className="text-muted-foreground text-xs">
            Le nom et le prénom figurent toujours. Ne cochez que ce qui est strictement nécessaire au
            partenaire.
          </p>
          <div className="grid gap-1 sm:grid-cols-2">
            {(Object.keys(LIBELLES_OPTIONS_FICHE) as (keyof OptionsFicheLiaison)[]).map((cle) => (
              <Label key={cle} className="flex min-h-11 items-center gap-2 font-normal md:min-h-8">
                <Checkbox
                  checked={options[cle]}
                  onCheckedChange={(c) => setOptions((o) => ({ ...o, [cle]: c === true }))}
                />
                {LIBELLES_OPTIONS_FICHE[cle]}
              </Label>
            ))}
          </div>
        </fieldset>

        <div className="flex flex-col gap-2">
          <Label htmlFor={idBesoins}>Besoins à transmettre (facultatif)</Label>
          <Textarea
            id={idBesoins}
            value={besoins}
            onChange={(e) => setBesoins(e.target.value)}
            rows={3}
            maxLength={2000}
          />
          {besoinsEvaluation && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-11 self-start md:h-8"
              onClick={() => setBesoins(besoinsEvaluation)}
            >
              Reprendre les besoins de la dernière évaluation
            </Button>
          )}
        </div>

        <Button
          type="button"
          variant="secondary"
          className="h-11 self-start md:h-9"
          onClick={() => void preRemplir()}
        >
          <WandSparklesIcon aria-hidden /> Pré-remplir la fiche à partir du dossier
        </Button>

        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <Label htmlFor={idTexte}>
              <FileTextIcon aria-hidden className="size-4" /> Texte de la fiche (modifiable)
            </Label>
            {actionsSupplementaires && <div className="flex flex-wrap gap-2">{actionsSupplementaires}</div>}
          </div>
          <Textarea
            id={idTexte}
            value={texte}
            onChange={(e) => {
              setTexte(e.target.value);
              setVerifie(false);
            }}
            rows={16}
            maxLength={20000}
            className="font-mono text-sm"
          />
          <p className="text-muted-foreground text-xs">{texte.length} / 20 000 caractères</p>
        </div>

        <div className="flex items-start gap-2 rounded-lg border p-3">
          <Checkbox
            id={idVerifie}
            checked={verifie}
            onCheckedChange={(c) => setVerifie(c === true)}
            className="mt-0.5"
          />
          <Label htmlFor={idVerifie} className="leading-snug font-normal">
            J’ai relu la fiche et vérifié que le consentement de la personne couvre la transmission de ces
            renseignements à {orientation.partenaireNom}.
          </Label>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row">
          <Button
            type="button"
            variant="outline"
            className="h-11 flex-1 md:h-9"
            disabled={!pret}
            onClick={enregistrer}
          >
            <SaveIcon aria-hidden /> Enregistrer la fiche
          </Button>
          <Button
            type="button"
            className="h-11 flex-1 md:h-9"
            disabled={!pret || exportEnCours}
            onClick={() => void exporter()}
          >
            <DownloadIcon aria-hidden /> {exportEnCours ? 'Génération…' : 'Télécharger le PDF'}
          </Button>
        </div>
        {!verifie && texte.trim().length > 0 && (
          <p className="text-muted-foreground text-xs" aria-live="polite">
            Cochez la vérification du consentement pour enregistrer ou exporter la fiche.
          </p>
        )}
      </div>
    </ContexteEditeur.Provider>
  );
}
