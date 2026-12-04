'use client';

import { nomComplet, type AvecId, type Dossier, type ReponseRetraitAccesPortail } from '@diane/shared';
import { ArrowLeftIcon, CheckIcon, SearchIcon, XIcon } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

import { BadgeStatutDossier, DateRelative, RechercheDossier, useConfirmation } from '@/components/commun';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { ErreurApi } from '@/lib/api';
import { useActeur, useAuth } from '@/lib/auth';
import { estEnLigne, useEtatReseau } from '@/lib/hors-ligne';

import {
  fusionnerPreDossier,
  refuserPreDossier,
  validerPreDossier,
  validerPreDossierAvecCompte,
} from './actions';
import { DialogueRefus, DialogueValidation } from './DialoguesPreDossier';
import {
  bilanFusion,
  bilanValidationCompte,
  contextePreDossier,
  estCibleFusionValide,
  messageErreurFusion,
  type BilanTraitement,
  type MotifRefus,
} from './regles';
import {
  SectionBesoins,
  SectionCoordonnees,
  SectionDoublons,
  SectionFoyer,
  SectionIdentite,
  SectionPieces,
} from './SectionsPreDossier';

const CLASSE_BOUTON = 'min-h-11 md:min-h-9';

/**
 * Détail d'un pré-dossier : identité, coordonnées, foyer, besoins exprimés, pièces, doublons potentiels,
 * et actions permises (valider, fusionner, refuser). `onTermine` : la demande a quitté la file.
 */
