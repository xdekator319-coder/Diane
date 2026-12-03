'use client';

import {
  LIBELLES_DOMAINE,
  LIBELLES_ROLE,
  ROLES,
  ROLES_PERSONNEL,
  type AvecId,
  type Utilisateur,
} from '@diane/shared';
import type { ColumnDef } from '@tanstack/react-table';
import { limit, query, where } from 'firebase/firestore';
import { UserPlusIcon, UsersIcon } from 'lucide-react';
import { useId, useMemo, useState } from 'react';

import {
  AccesRefuse,
  BadgeRole,
  DateRelative,
  EnTetePage,
  EtatVide,
  TableauDonnees,
} from '@/components/commun';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Garde, useAuth } from '@/lib/auth';
import { refs, useCollection } from '@/lib/firestore';

import { DialogueLien } from '../composants/DialogueLien';
import { DialogueNouveauCompte } from '../composants/DialogueNouveauCompte';
import { PanneauCompte } from '../composants/PanneauCompte';
import {
  compterSuperadminsActifs,
  filtrerComptes,
  nomCompte,
  type FiltreEtat,
  type FiltreRole,
} from '../logique/comptes';

const FIL = [{ libelle: 'Administration' }, { libelle: 'Utilisateurs et droits' }];

/** Nombre maximal de comptes de personnes accompagnées chargés (temps réel). */
const LIMITE_BENEFICIAIRES = 500;

const COLONNES: ColumnDef<AvecId<Utilisateur>, unknown>[] = [
  { id: 'nom', header: 'Nom', accessorFn: (u) => nomCompte(u) },
  { id: 'courriel', header: 'Courriel', accessorFn: (u) => u.courriel },
  {
    id: 'role',
    header: 'Rôle',
    accessorFn: (u) => LIBELLES_ROLE[u.role],
    cell: ({ row }) => <BadgeRole role={row.original.role} />,
  },
  {
    id: 'etat',
    header: 'État',
    accessorFn: (u) => (u.actif ? 'Actif' : 'Désactivé'),
    cell: ({ row }) => (
      <Badge variant={row.original.actif ? 'secondary' : 'destructive'}>
        {row.original.actif ? 'Actif' : 'Désactivé'}
      </Badge>
    ),
  },
  {
    id: 'poles',
    header: 'Pôles',
    accessorFn: (u) => (u.poles ?? []).map((d) => LIBELLES_DOMAINE[d]).join(', '),
    cell: ({ getValue }) => (getValue() as string) || <span className="text-muted-foreground">—</span>,
  },
  {
    id: 'derniereConnexion',
    header: 'Dernière connexion',
    accessorFn: (u) => u.derniereConnexion?.seconds ?? 0,
    cell: ({ row }) =>
      row.original.derniereConnexion ? (
        <DateRelative valeur={row.original.derniereConnexion} />
      ) : (
        <span className="text-muted-foreground">Jamais</span>
      ),
  },
];

