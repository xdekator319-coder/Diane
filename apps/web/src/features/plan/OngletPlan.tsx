'use client';

import type { DossierAvecId, StatutEtape, StatutObjectif } from '@diane/shared';
import { orderBy, query } from 'firebase/firestore';
import { HistoryIcon, ListChecksIcon, PlusIcon, SaveIcon, TargetIcon, TriangleAlertIcon } from 'lucide-react';
import { useId, useMemo, useState, type ReactNode } from 'react';
import { toast } from 'sonner';

import { AccesRefuse, Chargement, EtatVide, useConfirmation } from '@/components/commun';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import { nomCompletProfil, useAuth } from '@/lib/auth';
import { dateCivileAujourdhui } from '@/lib/dates';
import { refs, useCollection } from '@/lib/firestore';
import { estEnLigne } from '@/lib/hors-ligne';

import { CarteObjectif, type ActionsObjectif } from './CarteObjectif';
import {
  changerStatutEtape,
  changerStatutObjectif,
  creerEtape,
  creerObjectif,
  enregistrerRevision,
  modifierEtape,
  modifierObjectif,
  reordonner,
  supprimerEtape,
  supprimerObjectif,
} from './donnees';
import { FormulaireEtape } from './FormulaireEtape';
import { FormulaireObjectif } from './FormulaireObjectif';
import { HistoriqueRevisions } from './HistoriqueRevisions';
import {
  deplacement,
  etapeDepuisSuggestion,
  instantanePlan,
  objectifDepuisSuggestion,
  planTropVolumineux,
  prochainOrdre,
  progressionGlobale,
  trierParOrdre,
  type EtapeAvecId,
  type ObjectifAvecId,
  type ValeursEtape,
  type ValeursObjectif,
} from './logique';
import { usePropositionPlan } from './suggestions';

type Edition =
  | {
      type: 'objectif';
      objectif?: ObjectifAvecId;
      valeurs: ValeursObjectif;
      etapesProposees?: ValeursEtape[];
    }
  | { type: 'etape'; objectif: ObjectifAvecId; etape?: EtapeAvecId; valeurs: ValeursEtape };

const message = (texte: string) =>
  toast.success(texte, { description: estEnLigne() ? undefined : 'Synchronisation au retour du réseau.' });

const ETAPE_VIDE: ValeursEtape = {
  titre: '',
  responsableType: 'intervenant',
  statut: 'a_planifier',
  partageBeneficiaire: false,
};

/**
 * Onglet « Plan » de la fiche dossier : objectifs, étapes, avancement et révisions (§4.2).
 * `actionsSupplementaires` (facultatif) : emplacement dans l'en-tête (ex. « Suggérer avec Ari »).
 */
