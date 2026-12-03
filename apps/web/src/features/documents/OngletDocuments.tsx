'use client';

/**
 * Onglet « Documents » de la fiche dossier : pièces justificatives (cahier des charges §3.5, §5.1, §5.2).
 *
 * - Liste temps réel (requête conforme aux droits), filtres, recherche, tri, regroupement par catégorie.
 * - Ajout multicanal (fichiers, glisser-déposer, numérisation) ; hors-ligne : file chiffrée, état visible.
 * - Échéances (badges, encart), demande de pièce au bénéficiaire, validation/refus, aperçu, téléchargement,
 *   suppression du fichier via l'API.
 */
import {
  LIBELLES_CATEGORIE_DOCUMENT,
  type DocumentDossierAvecId,
  type DossierAvecId,
  type SensibiliteDocument,
} from '@diane/shared';
import {
  CloudOffIcon,
  FilePlus2Icon,
  FileQuestionIcon,
  FilesIcon,
  LockIcon,
  RotateCcwIcon,
  SearchXIcon,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';

import {
  AccesRefuse,
  Chargement,
  EtatVide,
  nomMembre,
  useConfirmation,
  useMembresEquipe,
} from '@/components/commun';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { enregistrerSurAppareil, ErreurApi, telechargerFichier } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { dateCivileAujourdhui } from '@/lib/dates';
import { useEtatReseau, useFileTeleversement } from '@/lib/hors-ligne';

import { BarreFiltres } from './composants/BarreFiltres';
import { CartePiece, type ActionPiece } from './composants/CartePiece';
import { DialogueAjoutPieces } from './composants/DialogueAjoutPieces';
import { DialogueMetadonnees } from './composants/DialogueMetadonnees';
import { DialogueRefus } from './composants/DialogueRefus';
import { DialogueTeleverserFichier } from './composants/DialogueTeleverserFichier';
import { EncartAValider, EncartEcheances } from './composants/EncartAlertes';
import { Visionneuse } from './composants/Visionneuse';
import { supprimerFichierPiece, useDocumentsDossier, useDroitsDocuments, validerPiece } from './donnees';
import { etatEcheance, fenetreAlerte, piecesEnAlerte } from './logique/echeances';
import {
  categoriesPermises,
  estAValider,
  etatFichier,
  FILTRES_INITIAUX,
  filtrerEtTrier,
  regrouperParCategorie,
  type Filtres,
} from './logique/etats';
import { useEnvoisEnCours } from './outils/suiviEnvois';

type Dialogue =
  | { type: 'ajout' }
  | { type: 'demande' }
  | { type: 'modifier'; piece: DocumentDossierAvecId }
  | { type: 'refus'; piece: DocumentDossierAvecId }
  | { type: 'televerser'; piece: DocumentDossierAvecId }
  | { type: 'consulter'; piece: DocumentDossierAvecId };

/** Délai avant révocation de l'URL `blob:` d'un téléchargement (le temps que le navigateur l'enregistre). */
const DELAI_REVOCATION_TELECHARGEMENT_MS = 10_000;

const idFile = (dossierId: string, documentId: string) => `${dossierId}/${documentId}`;

/** Onglet « Documents » de la fiche dossier (pièces justificatives). */
export function OngletDocuments({ dossier }: { dossier: DossierAvecId }) {
  const { acteur, config } = useAuth();
  const droits = useDroitsDocuments(dossier);
  const { donnees: pieces, chargement, erreur, accesRefuse } = useDocumentsDossier(dossier.id, droits);
  const { elements: file, relancer, retirer } = useFileTeleversement();
  const envoisEnCours = useEnvoisEnCours();
  const { enLigne } = useEtatReseau();
  const { parUid } = useMembresEquipe({ actif: true });
  const confirmer = useConfirmation();

  const [filtres, setFiltres] = useState<Filtres>(FILTRES_INITIAUX);
  const [regrouper, setRegrouper] = useState(false);
  // Les dialogues sont montés à l'ouverture et démontés à la fermeture : chaque ouverture repart d'un état neuf.
  const [dialogue, setDialogue] = useState<Dialogue | null>(null);
  const ouvrir = setDialogue;
  const surChangementOuvert = (o: boolean) => {
    if (!o) setDialogue(null);
  };

  const peutEcrireClasse = (s: SensibiliteDocument) =>
    s === 'administratif' ? droits.ecrireAdministratif : droits.ecrireSensible;
  const categories = categoriesPermises(peutEcrireClasse);
  const peutAjouter = categories.length > 0;

  const fileDuDossier = useMemo(
    () => new Map(file.filter((e) => e.dossierId === dossier.id).map((e) => [e.documentId, e])),
    [file, dossier.id],
  );
  const echecsEnvoi = [...fileDuDossier.values()].filter((e) => e.erreur !== null || e.bloque);

  const aujourdhui = dateCivileAujourdhui();
  const fenetre = fenetreAlerte(config.securite.alerteExpirationJours);
  const alertes = useMemo(() => piecesEnAlerte(pieces, aujourdhui, fenetre), [pieces, aujourdhui, fenetre]);
  const nombreAValider = pieces.filter(estAValider).length;
  const visibles = useMemo(() => filtrerEtTrier(pieces, filtres), [pieces, filtres]);

  if (!droits.lireAdministratif && !droits.lireSensible) {
    return (
      <AccesRefuse
        description="Vous n’avez pas accès aux pièces justificatives de ce dossier."
        retour={null}
      />
    );
  }
  if (accesRefuse) {
    return (
      <AccesRefuse
        description="L’accès aux pièces justificatives de ce dossier vous a été refusé."
        retour={null}
      />
    );
  }

  const nomDeposant = (piece: DocumentDossierAvecId): string | null => {
    const uid = piece.deposePar ?? (piece.origine === 'equipe' ? piece.creePar : undefined);
    if (!uid) return null;
    if (uid === dossier.beneficiaireUid) return 'La personne accompagnée (portail)';
    const membre = parUid.get(uid);
    return membre ? nomMembre(membre) : null;
  };

  const telecharger = async (piece: DocumentDossierAvecId) => {
    const idToast = toast.loading('Téléchargement en cours…');
    try {
      const fichier = await telechargerFichier(dossier.id, piece.id);
      enregistrerSurAppareil(fichier, piece.fichier?.nomOriginal ?? piece.nom);
      setTimeout(fichier.liberer, DELAI_REVOCATION_TELECHARGEMENT_MS);
      toast.success('Fichier téléchargé', { id: idToast });
    } catch (e) {
      toast.error('Le téléchargement a échoué.', {
        id: idToast,
        description: e instanceof ErreurApi ? e.message : undefined,
      });
    }
  };

  const supprimerFichier = async (piece: DocumentDossierAvecId) => {
    const ok = await confirmer({
      titre: 'Supprimer le fichier ?',
      description: `Le fichier de « ${piece.nom} » sera supprimé définitivement du stockage. La fiche de la pièce reste dans le dossier (sans fichier). Cette action est journalisée et ne peut pas être annulée.`,
      libelleConfirmer: 'Supprimer le fichier',
      destructif: true,
    });
    if (!ok) return;
    try {
      await supprimerFichierPiece(dossier.id, piece.id);
      toast.success('Fichier supprimé', { description: piece.nom });
    } catch (e) {
      toast.error('Le fichier n’a pas pu être supprimé.', {
        description: e instanceof ErreurApi ? e.message : undefined,
      });
    }
  };

  const annulerEnvoi = async (piece: DocumentDossierAvecId) => {
    const ok = await confirmer({
      titre: 'Annuler l’envoi en attente ?',
      description: `La copie chiffrée du fichier de « ${piece.nom} » conservée sur cet appareil sera effacée. La pièce restera sans fichier.`,
      libelleConfirmer: 'Annuler l’envoi',
      libelleAnnuler: 'Conserver',
      destructif: true,
    });
    if (ok) await retirer(idFile(dossier.id, piece.id));
  };

  const surAction = (action: ActionPiece, piece: DocumentDossierAvecId) => {
    switch (action) {
      case 'consulter':
        ouvrir({ type: 'consulter', piece });
        return;
      case 'telecharger':
        void telecharger(piece);
        return;
      case 'modifier':
        ouvrir({ type: 'modifier', piece });
        return;
      case 'valider':
        if (!acteur) return;
        validerPiece(dossier.id, piece, acteur.uid);
        toast.success('Pièce validée', { description: piece.nom });
        return;
      case 'refuser':
        ouvrir({ type: 'refus', piece });
        return;
      case 'televerser':
        ouvrir({ type: 'televerser', piece });
        return;
      case 'supprimerFichier':
        void supprimerFichier(piece);
        return;
      case 'relancerEnvoi':
        void relancer(idFile(dossier.id, piece.id));
        return;
      case 'annulerEnvoi':
        void annulerEnvoi(piece);
        return;
    }
  };

  const carte = (piece: DocumentDossierAvecId) => {
    const elementFile = fileDuDossier.get(piece.id) ?? null;
    return (
      <CartePiece
        key={piece.id}
        piece={piece}
        etatFichier={etatFichier(piece, { envoiEnCours: envoisEnCours.has(piece.id), file: elementFile })}
        echeance={etatEcheance(piece.dateExpiration, aujourdhui, fenetre)}
        erreurEnvoi={elementFile?.erreur ?? null}
        peutEcrire={peutEcrireClasse(piece.sensibilite)}
        enLigne={enLigne}
        surAction={surAction}
      />
    );
  };

  const filtresActifs =
    filtres.recherche.trim() !== '' || filtres.categorie !== 'toutes' || filtres.statut !== 'tous';

  return (
    <section aria-labelledby="titre-pieces" className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h2 id="titre-pieces" className="text-lg font-semibold">
          Pièces justificatives
          {!chargement && (
            <span className="ml-2 text-sm font-normal text-muted-foreground">({pieces.length})</span>
          )}
        </h2>
        {peutAjouter && (
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button type="button" className="min-h-11 md:min-h-9" onClick={() => ouvrir({ type: 'ajout' })}>
              <FilePlus2Icon aria-hidden data-icon="inline-start" />
              Ajouter des pièces
            </Button>
            <Button
              type="button"
              variant="outline"
              className="min-h-11 md:min-h-9"
              onClick={() => ouvrir({ type: 'demande' })}
            >
              <FileQuestionIcon aria-hidden data-icon="inline-start" />
              Demander une pièce
            </Button>
          </div>
        )}
      </div>

      {!enLigne && (
        <Alert role="status">
          <CloudOffIcon aria-hidden />
          <AlertTitle>Hors-ligne</AlertTitle>
          <AlertDescription>
            Les pièces ajoutées sont chiffrées sur cet appareil et envoyées automatiquement au retour du
            réseau. L’aperçu et le téléchargement nécessitent une connexion.
          </AlertDescription>
        </Alert>
      )}

      {echecsEnvoi.length > 0 && (
        <Alert variant="destructive">
          <AlertTitle>
            {echecsEnvoi.length > 1
              ? `${echecsEnvoi.length} fichiers n’ont pas pu être envoyés`
              : 'Un fichier n’a pas pu être envoyé'}
          </AlertTitle>
          <AlertDescription>
            <p>
              Ils restent chiffrés sur cet appareil. Vous pouvez relancer l’envoi ou l’annuler depuis chaque
              pièce.
            </p>
            {enLigne && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="mt-2"
                onClick={() => {
                  for (const e of echecsEnvoi) void relancer(e.id);
                }}
              >
                <RotateCcwIcon aria-hidden data-icon="inline-start" />
                Tout relancer
              </Button>
            )}
          </AlertDescription>
        </Alert>
      )}

      {!droits.lireSensible && (
        <p className="flex items-start gap-2 text-sm text-muted-foreground">
          <LockIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
          Seules les pièces administratives (identité, domicile, consentement) vous sont accessibles ; les
          pièces sensibles de ce dossier ne sont pas affichées.
        </p>
      )}

      {erreur ? (
        <Alert variant="destructive">
          <AlertTitle>Les pièces n’ont pas pu être chargées</AlertTitle>
          <AlertDescription>{erreur.message}</AlertDescription>
        </Alert>
      ) : chargement ? (
        <Chargement variante="lignes" lignes={4} libelle="Chargement des pièces…" />
      ) : pieces.length === 0 ? (
        <EtatVide
          icone={FilesIcon}
          titre="Aucune pièce justificative"
          description={
            peutAjouter
              ? 'Numérisez ou téléversez les pièces de la personne, ou demandez-les-lui via son portail.'
              : 'Aucune pièce ne vous est accessible dans ce dossier.'
          }
          action={
            peutAjouter ? (
              <Button type="button" className="min-h-11 md:min-h-9" onClick={() => ouvrir({ type: 'ajout' })}>
                <FilePlus2Icon aria-hidden data-icon="inline-start" />
                Ajouter des pièces
              </Button>
            ) : undefined
          }
        />
      ) : (
        <>
          <EncartEcheances
            alertes={alertes}
            surAfficher={() => setFiltres({ ...FILTRES_INITIAUX, tri: 'echeance' })}
          />
          <EncartAValider
            nombre={filtres.statut === 'a_valider' ? 0 : nombreAValider}
            surAfficher={() => setFiltres({ ...filtres, statut: 'a_valider' })}
          />
          <BarreFiltres
            filtres={filtres}
            surChangement={setFiltres}
            regrouper={regrouper}
            surRegrouper={setRegrouper}
          />
          <p className="sr-only" aria-live="polite">
            {visibles.length} pièce{visibles.length > 1 ? 's' : ''} affichée{visibles.length > 1 ? 's' : ''}
          </p>
          {visibles.length === 0 ? (
            <EtatVide
              icone={SearchXIcon}
              titre="Aucune pièce ne correspond aux filtres"
              action={
                filtresActifs ? (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setFiltres({ ...FILTRES_INITIAUX, tri: filtres.tri })}
                  >
                    Réinitialiser les filtres
                  </Button>
                ) : undefined
              }
            />
          ) : regrouper ? (
            <div className="space-y-6">
              {regrouperParCategorie(visibles).map((groupe) => (
                <section
                  key={groupe.categorie}
                  aria-labelledby={`groupe-${groupe.categorie}`}
                  className="space-y-2"
                >
                  <h3
                    id={`groupe-${groupe.categorie}`}
                    className="text-sm font-semibold text-muted-foreground"
                  >
                    {LIBELLES_CATEGORIE_DOCUMENT[groupe.categorie]} ({groupe.pieces.length})
                  </h3>
                  <ul className="space-y-2">{groupe.pieces.map(carte)}</ul>
                </section>
              ))}
            </div>
          ) : (
            <ul className="space-y-2" aria-label="Pièces justificatives">
              {visibles.map(carte)}
            </ul>
          )}
        </>
      )}

      {dialogue?.type === 'ajout' && (
        <DialogueAjoutPieces
          dossier={dossier}
          categories={categories}
          ouvert
          surChangementOuvert={surChangementOuvert}
        />
      )}
      {(dialogue?.type === 'demande' || dialogue?.type === 'modifier') && (
        <DialogueMetadonnees
          key={dialogue.type}
          dossier={dossier}
          mode={
            dialogue.type === 'demande'
              ? { type: 'demande' }
              : { type: 'modification', piece: dialogue.piece }
          }
          categories={categories}
          depotPortailActif={config.portail.modules.depotPieces.actif}
          ouvert
          surChangementOuvert={surChangementOuvert}
        />
      )}
      {dialogue?.type === 'refus' && (
        <DialogueRefus
          dossierId={dossier.id}
          piece={dialogue.piece}
          ouvert
          surChangementOuvert={surChangementOuvert}
        />
      )}
      {dialogue?.type === 'televerser' && (
        <DialogueTeleverserFichier
          dossierId={dossier.id}
          piece={dialogue.piece}
          ouvert
          surChangementOuvert={surChangementOuvert}
        />
      )}
      {dialogue?.type === 'consulter' && (
        <Visionneuse
          dossierId={dossier.id}
          piece={dialogue.piece}
          nomDeposant={nomDeposant(dialogue.piece)}
          ouvert
          surChangementOuvert={surChangementOuvert}
          surTelecharger={() => void telecharger(dialogue.piece)}
        />
      )}
    </section>
  );
}
