'use client';

import { LIBELLES_DOMAINE, LIBELLES_STATUT_TACHE, STATUTS_TACHE, type StatutTache } from '@diane/shared';
import { CheckIcon, FolderOpenIcon, PlayIcon } from 'lucide-react';
import Link from 'next/link';
import { useId, useState, type ReactNode } from 'react';
import { toast } from 'sonner';

import { lienFicheDossier, nomMembre, useMembresEquipe } from '@/components/commun';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/lib/auth';
import { formaterDate, formaterDateHeure } from '@/lib/dates';

import { avancerTache, changerStatutTache } from '../donnees';
import { actionsAssigne, estAssigne, peutGererTache, type TacheAvecId } from '../logique';
import { BadgeStatutTache, BadgeTypeTache } from './BadgesTache';

function Ligne({ libelle, children }: { libelle: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-muted-foreground text-sm">{libelle}</dt>
      <dd className="text-base break-words whitespace-pre-wrap">{children}</dd>
    </div>
  );
}

export interface DetailTacheProps {
  tache: TacheAvecId | null;
  onFermer: () => void;
  /** Espace bénévole : uniquement les informations pratiques et le suivi de l'assigné. */
  espaceBenevole?: boolean;
}

/** Détail d'une tâche ou mission, avec les actions permises (assigné, gestionnaire). */
export function DetailTache({ tache, onFermer, espaceBenevole = false }: DetailTacheProps) {
  return (
    <Sheet open={tache !== null} onOpenChange={(o) => !o && onFermer()}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-lg">
        {tache && <ContenuDetail key={tache.id} tache={tache} espaceBenevole={espaceBenevole} />}
      </SheetContent>
    </Sheet>
  );
}

function ContenuDetail({ tache, espaceBenevole }: { tache: TacheAvecId; espaceBenevole: boolean }) {
  const { acteur, peut } = useAuth();
  const { parUid } = useMembresEquipe();
  const [fin, setFin] = useState(false);
  const [commentaire, setCommentaire] = useState('');
  const idCommentaire = useId();
  const idStatut = useId();

  if (!acteur) return null;
  const assigne = estAssigne(acteur, tache);
  const actions = assigne ? actionsAssigne(tache.statut) : [];
  const gestion = !espaceBenevole && peutGererTache(acteur, tache);
  const createur = parUid.get(tache.creePar);
  const mission = tache.type === 'mission_benevole';

  const commencer = () => {
    avancerTache(acteur, tache, 'commencer');
    toast.success(mission ? 'Mission commencée' : 'Tâche commencée');
  };
  const terminer = () => {
    avancerTache(acteur, tache, 'terminer', commentaire);
    toast.success(mission ? 'Mission terminée, merci !' : 'Tâche terminée');
    setFin(false);
  };
  const changerStatut = (statut: StatutTache) => {
    if (statut === tache.statut) return;
    changerStatutTache(acteur, tache, statut);
    toast.success(`Statut modifié : ${LIBELLES_STATUT_TACHE[statut]}`);
  };

  return (
    <>
      <SheetHeader>
        <SheetTitle className="text-lg">{tache.titre}</SheetTitle>
        <SheetDescription className="flex flex-wrap gap-2">
          <BadgeStatutTache statut={tache.statut} />
          <BadgeTypeTache type={tache.type} categorie={tache.categorie} />
        </SheetDescription>
      </SheetHeader>

      <div className="flex flex-col gap-6 px-4 pb-6">
        <dl className="flex flex-col gap-3">
          {tache.debut && <Ligne libelle="Date et heure">{formaterDateHeure(tache.debut)}</Ligne>}
          {tache.echeance && <Ligne libelle="Échéance">{formaterDate(tache.echeance)}</Ligne>}
          {tache.lieu && <Ligne libelle="Lieu">{tache.lieu}</Ligne>}
          {tache.consignes && <Ligne libelle="Consignes">{tache.consignes}</Ligne>}
          {!espaceBenevole && tache.description && <Ligne libelle="Description">{tache.description}</Ligne>}
          {createur && (
            <Ligne libelle={espaceBenevole ? 'Personne responsable' : 'Créée par'}>
              {nomMembre(createur)}
            </Ligne>
          )}
          {!espaceBenevole && (
            <>
              <Ligne libelle="Assignée à">{tache.assigneNoms.join(', ') || '—'}</Ligne>
              {tache.pole && <Ligne libelle="Pôle">{LIBELLES_DOMAINE[tache.pole]}</Ligne>}
            </>
          )}
          {tache.termineLe && <Ligne libelle="Terminée le">{formaterDateHeure(tache.termineLe)}</Ligne>}
          {tache.commentaireAssigne && (
            <Ligne libelle="Commentaire de retour">{tache.commentaireAssigne}</Ligne>
          )}
        </dl>

        {!espaceBenevole && tache.dossierId && peut('dossier.lireBase') && (
          <Button asChild variant="outline" className="h-11 md:h-9">
            <Link href={lienFicheDossier(tache.dossierId)}>
              <FolderOpenIcon aria-hidden /> Ouvrir le dossier lié
            </Link>
          </Button>
        )}

        {actions.length > 0 && !fin && (
          <div className="flex flex-col gap-2 sm:flex-row">
            {actions.includes('commencer') && (
              <Button type="button" variant="outline" className="h-11 flex-1" onClick={commencer}>
                <PlayIcon aria-hidden /> Je commence
              </Button>
            )}
            {actions.includes('terminer') && (
              <Button type="button" className="h-11 flex-1" onClick={() => setFin(true)}>
                <CheckIcon aria-hidden /> Terminé
              </Button>
            )}
          </div>
        )}

        {fin && (
          <form
            className="flex flex-col gap-3 rounded-lg border p-3"
            onSubmit={(e) => {
              e.preventDefault();
              terminer();
            }}
          >
            <Label htmlFor={idCommentaire}>Commentaire de retour (facultatif)</Label>
            <Textarea
              id={idCommentaire}
              value={commentaire}
              maxLength={2000}
              onChange={(e) => setCommentaire(e.target.value)}
              placeholder="Déroulement, difficultés, matériel à prévoir…"
              rows={4}
            />
            <p className="text-muted-foreground text-xs">
              Indiquez seulement ce qui est utile au suivi pratique. N’y inscrivez aucun renseignement
              personnel sur les personnes rencontrées.
            </p>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Button type="submit" className="h-11 flex-1">
                Confirmer la fin
              </Button>
              <Button type="button" variant="outline" className="h-11 flex-1" onClick={() => setFin(false)}>
                Annuler
              </Button>
            </div>
          </form>
        )}

        {gestion && (
          <div className="flex flex-col gap-2">
            <Label htmlFor={idStatut}>Statut (gestion)</Label>
            <Select value={tache.statut} onValueChange={(v) => changerStatut(v as StatutTache)}>
              <SelectTrigger id={idStatut} className="h-11 w-full md:h-9">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {STATUTS_TACHE.map((s) => (
                  <SelectItem key={s} value={s}>
                    {LIBELLES_STATUT_TACHE[s]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-muted-foreground text-xs">
              Les tâches ne sont jamais supprimées : choisissez « Annulée » pour les retirer du suivi.
            </p>
          </div>
        )}
      </div>
    </>
  );
}