function ListeComptes() {
  const { acteur } = useAuth();
  const base = useId();
  const [role, setRole] = useState<FiltreRole>('tous');
  const [etat, setEtat] = useState<FiltreEtat>('tous');
  const [recherche, setRecherche] = useState('');
  const [selection, setSelection] = useState<string | null>(null);
  const [creation, setCreation] = useState(false);
  const [lien, setLien] = useState<string | null>(null);

  // Comptes du personnel (toujours chargés : garde du dernier super administrateur).
  const requetePersonnel = useMemo(
    () => query(refs.utilisateurs(), where('role', 'in', [...ROLES_PERSONNEL])),
    [],
  );
  const personnel = useCollection(requetePersonnel);
  // Comptes des personnes accompagnées : seulement sur demande (volumétrie).
  const requeteBeneficiaires = useMemo(
    () =>
      role === 'beneficiaire'
        ? query(refs.utilisateurs(), where('role', '==', 'beneficiaire'), limit(LIMITE_BENEFICIAIRES))
        : null,
    [role],
  );
  const beneficiaires = useCollection(requeteBeneficiaires);

  const source = role === 'beneficiaire' ? beneficiaires : personnel;
  const comptes = useMemo(
    () => filtrerComptes(source.donnees, { role, etat, recherche }),
    [source.donnees, role, etat, recherche],
  );
  const superadminsActifs = compterSuperadminsActifs(personnel.donnees);
  const compteChoisi =
    [...personnel.donnees, ...beneficiaires.donnees].find((u) => u.id === selection) ?? null;

  if (source.accesRefuse) {
    return (
      <>
        <EnTetePage titre="Utilisateurs et droits" filAriane={FIL} />
        <AccesRefuse />
      </>
    );
  }

  return (
    <>
      <EnTetePage
        titre="Utilisateurs et droits"
        description="Comptes du personnel, rôles et permissions granulaires des administrateurs."
        filAriane={FIL}
        actions={
          <Button className="h-11 md:h-9" onClick={() => setCreation(true)}>
            <UserPlusIcon aria-hidden /> Nouveau compte
          </Button>
        }
      />

      {role === 'beneficiaire' && beneficiaires.donnees.length >= LIMITE_BENEFICIAIRES && (
        <Alert className="mb-4">
          <AlertDescription>
            Seuls les {LIMITE_BENEFICIAIRES} premiers comptes de personnes accompagnées sont chargés :
            utilisez la recherche ou l’état pour affiner.
          </AlertDescription>
        </Alert>
      )}
      {source.erreur && (
        <Alert variant="destructive" className="mb-4">
          <AlertDescription>{source.erreur.message}</AlertDescription>
        </Alert>
      )}

      <TableauDonnees
        libelle="Comptes"
        colonnes={COLONNES}
        donnees={comptes}
        chargement={source.chargement}
        triInitial={[{ id: 'nom', desc: false }]}
        surActivationLigne={(u) => setSelection(u.id)}
        vide={
          <EtatVide
            icone={UsersIcon}
            titre="Aucun compte"
            description="Aucun compte ne correspond à ces filtres."
          />
        }
        barreOutils={
          <div className="flex w-full flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${base}-recherche`}>Rechercher</Label>
              <Input
                id={`${base}-recherche`}
                type="search"
                value={recherche}
                onChange={(e) => setRecherche(e.target.value)}
                placeholder="Nom ou courriel"
                className="h-11 sm:w-64 md:h-9"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${base}-role`}>Rôle</Label>
              <Select value={role} onValueChange={(v) => setRole(v as FiltreRole)}>
                <SelectTrigger id={`${base}-role`} className="h-11 sm:w-60 md:h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="tous">Tout le personnel</SelectItem>
                  {ROLES.map((r) => (
                    <SelectItem key={r} value={r}>
                      {r === 'beneficiaire' ? 'Personnes accompagnées (portail)' : LIBELLES_ROLE[r]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${base}-etat`}>État</Label>
              <Select value={etat} onValueChange={(v) => setEtat(v as FiltreEtat)}>
                <SelectTrigger id={`${base}-etat`} className="h-11 sm:w-44 md:h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="tous">Tous</SelectItem>
                  <SelectItem value="actifs">Actifs</SelectItem>
                  <SelectItem value="inactifs">Désactivés</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <p className="text-muted-foreground text-sm sm:ml-auto" role="status">
              {comptes.length} compte{comptes.length > 1 ? 's' : ''}
            </p>
          </div>
        }
      />

      <PanneauCompte
        compte={compteChoisi}
        onFermer={() => setSelection(null)}
        acteurUid={acteur?.uid ?? ''}
        superadminsActifs={superadminsActifs}
        surLien={setLien}
      />
      <DialogueNouveauCompte ouvert={creation} onOuvertChange={setCreation} surLien={setLien} />
      <DialogueLien lien={lien} onFermer={() => setLien(null)} />
    </>
  );
}

/** `/admin/utilisateurs/` — comptes, rôles et matrice des permissions (super administrateur). */
export default function UtilisateursPage() {
  return (
    <Garde
      capacite="admin.utilisateurs"
      repli={
        <>
          <EnTetePage titre="Utilisateurs et droits" filAriane={FIL} />
          <AccesRefuse description="La gestion des comptes et des permissions est réservée au super administrateur." />
        </>
      }
    >
      <ListeComptes />
    </Garde>
  );
}
