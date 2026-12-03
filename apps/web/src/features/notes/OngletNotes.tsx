'use client';

import type { DossierAvecId } from '@diane/shared';
import { subDays } from 'date-fns';
import { NotebookPenIcon, PlusIcon, SearchXIcon, TriangleAlertIcon } from 'lucide-react';
import { useId, useMemo, useState, type ReactNode } from 'react';

import { AccesRefuse, Chargement, EtatVide, nomMembre, useMembresEquipe } from '@/components/commun';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { useAuth } from '@/lib/auth';
import { dateCivileAujourdhui, formaterDate } from '@/lib/dates';

import { CarteNote } from './CarteNote';
import { FiltresNotesPanneau } from './FiltresNotesPanneau';
import { FormulaireNote } from './FormulaireNote';
import {
  auteursDesNotes,
  etatModification,
  FILTRES_VIDES,
  filtrerNotes,
  grouperParJour,
  lectureAutorisee,
  lectureNotes,
  texteComplement,
  type FiltresNotes,
  type NoteAvecId,
} from './logique';
import { SaisieRapideNote } from './SaisieRapideNote';
import type { ValeursFormulaireNote } from './schemaFormulaire';
import { useMaintenant } from './useMaintenant';
import { useNotesDossier } from './useNotesDossier';

/** Formulaire ouvert dans le panneau latéral. */
type Edition =
  | { type: 'creation'; valeurs?: Partial<ValeursFormulaireNote> }
  | { type: 'modification'; note: NoteAvecId }
  | { type: 'complement'; origine: NoteAvecId };

function libelleJour(jour: string, aujourdhui: string, hier: string): string {
  if (jour === aujourdhui) return 'Aujourd’hui';
  if (jour === hier) return 'Hier';
  return formaterDate(jour, 'EEEE d MMMM yyyy');
}

/**
 * Onglet « Notes » de la fiche dossier : journal chronologique des notes d'intervention (§4.1).
 * `actionsFormulaire` (facultatif) est transmis au formulaire de note (`actionsSupplementaires`).
 */
