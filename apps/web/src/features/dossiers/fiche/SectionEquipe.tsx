'use client';

import { LIBELLES_ROLE, type DossierAvecId, type Role } from '@diane/shared';
import { StarIcon, UsersIcon } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

import { nomMembre, SelecteurMembreEquipe, useConfirmation, useMembresEquipe } from '@/components/commun';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';

import { Section } from './composants';
import { enregistrerEquipe } from './donnees';
import type { DroitsFiche } from './droits';
import { equipeApresChangementReferent } from './logique';

/** Rôles pouvant être référent·e ou membre de l'équipe d'un dossier. */
const ROLES_EQUIPE: readonly Role[] = ['intervenant', 'admin', 'superadmin'];

/** Équipe du dossier et référent·e ; modification selon les droits de pilotage. */
export function SectionEquipe({ dossier, droits }: { dossier: DossierAvecId; droits: DroitsFiche }) {
  const { parUid } = useMembresEquipe({ roles: ROLES_EQUIPE });
  const [dialogue, setDialogue] = useState<'equipe' | 'referent' | null>(null);
  const modifiable = !droits.fige && !!droits.uid;
  const libelleMembre = (uid: string) => {
    const m = parUid.get(uid);
    return m ? `${nomMembre(m)} (${LIBELLES_ROLE[m.role]})` : 'Membre inactif ou retiré';
  };
  const membres = [...dossier.equipeIds].sort((a, b) =>
    a === dossier.referentId
      ? -1
      : b === dossier.referentId
        ? 1
        : libelleMembre(a).localeCompare(libelleMembre(b), 'fr-CA'),
  );

  return (
    <Section
      id="equipe"
      titre="Équipe et référent·e"
      description="Les membres de l’équipe accèdent au dossier selon leur rôle."
      actions={
        modifiable && droits.uid ? (
          droits.piloterStatut ? (
            <Button variant="outline" className="min-h-11 md:min-h-8" onClick={() => setDialogue('equipe')}>
              Modifier l’équipe
            </Button>
          ) : droits.piloterReferent ? (
            <Button variant="outline" className="min-h-11 md:min-h-8" onClick={() => setDialogue('referent')}>
              Changer de référent·e
            </Button>
          ) : null
        ) : null
      }
    >
      {membres.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          Aucun membre : le dossier n’a pas encore été attribué.
        </p>
      ) : (
        <ul className="divide-y">
          {membres.map((uid) => (
            <li key={uid} className="flex min-h-11 items-center gap-2 py-2 text-sm">
              {uid === dossier.referentId ? (
                <StarIcon aria-hidden className="text-primary size-4" />
              ) : (
                <UsersIcon aria-hidden className="text-muted-foreground size-4" />
              )}
              <span>{libelleMembre(uid)}</span>
              {uid === dossier.referentId && (
                <span className="text-muted-foreground text-xs">— référent·e</span>
              )}
            </li>
          ))}
        </ul>
      )}
      {droits.uid && dialogue === 'equipe' && (
        <DialogueEquipe dossier={dossier} uid={droits.uid} fermer={() => setDialogue(null)} />
      )}
      {droits.uid && dialogue === 'referent' && (
        <DialogueReferent dossier={dossier} uid={droits.uid} fermer={() => setDialogue(null)} />
      )}
    </Section>
  );
}

