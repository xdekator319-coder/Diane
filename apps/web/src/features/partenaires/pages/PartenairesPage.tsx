'use client';

import {
  CATEGORIES_PARTENAIRE,
  DOMAINES,
  LIBELLES_CATEGORIE_PARTENAIRE,
  LIBELLES_DOMAINE,
} from '@diane/shared';
import { Building2Icon, PencilIcon, PlusIcon, PowerIcon, SearchIcon } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { toast } from 'sonner';

import { AccesRefuse, Chargement, EnTetePage, EtatVide, useConfirmation } from '@/components/commun';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { useAuth } from '@/lib/auth';

import { FichePartenaire } from '../composants/FichePartenaire';
import { FormulairePartenaire } from '../composants/FormulairePartenaire';
import { basculerActifPartenaire, usePartenaires } from '../donnees';
import {
  filtrerPartenaires,
  FILTRES_PARTENAIRES_DEFAUT,
  type FiltresPartenaires,
  type PartenaireAvecId,
} from '../logique';

/** Annuaire qualifié des partenaires (§4.4) : recherche, filtres, fiche détaillée, gestion selon les droits. */
export default function PartenairesPage() {
  const { acteur, peut } = useAuth();
  const lecture = peut('partenaire.lire');
  const ecriture = peut('partenaire.ecrire');
  const confirmer = useConfirmation();
  const { donnees, chargement, erreur, accesRefuse } = usePartenaires(lecture);
  const [filtres, setFiltres] = useState<FiltresPartenaires>(FILTRES_PARTENAIRES_DEFAUT);
  const [idOuvert, setIdOuvert] = useState<string | null>(null);
  const [edition, setEdition] = useState<{ partenaire: PartenaireAvecId | null } | null>(null);
  const idRecherche = useId();
  const idCategorie = useId();
  const idDomaine = useId();

  const liste = useMemo(() => filtrerPartenaires(donnees, filtres), [donnees, filtres]);
  const ouvert = donnees.find((p) => p.id === idOuvert) ?? null;

  if (!acteur) return <Chargement variante="page" />;
  if (!lecture) return <AccesRefuse />;

  const maj = <K extends keyof FiltresPartenaires>(cle: K, v: FiltresPartenaires[K]) =>
    setFiltres((f) => ({ ...f, [cle]: v }));

  const basculer = async (p: PartenaireAvecId) => {
    if (p.actif) {
      const ok = await confirmer({
        titre: `Désactiver « ${p.nom} » ?`,
        description:
          'Le partenaire ne sera plus proposé pour de nouvelles orientations. Les orientations existantes sont conservées et la fiche peut être réactivée à tout moment.',
        libelleConfirmer: 'Désactiver',
        destructif: true,
      });
      if (!ok) return;
    }
    basculerActifPartenaire(acteur, p, !p.actif);
    toast.success(p.actif ? 'Partenaire désactivé' : 'Partenaire réactivé');
  };

  return (
    <>
      <EnTetePage
        titre="Partenaires"
        description="Annuaire qualifié des organismes du réseau : admissibilité, contacts et horaires."
        actions={
          ecriture ? (
            <Button className="h-11 md:h-9" onClick={() => setEdition({ partenaire: null })}>
              <PlusIcon aria-hidden /> Nouveau partenaire
            </Button>
          ) : undefined
        }
      />

      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-[2fr_1fr_1fr]">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={idRecherche}>Rechercher</Label>
            <div className="relative">
              <SearchIcon
                aria-hidden
                className="text-muted-foreground absolute top-1/2 left-2.5 size-4 -translate-y-1/2"
              />
              <Input
                id={idRecherche}
                type="search"
                value={filtres.texte}
                onChange={(e) => maj('texte', e.target.value)}
                placeholder="Nom, service, critère, territoire, personne-ressource…"
                autoComplete="off"
                className="h-11 pl-8 md:h-9"
              />
            </div>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={idCategorie}>Catégorie</Label>
            <Select
              value={filtres.categorie}
              onValueChange={(v) => maj('categorie', v as FiltresPartenaires['categorie'])}
            >
              <SelectTrigger id={idCategorie} className="h-11 w-full md:h-9">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="toutes">Toutes</SelectItem>
                {CATEGORIES_PARTENAIRE.map((c) => (
                  <SelectItem key={c} value={c}>
                    {LIBELLES_CATEGORIE_PARTENAIRE[c]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={idDomaine}>Domaine</Label>
            <Select
              value={filtres.domaine}
              onValueChange={(v) => maj('domaine', v as FiltresPartenaires['domaine'])}
            >
              <SelectTrigger id={idDomaine} className="h-11 w-full md:h-9">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="tous">Tous</SelectItem>
                {DOMAINES.map((d) => (
                  <SelectItem key={d} value={d}>
                    {LIBELLES_DOMAINE[d]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        <Label className="flex min-h-11 items-center gap-2 font-normal md:min-h-8">
          <Checkbox
            checked={filtres.inclureInactifs}
            onCheckedChange={(c) => maj('inclureInactifs', c === true)}
          />
          Afficher les partenaires désactivés
        </Label>

        <section aria-labelledby="titre-annuaire" className="flex flex-col gap-3">
          <h2 id="titre-annuaire" className="sr-only">
            Résultats de l’annuaire
          </h2>
          {chargement ? (
            <Chargement variante="lignes" libelle="Chargement de l’annuaire…" />
          ) : accesRefuse ? (
            <AccesRefuse retour={null} />
          ) : erreur ? (
            <EtatVide titre="Impossible d’afficher l’annuaire" description={erreur.message} />
          ) : liste.length === 0 ? (
            <EtatVide
              icone={Building2Icon}
              titre={donnees.length === 0 ? 'L’annuaire est vide' : 'Aucun partenaire ne correspond'}
              description={
                donnees.length === 0 && ecriture
                  ? 'Ajoutez le premier organisme partenaire du réseau.'
                  : undefined
              }
              action={
                donnees.length > 0 ? (
                  <Button variant="outline" onClick={() => setFiltres(FILTRES_PARTENAIRES_DEFAUT)}>
                    Réinitialiser la recherche
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <>
              <p className="text-muted-foreground text-sm" aria-live="polite">
                {liste.length} partenaire{liste.length > 1 ? 's' : ''}
              </p>
              <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {liste.map((p) => (
                  <li key={p.id}>
                    <button
                      type="button"
                      onClick={() => setIdOuvert(p.id)}
                      className="bg-card hover:bg-muted/50 focus-visible:ring-ring/50 flex h-full w-full flex-col gap-2 rounded-xl border p-4 text-left outline-none focus-visible:ring-3"
                    >
                      <span className="flex flex-wrap items-center gap-1.5">
                        {!p.actif && <Badge variant="destructive">Désactivé</Badge>}
                        {p.categories.map((c) => (
                          <Badge key={c} variant="secondary">
                            {LIBELLES_CATEGORIE_PARTENAIRE[c]}
                          </Badge>
                        ))}
                      </span>
                      <span className="text-base font-medium">{p.nom}</span>
                      {p.territoire && <span className="text-muted-foreground text-sm">{p.territoire}</span>}
                      {p.criteresAdmissibilite && (
                        <span className="text-muted-foreground line-clamp-2 text-sm">
                          <span className="sr-only">Admissibilité : </span>
                          {p.criteresAdmissibilite}
                        </span>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      </div>

      <Sheet open={ouvert !== null} onOpenChange={(o) => !o && setIdOuvert(null)}>
        <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-lg">
          {ouvert && (
            <>
              <SheetHeader>
                <SheetTitle className="text-lg">{ouvert.nom}</SheetTitle>
                <SheetDescription>Fiche de l’annuaire des partenaires</SheetDescription>
              </SheetHeader>
              <div className="flex flex-col gap-6 px-4 pb-6">
                <FichePartenaire partenaire={ouvert} />
                {ecriture && (
                  <div className="flex flex-col gap-2 border-t pt-4 sm:flex-row">
                    <Button
                      variant="outline"
                      className="h-11 flex-1 md:h-9"
                      onClick={() => setEdition({ partenaire: ouvert })}
                    >
                      <PencilIcon aria-hidden /> Modifier
                    </Button>
                    <Button
                      variant={ouvert.actif ? 'destructive' : 'outline'}
                      className="h-11 flex-1 md:h-9"
                      onClick={() => void basculer(ouvert)}
                    >
                      <PowerIcon aria-hidden /> {ouvert.actif ? 'Désactiver' : 'Réactiver'}
                    </Button>
                  </div>
                )}
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>

      {ecriture && (
        <FormulairePartenaire
          ouvert={edition !== null}
          onOuvertChange={(o) => !o && setEdition(null)}
          partenaire={edition?.partenaire}
          onEnregistre={(id) => setIdOuvert(id)}
        />
      )}
    </>
  );
}
