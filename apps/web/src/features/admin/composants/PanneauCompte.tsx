'use client';

import {
  estPersonnel,
  LIBELLES_DOMAINE,
  LIBELLES_ROLE,
  type AvecId,
  type RolePersonnel,
  type Utilisateur,
} from '@diane/shared';
import { KeyRoundIcon, MailIcon, PowerIcon, ShieldAlertIcon, UserCogIcon } from 'lucide-react';
import { useId, useState } from 'react';
import { toast } from 'sonner';

import { BadgeRole, DateRelative, useConfirmation } from '@/components/commun';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Spinner } from '@/components/ui/spinner';
import { formaterDateHeure } from '@/lib/dates';

import { genererLienMotDePasse, messageErreur, modifierCompte, reinitialiserMfa } from '../donnees';
import { nomCompte, restrictionsCompte } from '../logique/comptes';
import {
  differencesMatrice,
  normaliserPoles,
  ouvreNotesConfidentielles,
  permissionsDepuis,
  validerMatrice,
} from '../logique/permissions';
import { EditeurPermissions, type MatricePermissions } from './EditeurPermissions';

type Action = 'role' | 'permissions' | 'actif' | 'mfa' | 'lien';

export interface PanneauCompteProps {
  compte: AvecId<Utilisateur> | null;
  onFermer: () => void;
  acteurUid: string;
  superadminsActifs: number;
  surLien: (lien: string) => void;
}

/** Fiche d'un compte : rôle, matrice de permissions (admin), état, 2FA et lien de mot de passe. */
export function PanneauCompte({
  compte,
  onFermer,
  acteurUid,
  superadminsActifs,
  surLien,
}: PanneauCompteProps) {
  return (
    <Sheet open={compte !== null} onOpenChange={(o) => !o && onFermer()}>
      <SheetContent className="w-full overflow-y-auto data-[side=right]:w-full data-[side=right]:sm:max-w-3xl!">
        {compte && (
          <ContenuCompte
            // Réinitialise les brouillons après chaque enregistrement (le document change en temps réel).
            key={`${compte.id}:${compte.modifieLe?.seconds ?? 0}:${compte.modifieLe?.nanoseconds ?? 0}`}
            compte={compte}
            acteurUid={acteurUid}
            superadminsActifs={superadminsActifs}
            surLien={surLien}
          />
        )}
      </SheetContent>
    </Sheet>
  );
}