export function DetailPreDossier({
  dossier,
  onRetour,
  onTermine,
}: {
  dossier: AvecId<Dossier>;
  onRetour: () => void;
  /** `bilan` : bilan d'une fusion ou d'une validation avec compte, à afficher une fois la demande sortie de la file. */
  onTermine: (bilan?: BilanTraitement) => void;
}) {
  const acteur = useActeur();
  const { peut } = useAuth();
  const { enLigne } = useEtatReseau();
  const confirmer = useConfirmation();
  const [dialogue, setDialogue] = useState<'validation' | 'refus' | null>(null);
  const [recherche, setRecherche] = useState(false);
  const [fusion, setFusion] = useState<{ numero: string; pieces: number } | null>(null);
  const [refusEnCours, setRefusEnCours] = useState(false);

  const ctx = contextePreDossier(dossier);
  const peutValider = peut('dossier.piloter', ctx);
  // S-01 c : la fusion modifie le dossier cible → pilotage complet requis (l'API refuse sinon, ex. accueil).
  const peutFusionner = peutValider && peut('dossier.piloter', { ...ctx, pilotage: 'statut' });
  const nom = nomComplet(dossier.identite);

  const fusionner = async (cible: { id: string; numero: string }) => {
    if (fusion) return;
    if (!estEnLigne()) {
      toast.error('La fusion nécessite une connexion Internet.');
      return;
    }
    const ok = await confirmer({
      titre: `Fusionner avec le dossier ${cible.numero} ?`,
      description:
        'Les pièces, le foyer et les besoins exprimés sont repris dans le dossier existant ; la pré-demande est refusée. Son contenu est traité comme non vérifié : les pièces reprises sont masquées au portail avec la mention de leur provenance, le consentement et les messages ne sont pas repris, les rendez-vous réservés en ligne sont annulés. Le compte du portail de la pré-demande est supprimé : pour ouvrir le portail, utilisez ensuite « Créer l’accès au portail » depuis la fiche. Cette opération est irréversible.',
      libelleConfirmer: 'Fusionner',
      destructif: true,
    });
    if (!ok) return;
    setFusion({ numero: cible.numero, pieces: 0 });
    try {
      const resultat = await fusionnerPreDossier(dossier.id, cible, (n) =>
        setFusion({ numero: cible.numero, pieces: n }),
      );
      onTermine(bilanFusion(resultat));
    } catch (e) {
      toast.error('La fusion a échoué.', {
        description: messageErreurFusion(e),
        duration: e instanceof ErreurApi && e.code === 'donnees_incoherentes' ? 15_000 : undefined,
      });
    } finally {
      setFusion(null);
    }
  };

  /** Validation avec compte lié (R-01) : l'erreur d'une étape remonte au dialogue, qui reste ouvert. */
  const validerAvecCompte = async (
    referentId: string,
    retraitPrecedent: ReponseRetraitAccesPortail | null,
  ) => {
    const resultat = await validerPreDossierAvecCompte(dossier, referentId, acteur.uid, retraitPrecedent);
    setDialogue(null);
    const bilan = bilanValidationCompte(resultat);
    toast.success(bilan.titre);
    onTermine(bilan);
  };

  const refuser = async (motif: MotifRefus, precision: string) => {
    setRefusEnCours(true);
    try {
      const { rendezVousAnnules, rendezVousNonVerifies } = await refuserPreDossier(
        dossier,
        motif,
        precision,
        acteur.uid,
      );
      const details = [
        rendezVousAnnules > 0
          ? `${rendezVousAnnules} rendez-vous à venir annulé(s), créneau(x) libéré(s).`
          : '',
        rendezVousNonVerifies
          ? 'Les rendez-vous de la demande n’ont pas pu être vérifiés avec votre profil : signalez-le à l’accueil pour qu’ils soient annulés.'
          : '',
        estEnLigne() ? '' : 'En attente de synchronisation.',
      ].filter(Boolean);
      toast.success(`Pré-dossier ${dossier.numero} refusé.`, {
        description: details.length > 0 ? details.join(' ') : undefined,
      });
      onTermine();
    } finally {
      setRefusEnCours(false);
    }
  };

  return (
    <article aria-labelledby="titre-pre-dossier" className="flex flex-col gap-4">
      <div className="flex flex-col gap-3">
        <Button
          type="button"
          variant="ghost"
          className={`${CLASSE_BOUTON} self-start lg:hidden`}
          onClick={onRetour}
        >
          <ArrowLeftIcon aria-hidden data-icon="inline-start" />
          Retour à la file
        </Button>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex flex-col gap-1">
            <h2 id="titre-pre-dossier" tabIndex={-1} className="text-xl font-semibold outline-none">
              {nom}
            </h2>
            <p className="text-muted-foreground text-sm">
              <span className="font-mono">{dossier.numero}</span> · reçu{' '}
              <DateRelative valeur={dossier.creeLe} />
            </p>
          </div>
          <BadgeStatutDossier statut={dossier.statut} />
        </div>

        {peutValider ? (
          <div className="flex flex-wrap gap-2" role="group" aria-label="Actions sur la demande">
            <Button
              type="button"
              className={CLASSE_BOUTON}
              onClick={() => setDialogue('validation')}
              disabled={!!fusion}
            >
              <CheckIcon aria-hidden data-icon="inline-start" />
              Valider
            </Button>
            {peutFusionner && (
              <Button
                type="button"
                variant="secondary"
                className={CLASSE_BOUTON}
                onClick={() => setRecherche(true)}
                disabled={!!fusion || !enLigne}
              >
                <SearchIcon aria-hidden data-icon="inline-start" />
                Fusionner avec un dossier…
              </Button>
            )}
            <Button
              type="button"
              variant="destructive"
              className={CLASSE_BOUTON}
              onClick={() => setDialogue('refus')}
              disabled={!!fusion || refusEnCours}
            >
              <XIcon aria-hidden data-icon="inline-start" />
              Refuser
            </Button>
          </div>
        ) : (
          <p className="text-muted-foreground text-sm">
            Votre profil permet de consulter cette demande, sans la traiter.
          </p>
        )}
        {peutFusionner && !enLigne && (
          <p className="text-muted-foreground text-sm">La fusion nécessite une connexion Internet.</p>
        )}
        {peutValider && !peutFusionner && (
          <p className="text-muted-foreground text-sm">
            La fusion avec un dossier existant est réservée à l’administration : signalez-lui le doublon.
          </p>
        )}
        {fusion && (
          <p className="flex items-center gap-2 text-sm" role="status" aria-live="polite">
            <Spinner aria-hidden />
            Fusion avec le dossier {fusion.numero} en cours…{' '}
            {fusion.pieces > 0 && `${fusion.pieces} pièce(s) déplacée(s).`}
          </p>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <SectionIdentite dossier={dossier} />
        <SectionCoordonnees dossier={dossier} />
        <SectionFoyer dossierId={dossier.id} />
        <SectionBesoins dossier={dossier} />
        <SectionPieces dossier={dossier} />
        <SectionDoublons
          dossier={dossier}
          fusionPossible={peutFusionner && enLigne && !fusion}
          onFusionner={(c) => void fusionner(c)}
        />
      </div>

      {dialogue === 'validation' && (
        <DialogueValidation
          numero={dossier.numero}
          compteLie={typeof dossier.beneficiaireUid === 'string'}
          venuDuPortail={dossier.canal === 'portail'}
          courrielFiche={dossier.coordonnees.courriel ?? null}
          onFermer={() => setDialogue(null)}
          onValider={(referentId) => {
            void validerPreDossier(dossier, referentId, acteur.uid);
            const details = [
              // T-01 : adresse saisie en ligne par l'auteur de la demande.
              dossier.canal === 'portail'
                ? 'Avant d’ouvrir le portail, confirmez l’adresse courriel de la fiche avec la personne.'
                : '',
              estEnLigne() ? '' : 'En attente de synchronisation.',
            ].filter(Boolean);
            toast.success(`Dossier ${dossier.numero} validé.`, {
              description: details.length > 0 ? details.join(' ') : undefined,
            });
            onTermine();
          }}
          onValiderAvecCompte={validerAvecCompte}
        />
      )}
      <DialogueRefus
        ouvert={dialogue === 'refus'}
        numero={dossier.numero}
        onOuvertChange={(o) => setDialogue(o ? 'refus' : null)}
        onRefuser={(motif, precision) => void refuser(motif, precision)}
      />
      <RechercheDossier
        ouvert={recherche}
        onOuvertChange={setRecherche}
        surSelection={(cible) => {
          setRecherche(false);
          if (!estCibleFusionValide(cible, dossier.id)) {
            toast.error('Ce dossier ne peut pas recevoir de fusion.', {
              description: 'Choisissez un dossier en cours (ni pré-dossier, ni refusé, ni clos, ni archivé).',
            });
            return;
          }
          void fusionner({ id: cible.id, numero: cible.numero });
        }}
      />
    </article>
  );
}