export function OngletNotes({
  dossier,
  actionsFormulaire,
}: {
  dossier: DossierAvecId;
  actionsFormulaire?: ReactNode;
}) {
  const { acteur, peut } = useAuth();
  const idTitre = useId();
  const uid = acteur?.uid ?? null;
  const contexteDossier = useMemo(
    () => ({ equipeIds: dossier.equipeIds, beneficiaireUid: dossier.beneficiaireUid }),
    [dossier.equipeIds, dossier.beneficiaireUid],
  );
  const lecture = useMemo(
    () =>
      uid
        ? lectureNotes(peut, contexteDossier, uid)
        : { libre: false, equipe: false, confidentielles: false },
    [peut, contexteDossier, uid],
  );
  const { notes, enAttente, chargement, erreur, accesRefuse } = useNotesDossier(dossier.id, uid, lecture);
  const { parUid } = useMembresEquipe({ actif: true });
  const maintenant = useMaintenant();
  const [filtres, setFiltres] = useState<FiltresNotes>(FILTRES_VIDES);
  const [edition, setEdition] = useState<Edition | null>(null);

  // Dossier clos, archivé ou refusé : lecture seule (les règles refusent toute écriture).
  const fige = dossier.statut === 'clos' || dossier.statut === 'archive' || dossier.statut === 'refuse';
  const peutEcrire = !fige && peut('note.ecrire', { dossier: contexteDossier });
  const filtrees = useMemo(() => filtrerNotes(notes, filtres), [notes, filtres]);
  const groupes = useMemo(() => grouperParJour(filtrees), [filtrees]);
  const auteurs = useMemo(() => auteursDesNotes(notes), [notes]);

  if (!acteur || !lectureAutorisee(lecture) || accesRefuse) {
    return (
      <AccesRefuse
        description="Les notes de ce dossier ne sont pas accessibles avec vos droits."
        retour={null}
      />
    );
  }

  // Avant le premier tic d'horloge, les jours s'affichent en toutes lettres (pas de « Aujourd'hui »).
  const aujourdhui = maintenant !== null ? dateCivileAujourdhui(new Date(maintenant)) : '';
  const hier = maintenant !== null ? dateCivileAujourdhui(subDays(new Date(maintenant), 1)) : '';
  const nomsCercle = (n: NoteAvecId) =>
    n.cercle.map((u) =>
      u === n.auteurId ? n.auteurNom : parUid.get(u) ? nomMembre(parUid.get(u)!) : 'membre inactif',
    );

  const titreEdition =
    edition?.type === 'modification'
      ? 'Modifier la note'
      : edition?.type === 'complement'
        ? 'Ajouter un complément'
        : 'Nouvelle note';

  return (
    <section aria-labelledby={idTitre} className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 id={idTitre} className="text-lg font-semibold">
            Journal des notes
          </h2>
          {!chargement && (
            <p className="text-muted-foreground text-sm" aria-live="polite">
              {filtrees.length === notes.length
                ? `${notes.length} note${notes.length > 1 ? 's' : ''}`
                : `${filtrees.length} sur ${notes.length} note${notes.length > 1 ? 's' : ''}`}
            </p>
          )}
        </div>
        {peutEcrire && (
          <Button className="min-h-11 md:min-h-9" onClick={() => setEdition({ type: 'creation' })}>
            <PlusIcon aria-hidden /> Nouvelle note
          </Button>
        )}
      </div>

      {peutEcrire && (
        <SaisieRapideNote
          dossier={dossier}
          surOuvrirComplet={(valeurs) => setEdition({ type: 'creation', valeurs })}
        />
      )}

      <FiltresNotesPanneau
        filtres={filtres}
        onChange={setFiltres}
        auteurs={auteurs}
        avecConfidentialite={lecture.libre || lecture.confidentielles}
      />

      {erreur && (
        <Alert variant="destructive">
          <TriangleAlertIcon aria-hidden />
          <AlertTitle>Une partie du journal n’a pas pu être chargée</AlertTitle>
          <AlertDescription>{erreur.message}</AlertDescription>
        </Alert>
      )}

      {chargement ? (
        <Chargement variante="lignes" libelle="Chargement des notes…" lignes={4} />
      ) : notes.length === 0 ? (
        !erreur && (
          <EtatVide
            icone={NotebookPenIcon}
            titre="Aucune note pour le moment"
            description={
              peutEcrire
                ? 'Consignez le premier échange avec la saisie rapide ou le formulaire complet.'
                : 'Aucune note d’intervention ne vous est accessible dans ce dossier.'
            }
          />
        )
      ) : filtrees.length === 0 ? (
        <EtatVide
          icone={SearchXIcon}
          titre="Aucune note ne correspond à la recherche"
          action={
            <Button variant="outline" onClick={() => setFiltres(FILTRES_VIDES)}>
              Effacer les filtres
            </Button>
          }
        />
      ) : (
        <ol className="space-y-6" aria-label="Notes, de la plus récente à la plus ancienne">
          {groupes.map((g) => (
            <li key={g.jour}>
              <h3 className="bg-background/95 text-muted-foreground sticky top-0 z-10 py-1 text-sm font-semibold backdrop-blur first-letter:uppercase">
                <time dateTime={g.jour}>{libelleJour(g.jour, aujourdhui, hier)}</time>
              </h3>
              <ol className="mt-2 space-y-3">
                {g.notes.map((n) => {
                  const modification =
                    peutEcrire && maintenant !== null ? etatModification(n, acteur.uid, maintenant) : null;
                  return (
                    <li key={n.id}>
                      <CarteNote
                        note={n}
                        enAttente={enAttente.has(n.id)}
                        nomsCercle={nomsCercle(n)}
                        modification={modification}
                        peutCompleter={peutEcrire}
                        surModifier={() => setEdition({ type: 'modification', note: n })}
                        surCompleter={() => setEdition({ type: 'complement', origine: n })}
                      />
                    </li>
                  );
                })}
              </ol>
            </li>
          ))}
        </ol>
      )}

      <Sheet open={edition !== null} onOpenChange={(o) => !o && setEdition(null)}>
        <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-xl">
          <SheetHeader>
            <SheetTitle>{titreEdition}</SheetTitle>
            <SheetDescription>
              {edition?.type === 'modification'
                ? 'Une note reste modifiable par son auteur pendant 24 heures ; elle n’est jamais supprimée.'
                : edition?.type === 'complement'
                  ? 'Le complément est une nouvelle note qui mentionne la note d’origine.'
                  : 'La note est horodatée et rattachée à ce dossier.'}
            </SheetDescription>
          </SheetHeader>
          <div className="px-4 pb-4">
            {edition && (
              <FormulaireNote
                key={edition.type === 'modification' ? edition.note.id : edition.type}
                dossier={dossier}
                note={edition.type === 'modification' ? edition.note : undefined}
                valeursInitiales={
                  edition.type === 'creation'
                    ? edition.valeurs
                    : edition.type === 'complement'
                      ? {
                          modalite: edition.origine.modalite,
                          thematiques: [...edition.origine.thematiques],
                          confidentialite: edition.origine.confidentialite,
                          cercle: edition.origine.cercle.filter((u) => u !== acteur.uid),
                        }
                      : undefined
                }
                contenuInitial={edition.type === 'complement' ? texteComplement(edition.origine) : undefined}
                actionsSupplementaires={actionsFormulaire}
                surTermine={() => setEdition(null)}
                surAnnuler={() => setEdition(null)}
              />
            )}
          </div>
        </SheetContent>
      </Sheet>
    </section>
  );
}