export function OngletPlan({
  dossier,
  actionsSupplementaires,
}: {
  dossier: DossierAvecId;
  actionsSupplementaires?: ReactNode;
}) {
  const { acteur, profil, peut } = useAuth();
  const confirmer = useConfirmation();
  const idTitre = useId();
  const contexteDossier = { equipeIds: dossier.equipeIds, beneficiaireUid: dossier.beneficiaireUid };
  const peutLire = peut('plan.lire', { dossier: contexteDossier });
  // Dossier clos, archivé ou refusé : lecture seule (les règles refusent toute écriture).
  const fige = dossier.statut === 'clos' || dossier.statut === 'archive' || dossier.statut === 'refuse';
  const peutEcrire = !fige && peut('plan.ecrire', { dossier: contexteDossier });

  const requeteObjectifs = useMemo(
    () => (peutLire ? query(refs.objectifs(dossier.id), orderBy('ordre')) : null),
    [peutLire, dossier.id],
  );
  const requeteEtapes = useMemo(
    () => (peutLire ? query(refs.etapes(dossier.id), orderBy('ordre')) : null),
    [peutLire, dossier.id],
  );
  const objectifsEtat = useCollection(requeteObjectifs);
  const etapesEtat = useCollection(requeteEtapes);

  const objectifs = useMemo(() => trierParOrdre(objectifsEtat.donnees), [objectifsEtat.donnees]);
  const etapesParObjectif = useMemo(() => {
    const parObjectif = new Map<string, EtapeAvecId[]>();
    for (const e of trierParOrdre(etapesEtat.donnees)) {
      parObjectif.set(e.objectifId, [...(parObjectif.get(e.objectifId) ?? []), e]);
    }
    return parObjectif;
  }, [etapesEtat.donnees]);

  const [edition, setEdition] = useState<Edition | null>(null);
  const [revisionOuverte, setRevisionOuverte] = useState(false);
  const [commentaire, setCommentaire] = useState('');
  const [historiqueOuvert, setHistoriqueOuvert] = useState(false);

  // Proposition externe (Ari) : formulaire pré-rempli tant qu'elle n'est ni enregistrée ni écartée.
  const { proposition, retirer } = usePropositionPlan(dossier.id);
  const domaineParDefaut = dossier.domaines[0] ?? 'social';
  const editionProposee = useMemo<Edition | null>(
    () =>
      proposition
        ? {
            type: 'objectif',
            valeurs: objectifDepuisSuggestion(proposition, domaineParDefaut),
            etapesProposees: (proposition.etapes ?? []).map(etapeDepuisSuggestion).filter((e) => e.titre),
          }
        : null,
    [proposition, domaineParDefaut],
  );
  const editionAffichee = edition ?? (peutEcrire ? editionProposee : null);
  const depuisProposition = edition === null && editionAffichee !== null;

  if (!acteur || !peutLire || objectifsEtat.accesRefuse || etapesEtat.accesRefuse) {
    return (
      <AccesRefuse
        description="Le plan d’accompagnement n’est pas accessible avec vos droits."
        retour={null}
      />
    );
  }

  const uid = acteur.uid;
  const aujourdhui = dateCivileAujourdhui();
  const chargement = objectifsEtat.chargement || etapesEtat.chargement;
  const erreur = objectifsEtat.erreur ?? etapesEtat.erreur;
  const toutesEtapes = etapesEtat.donnees;
  const progression = progressionGlobale(objectifs, toutesEtapes, aujourdhui);

  const fermerEdition = () => {
    if (depuisProposition) retirer();
    setEdition(null);
  };

  const validerObjectif = (
    e: Extract<Edition, { type: 'objectif' }>,
    valeurs: ValeursObjectif,
    etapes: ValeursEtape[],
  ) => {
    if (e.objectif) {
      const retraitPartage = e.objectif.partageBeneficiaire && !valeurs.partageBeneficiaire;
      modifierObjectif({
        dossierId: dossier.id,
        objectifId: e.objectif.id,
        valeurs,
        uid,
        etapesARetirerDuPartage: retraitPartage
          ? (etapesParObjectif.get(e.objectif.id) ?? []).filter((x) => x.partageBeneficiaire).map((x) => x.id)
          : [],
      });
      message('Objectif modifié');
    } else {
      creerObjectif({ dossierId: dossier.id, valeurs, ordre: prochainOrdre(objectifs), uid, etapes });
      message(
        etapes.length > 0
          ? `Objectif et ${etapes.length} étape${etapes.length > 1 ? 's' : ''} ajoutés`
          : 'Objectif ajouté',
      );
    }
    fermerEdition();
  };

  const validerEtape = (e: Extract<Edition, { type: 'etape' }>, valeurs: ValeursEtape) => {
    if (e.etape) {
      modifierEtape({ dossierId: dossier.id, etapeId: e.etape.id, valeurs, uid });
      message('Étape modifiée');
    } else {
      creerEtape({
        dossierId: dossier.id,
        objectifId: e.objectif.id,
        valeurs,
        ordre: prochainOrdre(etapesParObjectif.get(e.objectif.id) ?? []),
        uid,
      });
      message('Étape ajoutée');
    }
    fermerEdition();
  };

  const actionsPour = (o: ObjectifAvecId): ActionsObjectif => {
    const etapes = etapesParObjectif.get(o.id) ?? [];
    return {
      modifierObjectif: () =>
        setEdition({
          type: 'objectif',
          objectif: o,
          valeurs: {
            titre: o.titre,
            description: o.description,
            domaine: o.domaine,
            horizon: o.horizon,
            statut: o.statut,
            partageBeneficiaire: o.partageBeneficiaire,
          },
        }),
      changerStatutObjectif: (s: StatutObjectif) => {
        if (s === o.statut) return;
        changerStatutObjectif(dossier.id, o.id, s, uid);
        message('Statut de l’objectif mis à jour');
      },
      deplacerObjectif: (sens) => {
        const ch = deplacement(objectifs, o.id, sens);
        if (ch) reordonner(dossier.id, 'objectif', ch, uid);
      },
      supprimerObjectif: async () => {
        const ok = await confirmer({
          titre: 'Supprimer cet objectif ?',
          description: `« ${o.titre} » et ses ${etapes.length} étape(s) seront supprimés. Pour un objectif qui n’est plus poursuivi, préférez le statut « Abandonné » : il reste visible dans l’historique.`,
          libelleConfirmer: 'Supprimer',
          destructif: true,
        });
        if (!ok) return;
        supprimerObjectif(
          dossier.id,
          o.id,
          etapes.map((e) => e.id),
        );
        message('Objectif supprimé');
      },
      ajouterEtape: () =>
        setEdition({
          type: 'etape',
          objectif: o,
          valeurs: { ...ETAPE_VIDE, partageBeneficiaire: o.partageBeneficiaire },
        }),
      modifierEtape: (e) =>
        setEdition({
          type: 'etape',
          objectif: o,
          etape: e,
          valeurs: {
            titre: e.titre,
            description: e.description,
            responsableType: e.responsableType,
            responsableId: e.responsableId,
            responsableNom: e.responsableNom,
            echeance: e.echeance,
            ressources: e.ressources,
            statut: e.statut,
            partageBeneficiaire: e.partageBeneficiaire,
          },
        }),
      changerStatutEtape: (e, s: StatutEtape) => {
        if (s === e.statut) return;
        changerStatutEtape(dossier.id, e.id, s, uid);
        message('Statut de l’étape mis à jour');
      },
      deplacerEtape: (e, sens) => {
        const ch = deplacement(etapes, e.id, sens);
        if (ch) reordonner(dossier.id, 'etape', ch, uid);
      },
      supprimerEtape: async (e) => {
        const ok = await confirmer({
          titre: 'Supprimer cette étape ?',
          description: `« ${e.titre} » sera supprimée du plan.`,
          libelleConfirmer: 'Supprimer',
          destructif: true,
        });
        if (!ok) return;
        supprimerEtape(dossier.id, e.id);
        message('Étape supprimée');
      },
    };
  };

  const validerRevision = () => {
    enregistrerRevision({
      dossierId: dossier.id,
      instantane: instantanePlan(objectifs, toutesEtapes),
      commentaire,
      uid,
      // S-17 : exactement le « prénom nom » attendu par les règles (aucun trim).
      nom: nomCompletProfil(profil),
    });
    message('Révision du plan enregistrée');
    setCommentaire('');
    setRevisionOuverte(false);
  };

  return (
    <section aria-labelledby={idTitre} className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id={idTitre} className="text-lg font-semibold">
            Plan d’accompagnement
          </h2>
          <p className="text-muted-foreground text-sm">
            Objectifs co-construits avec la personne et étapes concrètes.
          </p>
        </div>
        <div className="flex w-full flex-wrap gap-2 sm:w-auto">
          {actionsSupplementaires}
          <Button variant="outline" className="min-h-11 md:min-h-9" onClick={() => setHistoriqueOuvert(true)}>
            <HistoryIcon aria-hidden /> Historique
          </Button>
          {peutEcrire && (
            <>
              <Button
                variant="outline"
                className="min-h-11 md:min-h-9"
                disabled={chargement || objectifs.length === 0}
                onClick={() => setRevisionOuverte(true)}
              >
                <SaveIcon aria-hidden /> Enregistrer une révision
              </Button>
              <Button
                className="min-h-11 md:min-h-9"
                onClick={() =>
                  setEdition({
                    type: 'objectif',
                    valeurs: {
                      titre: '',
                      domaine: domaineParDefaut,
                      horizon: 'court',
                      statut: 'actif',
                      partageBeneficiaire: false,
                    },
                  })
                }
              >
                <PlusIcon aria-hidden /> Ajouter un objectif
              </Button>
            </>
          )}
        </div>
      </div>

      {!peutEcrire && (
        <p className="text-muted-foreground rounded-md border border-dashed px-3 py-2 text-sm">
          Consultation seule : vos droits ne permettent pas de modifier ce plan.
        </p>
      )}

      {erreur && (
        <Alert variant="destructive">
          <TriangleAlertIcon aria-hidden />
          <AlertTitle>Le plan n’a pas pu être chargé entièrement</AlertTitle>
          <AlertDescription>{erreur.message}</AlertDescription>
        </Alert>
      )}

      {chargement ? (
        <Chargement variante="lignes" lignes={4} libelle="Chargement du plan…" />
      ) : objectifs.length === 0 ? (
        !erreur && (
          <EtatVide
            icone={TargetIcon}
            titre="Aucun objectif pour le moment"
            description={
              peutEcrire
                ? 'Définissez avec la personne ses objectifs à court, moyen et long terme, puis découpez-les en étapes.'
                : 'Le plan d’accompagnement n’a pas encore été élaboré.'
            }
          />
        )
      ) : (
        <>
          {progression && (
            <div className="bg-card space-y-2 rounded-lg border p-3 sm:p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="flex items-center gap-2 text-sm font-medium">
                  <ListChecksIcon aria-hidden className="size-4" /> Progression globale
                </p>
                <p className="text-2xl font-semibold">{progression.pourcentage} %</p>
              </div>
              <Progress
                value={progression.pourcentage}
                aria-label="Progression globale du plan"
                aria-valuetext={`${progression.pourcentage} %`}
                className="h-2.5"
              />
              <p className="text-muted-foreground text-xs">
                {progression.objectifsAtteints} objectif{progression.objectifsAtteints > 1 ? 's' : ''} atteint
                {progression.objectifsAtteints > 1 ? 's' : ''} sur {progression.objectifs} ·{' '}
                {progression.atteintes} étape
                {progression.atteintes > 1 ? 's' : ''} sur {progression.total}
                {progression.enRetard > 0 && (
                  <span className="text-destructive font-medium"> · {progression.enRetard} en retard</span>
                )}
              </p>
            </div>
          )}
          <ol className="space-y-4" aria-label="Objectifs du plan">
            {objectifs.map((o, i) => (
              <li key={o.id}>
                <CarteObjectif
                  objectif={o}
                  etapes={etapesParObjectif.get(o.id) ?? []}
                  aujourdhui={aujourdhui}
                  premier={i === 0}
                  dernier={i === objectifs.length - 1}
                  actions={peutEcrire ? actionsPour(o) : undefined}
                />
              </li>
            ))}
          </ol>
        </>
      )}

      {/* Formulaires (objectif / étape) */}
      <Sheet open={editionAffichee !== null} onOpenChange={(o) => !o && fermerEdition()}>
        <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-xl">
          <SheetHeader>
            <SheetTitle>
              {editionAffichee?.type === 'etape'
                ? editionAffichee.etape
                  ? 'Modifier l’étape'
                  : 'Nouvelle étape'
                : editionAffichee?.objectif
                  ? 'Modifier l’objectif'
                  : depuisProposition
                    ? 'Objectif proposé'
                    : 'Nouvel objectif'}
            </SheetTitle>
            <SheetDescription>
              {editionAffichee?.type === 'etape'
                ? `Objectif : ${editionAffichee.objectif.titre}`
                : depuisProposition
                  ? 'Proposition à relire et à ajuster avec la personne avant de l’enregistrer.'
                  : 'Un objectif personnalisé, défini en accord avec la personne accompagnée.'}
            </SheetDescription>
          </SheetHeader>
          <div className="px-4 pb-4">
            {editionAffichee?.type === 'objectif' && (
              <FormulaireObjectif
                key={editionAffichee.objectif?.id ?? (depuisProposition ? 'proposition' : 'nouveau')}
                valeursInitiales={editionAffichee.valeurs}
                modification={!!editionAffichee.objectif}
                etapesProposees={editionAffichee.etapesProposees}
                surValider={(v, etapes) => validerObjectif(editionAffichee, v, etapes)}
                surAnnuler={fermerEdition}
              />
            )}
            {editionAffichee?.type === 'etape' && (
              <FormulaireEtape
                key={editionAffichee.etape?.id ?? `nouvelle-${editionAffichee.objectif.id}`}
                valeursInitiales={editionAffichee.valeurs}
                modification={!!editionAffichee.etape}
                objectifPartage={editionAffichee.objectif.partageBeneficiaire}
                surValider={(v) => validerEtape(editionAffichee, v)}
                surAnnuler={fermerEdition}
              />
            )}
          </div>
        </SheetContent>
      </Sheet>

      {/* Révision */}
      <Dialog open={revisionOuverte} onOpenChange={setRevisionOuverte}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Enregistrer une révision du plan</DialogTitle>
            <DialogDescription>
              L’état actuel des objectifs et des étapes est conservé tel quel ; il pourra être comparé aux
              révisions suivantes.
            </DialogDescription>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              validerRevision();
            }}
          >
            <div className="space-y-1.5">
              <Label htmlFor={`${idTitre}-commentaire`}>Commentaire</Label>
              <Textarea
                id={`${idTitre}-commentaire`}
                rows={4}
                maxLength={2000}
                value={commentaire}
                onChange={(e) => setCommentaire(e.target.value)}
                placeholder="Ex. : bilan à 3 mois avec la personne, objectifs ajustés."
                className="text-base md:text-sm"
              />
            </div>
            {planTropVolumineux(objectifs.length, toutesEtapes.length) && (
              <p className="text-destructive text-sm">
                Le plan est très volumineux : seuls les 200 premiers objectifs et 1 000 premières étapes
                seront conservés dans la révision.
              </p>
            )}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                className="min-h-11 md:min-h-9"
                onClick={() => setRevisionOuverte(false)}
              >
                Annuler
              </Button>
              <Button type="submit" className="min-h-11 md:min-h-9">
                Enregistrer la révision
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Historique */}
      <Sheet open={historiqueOuvert} onOpenChange={setHistoriqueOuvert}>
        <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-xl">
          <SheetHeader>
            <SheetTitle>Historique des révisions</SheetTitle>
            <SheetDescription>Comparez l’évolution du plan d’une révision à l’autre.</SheetDescription>
          </SheetHeader>
          <div className="px-4 pb-4">
            {historiqueOuvert && (
              <HistoriqueRevisions
                dossierId={dossier.id}
                planActuel={instantanePlan(objectifs, toutesEtapes)}
              />
            )}
          </div>
        </SheetContent>
      </Sheet>
    </section>
  );
}
