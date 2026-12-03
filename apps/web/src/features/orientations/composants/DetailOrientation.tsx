'use client';

import {
  LIBELLES_DOMAINE,
  LIBELLES_STATUT_ORIENTATION,
  type DossierAvecId,
  type StatutOrientation,
} from '@diane/shared';
import { FileTextIcon, ShieldCheckIcon } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { toast } from 'sonner';

import { nomMembre, useMembresEquipe } from '@/components/commun';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import { BoutonsContact } from '@/features/partenaires';
import { useAuth } from '@/lib/auth';
import { formaterDate, formaterDateHeure } from '@/lib/dates';
import { refs, useDocument } from '@/lib/firestore';

import { changerStatutOrientation, enregistrerRetour } from '../donnees';
import { estStatutFinal, historiqueChronologique, statutsSuivants, type OrientationAvecId } from '../logique';
import { BadgeStatutOrientation } from './BadgeStatutOrientation';
import { EditeurFicheLiaison } from './EditeurFicheLiaison';

export interface DetailOrientationProps {
  dossier: DossierAvecId;
  orientation: OrientationAvecId | null;
  onFermer: () => void;
  /** Point d'extension transmis à l'éditeur de fiche de liaison. */
  actionsFicheLiaison?: ReactNode;
}

/** Détail d'une orientation : partenaire, suivi du statut, retour d'information, historique, fiche de liaison. */
export function DetailOrientation({
  dossier,
  orientation,
  onFermer,
  actionsFicheLiaison,
}: DetailOrientationProps) {
  return (
    <Sheet open={orientation !== null} onOpenChange={(o) => !o && onFermer()}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-lg">
        {orientation && (
          <Contenu
            key={orientation.id}
            dossier={dossier}
            orientation={orientation}
            actionsFicheLiaison={actionsFicheLiaison}
          />
        )}
      </SheetContent>
    </Sheet>
  );
}

function Rubrique({ titre, children }: { titre: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1.5">
      <h3 className="text-muted-foreground text-sm font-medium">{titre}</h3>
      {children}
    </section>
  );
}