function ContenuCompte({
  compte,
  acteurUid,
  superadminsActifs,
  surLien,
}: Omit<PanneauCompteProps, 'compte' | 'onFermer'> & { compte: AvecId<Utilisateur> }) {
  const confirmer = useConfirmation();
  const base = useId();
  const restrictions = restrictionsCompte(acteurUid, compte, superadminsActifs);
  const [enCours, setEnCours] = useState<Action | null>(null);
  const [nouveauRole, setNouveauRole] = useState<RolePersonnel | null>(null);
  const matriceEnregistree: MatricePermissions = {
    permissions: permissionsDepuis(compte.permissions),
    poles: normaliserPoles(compte.poles),
  };
  const [matrice, setMatrice] = useState<MatricePermissions>(matriceEnregistree);
  const differences = differencesMatrice(matriceEnregistree, matrice);
  const matriceValide = validerMatrice(matrice.permissions, matrice.poles).valide;
  const nom = nomCompte(compte);
  const personnel = estPersonnel(compte.role);

  const executer = async (action: Action, operation: () => Promise<void>, succes: string) => {
    setEnCours(action);
    try {
      await operation();
      toast.success(succes);
    } catch (e) {
      toast.error(messageErreur(e));
    } finally {
      setEnCours(null);
    }
  };

  const changerRole = async () => {
    if (!nouveauRole || nouveauRole === compte.role) return;
    const ok = await confirmer({
      titre: `Changer le rôle de ${nom} ?`,
      description: (
        <>
          {LIBELLES_ROLE[compte.role]} → <strong>{LIBELLES_ROLE[nouveauRole]}</strong>.{' '}
          {nouveauRole === 'superadmin'
            ? 'Ce compte obtiendra un accès complet, y compris l’administration système.'
            : nouveauRole === 'admin'
              ? 'Le compte démarrera sans aucune permission : configurez ensuite sa matrice.'
              : compte.role === 'admin'
                ? 'Sa matrice de permissions sera supprimée.'
                : 'Ses accès changeront immédiatement.'}{' '}
          Le changement est journalisé et prend effet en temps réel.
        </>
      ),
      libelleConfirmer: 'Changer le rôle',
      destructif: true,
    });
    if (!ok) return;
    await executer('role', () => modifierCompte(compte.id, { role: nouveauRole }), 'Rôle modifié.');
    setNouveauRole(null);
  };

  const enregistrerMatrice = async () => {
    if (differences.length === 0 || !matriceValide) return;
    const ouvreConfidentiel =
      ouvreNotesConfidentielles(matrice.permissions) &&
      !ouvreNotesConfidentielles(matriceEnregistree.permissions);
    const ok = await confirmer({
      titre: ouvreConfidentiel
        ? 'Accorder l’accès aux notes confidentielles ?'
        : 'Enregistrer les permissions ?',
      description: (
        <>
          {ouvreConfidentiel && (
            <span className="text-destructive mb-2 block font-medium">
              Ce profil pourra lire toutes les notes psychosociales confidentielles. Confirmez l’habilitation
              explicite.
            </span>
          )}
          <span className="block">Modifications pour {nom} :</span>
          <span className="mt-1 block">
            {differences.map((d) => (
              <span key={d} className="block">
                • {d}
              </span>
            ))}
          </span>
        </>
      ),
      libelleConfirmer: ouvreConfidentiel ? 'Accorder et enregistrer' : 'Enregistrer',
      destructif: ouvreConfidentiel,
    });
    if (!ok) return;
    await executer(
      'permissions',
      () => modifierCompte(compte.id, { permissions: matrice.permissions, poles: matrice.poles }),
      'Permissions enregistrées.',
    );
  };

  const basculerActif = async () => {
    const desactiver = compte.actif;
    const ok = await confirmer({
      titre: desactiver ? `Désactiver le compte de ${nom} ?` : `Réactiver le compte de ${nom} ?`,
      description: desactiver
        ? 'La personne sera déconnectée de toutes ses sessions et ne pourra plus se connecter. Ses données et son historique sont conservés.'
        : 'La personne pourra de nouveau se connecter avec ses accès actuels.',
      libelleConfirmer: desactiver ? 'Désactiver le compte' : 'Réactiver le compte',
      destructif: desactiver,
    });
    if (!ok) return;
    await executer(
      'actif',
      () => modifierCompte(compte.id, { actif: !desactiver }),
      desactiver ? 'Compte désactivé.' : 'Compte réactivé.',
    );
  };

  const reinitialiser2fa = async () => {
    const ok = await confirmer({
      titre: `Réinitialiser la validation en deux étapes de ${nom} ?`,
      description:
        'Ses seconds facteurs seront retirés et toutes ses sessions révoquées. À sa prochaine connexion, elle devra réinscrire une application d’authentification. Vérifiez d’abord l’identité de la personne qui le demande.',
      libelleConfirmer: 'Réinitialiser le 2FA',
      destructif: true,
    });
    if (!ok) return;
    await executer('mfa', () => reinitialiserMfa(compte.id), 'Validation en deux étapes réinitialisée.');
  };

  const renvoyerLien = async () => {
    const ok = await confirmer({
      titre: 'Envoyer le courriel de définition du mot de passe ?',
      description: `Un courriel sera envoyé à ${compte.courriel}. Le lien n’est jamais affiché ici. Le mot de passe actuel reste valable tant qu’un nouveau n’est pas défini.`,
      libelleConfirmer: 'Envoyer le courriel',
    });
    if (!ok) return;
    setEnCours('lien');
    try {
      const r = await genererLienMotDePasse(compte.id);
      if (r.courrielEnvoye) toast.success(`Un courriel a été envoyé à ${r.courriel ?? compte.courriel}.`);
      // Développement (émulateur) uniquement : l'API ne renvoie jamais le lien en production.
      if (r.lien) surLien(r.lien);
      else if (!r.courrielEnvoye) toast.error('Le courriel n’a pas pu être envoyé. Réessayez plus tard.');
    } catch (e) {
      toast.error(messageErreur(e, 'Le lien n’a pas pu être généré.'));
    } finally {
      setEnCours(null);
    }
  };

  const occupe = enCours !== null;

  return (
    <div className="flex flex-col gap-5 p-4 pt-0">
      <SheetHeader className="px-0">
        <SheetTitle className="pr-8">{nom}</SheetTitle>
        <SheetDescription className="break-all">{compte.courriel}</SheetDescription>
        <div className="flex flex-wrap items-center gap-2">
          <BadgeRole role={compte.role} />
          <Badge variant={compte.actif ? 'secondary' : 'destructive'}>
            {compte.actif ? 'Actif' : 'Désactivé'}
          </Badge>
        </div>
      </SheetHeader>

      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-muted-foreground">Dernière connexion</dt>
        <dd>{compte.derniereConnexion ? <DateRelative valeur={compte.derniereConnexion} /> : 'Jamais'}</dd>
        <dt className="text-muted-foreground">Compte créé le</dt>
        <dd>{formaterDateHeure(compte.creeLe)}</dd>
        {compte.telephone && (
          <>
            <dt className="text-muted-foreground">Téléphone</dt>
            <dd>{compte.telephone}</dd>
          </>
        )}
        {compte.role === 'admin' && (
          <>
            <dt className="text-muted-foreground">Pôles</dt>
            <dd>{matriceEnregistree.poles.map((d) => LIBELLES_DOMAINE[d]).join(', ') || 'Aucun'}</dd>
          </>
        )}
        <dt className="text-muted-foreground">Identifiant</dt>
        <dd className="font-mono text-xs break-all">{compte.id}</dd>
      </dl>

      {restrictions.raison && (
        <Alert>
          <ShieldAlertIcon aria-hidden />
          <AlertDescription>{restrictions.raison}</AlertDescription>
        </Alert>
      )}

      {personnel && (
        <section aria-labelledby={`${base}-role`} className="flex flex-col gap-2">
          <h3 id={`${base}-role`} className="flex items-center gap-2 font-medium">
            <UserCogIcon aria-hidden className="size-4" /> Rôle
          </h3>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
            <div className="flex flex-1 flex-col gap-1.5">
              <Label htmlFor={`${base}-select-role`}>Nouveau rôle</Label>
              <Select
                value={nouveauRole ?? compte.role}
                onValueChange={(v) => setNouveauRole(v as RolePersonnel)}
                disabled={!restrictions.roleModifiable || occupe}
              >
                <SelectTrigger id={`${base}-select-role`} className="h-11 w-full md:h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {restrictions.rolesProposes.map((r) => (
                    <SelectItem key={r} value={r}>
                      {LIBELLES_ROLE[r]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Button
              type="button"
              className="h-11 md:h-9"
              onClick={() => void changerRole()}
              disabled={!restrictions.roleModifiable || occupe || !nouveauRole || nouveauRole === compte.role}
            >
              {enCours === 'role' && <Spinner aria-hidden />}
              Changer le rôle
            </Button>
          </div>
        </section>
      )}

      {compte.role === 'admin' && (
        <section aria-labelledby={`${base}-matrice`} className="flex flex-col gap-3">
          <Separator />
          <h3 id={`${base}-matrice`} className="font-medium">
            Matrice de permissions
          </h3>
          <EditeurPermissions valeur={matrice} onChange={setMatrice} desactive={occupe} />
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              className="h-11 md:h-9"
              onClick={() => void enregistrerMatrice()}
              disabled={occupe || differences.length === 0 || !matriceValide}
            >
              {enCours === 'permissions' && <Spinner aria-hidden />}
              Enregistrer les permissions
            </Button>
            <Button
              type="button"
              variant="outline"
              className="h-11 md:h-9"
              onClick={() => setMatrice(matriceEnregistree)}
              disabled={occupe || differences.length === 0}
            >
              Annuler les modifications
            </Button>
          </div>
          {differences.length > 0 && (
            <p className="text-muted-foreground text-sm" role="status">
              {differences.length} modification{differences.length > 1 ? 's' : ''} non enregistrée
              {differences.length > 1 ? 's' : ''}.
            </p>
          )}
        </section>
      )}

      <section aria-labelledby={`${base}-acces`} className="flex flex-col gap-3">
        <Separator />
        <h3 id={`${base}-acces`} className="font-medium">
          Accès au compte
        </h3>
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          <Button
            type="button"
            variant={compte.actif ? 'destructive' : 'default'}
            className="h-11 md:h-9"
            onClick={() => void basculerActif()}
            disabled={occupe || (compte.actif && !restrictions.desactivable)}
          >
            {enCours === 'actif' ? <Spinner aria-hidden /> : <PowerIcon aria-hidden />}
            {compte.actif ? 'Désactiver le compte' : 'Réactiver le compte'}
          </Button>
          <Button
            type="button"
            variant="outline"
            className="h-11 md:h-9"
            onClick={() => void reinitialiser2fa()}
            disabled={occupe}
          >
            {enCours === 'mfa' ? <Spinner aria-hidden /> : <KeyRoundIcon aria-hidden />}
            Réinitialiser le 2FA
          </Button>
          <Button
            type="button"
            variant="outline"
            className="h-11 md:h-9"
            onClick={() => void renvoyerLien()}
            disabled={occupe || !compte.actif}
          >
            {enCours === 'lien' ? <Spinner aria-hidden /> : <MailIcon aria-hidden />}
            Renvoyer le lien de mot de passe
          </Button>
        </div>
      </section>
    </div>
  );
}