/** Pilotage complet : référent·e et membres. */
function DialogueEquipe({
  dossier,
  uid,
  fermer,
}: {
  dossier: DossierAvecId;
  uid: string;
  fermer: () => void;
}) {
  const confirmer = useConfirmation();
  const [referentId, setReferentId] = useState<string | null>(dossier.referentId);
  const [equipeIds, setEquipeIds] = useState<string[]>(dossier.equipeIds);
  const equipeFinale = referentId && !equipeIds.includes(referentId) ? [...equipeIds, referentId] : equipeIds;

  const enregistrer = async () => {
    if (dossier.equipeIds.includes(uid) && !equipeFinale.includes(uid)) {
      const ok = await confirmer({
        titre: 'Vous retirer de l’équipe ?',
        description: 'Vous pourriez perdre l’accès à ce dossier, selon votre rôle.',
        libelleConfirmer: 'Me retirer',
        destructif: true,
      });
      if (!ok) return;
    }
    const changements: string[] = [];
    if (referentId !== dossier.referentId) changements.push('référent·e modifié·e');
    const ajouts = equipeFinale.filter((u) => !dossier.equipeIds.includes(u)).length;
    const retraits = dossier.equipeIds.filter((u) => !equipeFinale.includes(u)).length;
    if (ajouts) changements.push(`${ajouts} ajout(s)`);
    if (retraits) changements.push(`${retraits} retrait(s)`);
    if (changements.length === 0) {
      fermer();
      return;
    }
    enregistrerEquipe({
      dossier,
      uid,
      referentId,
      equipeIds: equipeFinale,
      details: `Équipe : ${changements.join(', ')}`,
    });
    toast.success('Équipe mise à jour');
    fermer();
  };

  return (
    <Dialog open onOpenChange={(o) => !o && fermer()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Modifier l’équipe</DialogTitle>
          <DialogDescription>Le ou la référent·e fait toujours partie de l’équipe.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="grid gap-2">
            <Label htmlFor="referent">Référent·e</Label>
            <SelecteurMembreEquipe
              id="referent"
              libelle="Référent·e"
              roles={ROLES_EQUIPE}
              valeur={referentId}
              onChange={setReferentId}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="equipe">Membres de l’équipe</Label>
            <SelecteurMembreEquipe
              multiple
              id="equipe"
              libelle="Membres de l’équipe"
              roles={ROLES_EQUIPE}
              valeur={equipeFinale}
              onChange={(uids) =>
                setEquipeIds(referentId && !uids.includes(referentId) ? uids.concat(referentId) : uids)
              }
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" className="min-h-11 md:min-h-9" onClick={fermer}>
            Annuler
          </Button>
          <Button className="min-h-11 md:min-h-9" onClick={() => void enregistrer()}>
            Enregistrer
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Accueil : changement de référent·e uniquement (l'équipe ne gagne que le nouveau, ne perd que l'ancien). */
function DialogueReferent({
  dossier,
  uid,
  fermer,
}: {
  dossier: DossierAvecId;
  uid: string;
  fermer: () => void;
}) {
  const [referentId, setReferentId] = useState<string | null>(dossier.referentId);
  const [retirerAncien, setRetirerAncien] = useState(true);
  const change = !!referentId && referentId !== dossier.referentId;

  const enregistrer = () => {
    if (!referentId || !change) return;
    enregistrerEquipe({
      dossier,
      uid,
      referentId,
      equipeIds: equipeApresChangementReferent(
        dossier.equipeIds,
        dossier.referentId,
        referentId,
        retirerAncien,
      ),
      details:
        retirerAncien && dossier.referentId
          ? 'Changement de référent·e (ancien retiré)'
          : 'Changement de référent·e',
    });
    toast.success('Référent·e modifié·e');
    fermer();
  };

  return (
    <Dialog open onOpenChange={(o) => !o && fermer()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Changer de référent·e</DialogTitle>
          <DialogDescription>
            Le ou la nouvel·le référent·e est ajouté·e à l’équipe du dossier.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="grid gap-2">
            <Label htmlFor="nouveau-referent">Nouveau ou nouvelle référent·e</Label>
            <SelecteurMembreEquipe
              id="nouveau-referent"
              libelle="Nouveau ou nouvelle référent·e"
              roles={ROLES_EQUIPE}
              valeur={referentId}
              onChange={setReferentId}
            />
          </div>
          {dossier.referentId && (
            <div className="flex min-h-11 items-start gap-3 md:min-h-8">
              <Checkbox
                id="retirer-ancien"
                checked={retirerAncien}
                onCheckedChange={(v) => setRetirerAncien(v === true)}
                className="mt-0.5"
              />
              <Label htmlFor="retirer-ancien" className="leading-snug font-normal">
                Retirer l’ancien·ne référent·e de l’équipe
              </Label>
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" className="min-h-11 md:min-h-9" onClick={fermer}>
            Annuler
          </Button>
          <Button className="min-h-11 md:min-h-9" onClick={enregistrer} disabled={!change}>
            Enregistrer
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