function Contenu({
  dossier,
  orientation,
  actionsFicheLiaison,
}: {
  dossier: DossierAvecId;
  orientation: OrientationAvecId;
  actionsFicheLiaison?: ReactNode;
}) {
  const { acteur, peut } = useAuth();
  const { parUid } = useMembresEquipe({ actif: true });
  const partenaire = useDocument(refs.partenaire(orientation.partenaireId));
  const [nouveauStatut, setNouveauStatut] = useState<StatutOrientation | ''>('');
  const [noteStatut, setNoteStatut] = useState('');
  const [retour, setRetour] = useState(orientation.retour ?? '');
  const [ficheOuverte, setFicheOuverte] = useState(false);
  const idStatut = useId();
  const idNote = useId();
  const idRetour = useId();

  if (!acteur) return null;
  const fige = dossier.statut === 'clos' || dossier.statut === 'archive' || dossier.statut === 'refuse';
  const ecriture =
    !fige &&
    peut('orientation.ecrire', {
      dossier: { equipeIds: dossier.equipeIds, beneficiaireUid: dossier.beneficiaireUid },
    });
  const suivants = statutsSuivants(orientation.statut);
  const p = partenaire.donnees;

  const appliquerStatut = () => {
    if (!nouveauStatut) return;
    const ok = changerStatutOrientation(acteur, dossier.id, orientation, nouveauStatut, noteStatut);
    if (!ok) {
      toast.error('Ce changement de statut n’est pas permis.');
      return;
    }
    if (noteStatut.trim()) setRetour(noteStatut.trim());
    toast.success(`Statut : ${LIBELLES_STATUT_ORIENTATION[nouveauStatut]}`);
    setNouveauStatut('');
    setNoteStatut('');
  };

  return (
    <>
      <SheetHeader>
        <SheetTitle className="text-lg">{orientation.partenaireNom}</SheetTitle>
        <SheetDescription className="flex flex-wrap gap-2">
          <BadgeStatutOrientation statut={orientation.statut} />
          <Badge variant="outline">{LIBELLES_DOMAINE[orientation.domaine]}</Badge>
        </SheetDescription>
      </SheetHeader>

      <div className="flex flex-col gap-6 px-4 pb-6">
        <Rubrique titre="Envoyée le">
          <p>{formaterDate(orientation.dateEnvoi)}</p>
        </Rubrique>
        <Rubrique titre="Motif">
          <p className="break-words whitespace-pre-wrap">{orientation.motif}</p>
        </Rubrique>

        {p && (
          <Rubrique titre="Joindre le partenaire">
            {!p.actif && (
              <p className="text-muted-foreground text-sm">Ce partenaire est désactivé dans l’annuaire.</p>
            )}
            <BoutonsContact telephone={p.telephone} courriel={p.courriel} nom={p.nom} />
            {p.contacts.length > 0 && (
              <ul className="flex flex-col gap-2 pt-1">
                {p.contacts.map((c, i) => (
                  <li key={`${c.nom}-${i}`} className="flex flex-col gap-1">
                    <span className="text-sm">
                      {c.nom}
                      {c.fonction ? ` — ${c.fonction}` : ''}
                    </span>
                    <BoutonsContact telephone={c.telephone} courriel={c.courriel} nom={c.nom} />
                  </li>
                ))}
              </ul>
            )}
            {p.criteresAdmissibilite && (
              <p className="text-muted-foreground pt-1 text-sm whitespace-pre-wrap">
                Admissibilité : {p.criteresAdmissibilite}
              </p>
            )}
          </Rubrique>
        )}

        {ecriture && !estStatutFinal(orientation.statut) && (
          <section className="flex flex-col gap-3 rounded-lg border p-3">
            <h3 className="font-medium">Suivi du statut</h3>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={idStatut}>Nouveau statut</Label>
              <Select value={nouveauStatut} onValueChange={(v) => setNouveauStatut(v as StatutOrientation)}>
                <SelectTrigger id={idStatut} className="h-11 w-full md:h-9">
                  <SelectValue placeholder="Choisir…" />
                </SelectTrigger>
                <SelectContent>
                  {suivants.map((s) => (
                    <SelectItem key={s} value={s}>
                      {LIBELLES_STATUT_ORIENTATION[s]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={idNote}>Retour d’information (facultatif)</Label>
              <Textarea
                id={idNote}
                value={noteStatut}
                onChange={(e) => setNoteStatut(e.target.value)}
                rows={3}
                maxLength={2000}
                placeholder="Réponse du partenaire, délai annoncé, prochaine étape…"
              />
            </div>
            <Button type="button" className="h-11 md:h-9" disabled={!nouveauStatut} onClick={appliquerStatut}>
              Mettre à jour le statut
            </Button>
          </section>
        )}

        <Rubrique titre="Retour d’information">
          {ecriture ? (
            <div className="flex flex-col gap-2">
              <Label htmlFor={idRetour} className="sr-only">
                Retour d’information
              </Label>
              <Textarea
                id={idRetour}
                value={retour}
                onChange={(e) => setRetour(e.target.value)}
                rows={3}
                maxLength={2000}
              />
              <Button
                type="button"
                variant="outline"
                className="h-11 self-start md:h-8"
                disabled={retour.trim() === (orientation.retour ?? '').trim()}
                onClick={() => {
                  enregistrerRetour(acteur, dossier.id, orientation.id, retour);
                  toast.success('Retour enregistré');
                }}
              >
                Enregistrer le retour
              </Button>
            </div>
          ) : (
            <p className="whitespace-pre-wrap">{orientation.retour || '—'}</p>
          )}
        </Rubrique>

        <Rubrique titre="Fiche de liaison">
          <p className="flex items-center gap-1.5 text-sm">
            {orientation.consentementVerifie ? (
              <>
                <ShieldCheckIcon aria-hidden className="size-4" /> Consentement vérifié lors de la dernière
                fiche.
              </>
            ) : (
              'Aucune fiche de liaison produite.'
            )}
          </p>
          {ecriture && (
            <Button
              type="button"
              variant="outline"
              className="h-11 self-start md:h-9"
              onClick={() => setFicheOuverte(true)}
            >
              <FileTextIcon aria-hidden />{' '}
              {orientation.ficheLiaison ? 'Ouvrir la fiche de liaison' : 'Préparer la fiche de liaison'}
            </Button>
          )}
        </Rubrique>

        <Rubrique titre="Historique">
          <ol className="flex flex-col gap-2 border-l pl-4">
            {historiqueChronologique(orientation.historiqueStatuts).map((h, i) => {
              const auteur = parUid.get(h.par);
              return (
                <li key={`${h.statut}-${i}`} className="flex flex-col gap-0.5">
                  <span className="text-sm font-medium">{LIBELLES_STATUT_ORIENTATION[h.statut]}</span>
                  <span className="text-muted-foreground text-xs">
                    {formaterDateHeure(h.date)}
                    {auteur ? ` · ${nomMembre(auteur)}` : ''}
                  </span>
                </li>
              );
            })}
          </ol>
        </Rubrique>
      </div>

      <Dialog open={ficheOuverte} onOpenChange={setFicheOuverte}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Fiche de liaison — {orientation.partenaireNom}</DialogTitle>
            <DialogDescription>
              Pré-remplie à partir du dossier avec le strict nécessaire ; relisez et modifiez avant tout
              envoi.
            </DialogDescription>
          </DialogHeader>
          <EditeurFicheLiaison
            dossier={dossier}
            orientation={orientation}
            actionsSupplementaires={actionsFicheLiaison}
          />
        </DialogContent>
      </Dialog>
    </>
  );
}
