'use client';

import {
  DOMAINES,
  LIBELLES_DOMAINE,
  LIBELLES_STATUT_TACHE,
  LIBELLES_TYPE_TACHE,
  TYPES_TACHE,
  type TypeTache,
} from '@diane/shared';
import { HandHeartIcon, ListChecksIcon, ListPlusIcon } from 'lucide-react';
import { useId, useMemo, useState, type ReactNode } from 'react';

import { AccesRefuse, Chargement, EnTetePage, EtatVide } from '@/components/commun';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useAuth } from '@/lib/auth';
import { dateCivileAujourdhui } from '@/lib/dates';

import { CarteTache } from '../composants/CarteTache';
import { DetailTache } from '../composants/DetailTache';
import { FormulaireTache } from '../composants/FormulaireTache';
import { useTachesRequete } from '../donnees';
import {
  contraintesCreation,
  descripteurRequeteTaches,
  filtrerTaches,
  FILTRES_TACHES_DEFAUT,
  pilotageComplet,
  STATUTS_CLOS,
  STATUTS_OUVERTS,
  trierParEcheance,
  trierRecentes,
  vuesDisponibles,
  type EtatTaches,
  type FiltreEcheance,
  type FiltresTaches,
  type TacheAvecId,
  type VueTaches,
} from '../logique';

const TOUS = 'tous';

const LIBELLES_ECHEANCE: Record<FiltreEcheance, string> = {
  toutes: 'Toutes les échéances',
  en_retard: 'En retard',
  aujourdhui: 'Aujourd’hui',
  semaine: '7 prochains jours',
  sans: 'Sans échéance',
};

/** Tâches et assignations : mes tâches, tâches que j'ai assignées, vue d'ensemble (pilotage). */
export default function TachesPage() {
  const { acteur, peut } = useAuth();
  const vues = useMemo(() => (acteur ? vuesDisponibles(acteur) : []), [acteur]);
  const contraintes = useMemo(() => (acteur ? contraintesCreation(acteur) : null), [acteur]);
  const [vueChoisie, setVue] = useState<VueTaches>('miennes');
  const [etat, setEtat] = useState<EtatTaches>('ouvertes');
  const [filtres, setFiltres] = useState<FiltresTaches>(FILTRES_TACHES_DEFAUT);
  const [selection, setSelection] = useState<TacheAvecId | null>(null);
  const [creation, setCreation] = useState<TypeTache | null>(null);
  const vue = vues.includes(vueChoisie) ? vueChoisie : 'miennes';

  const descripteur = useMemo(
    () => (acteur ? descripteurRequeteTaches(acteur, vue, etat) : null),
    [acteur, vue, etat],
  );
  const { donnees, chargement, erreur, accesRefuse } = useTachesRequete(descripteur);
  const aujourdhui = dateCivileAujourdhui();

  const liste = useMemo(() => {
    const filtrees = filtrerTaches(donnees, filtres, aujourdhui);
    return etat === 'ouvertes' ? trierParEcheance(filtrees) : trierRecentes(filtrees);
  }, [donnees, filtres, aujourdhui, etat]);

  const assignes = useMemo(() => {
    const m = new Map<string, string>();
    for (const t of donnees) t.assigneIds.forEach((uid, i) => m.set(uid, t.assigneNoms[i] ?? uid));
    return [...m].sort((a, b) => a[1].localeCompare(b[1], 'fr-CA'));
  }, [donnees]);

  if (!acteur) return <Chargement variante="page" />;
  // Même condition que l'entrée de navigation « Tâches » (lib/navigation.ts) : les bénévoles ont « Mes missions ».
  if (acteur.role === 'benevole' || !peut('tache.lire')) return <AccesRefuse />;

  // Détail toujours à jour : version temps réel si la tâche est encore dans la liste.
  const tacheOuverte = selection ? (donnees.find((t) => t.id === selection.id) ?? selection) : null;
  const statutsEtat = etat === 'ouvertes' ? STATUTS_OUVERTS : STATUTS_CLOS;
  const majFiltre = <K extends keyof FiltresTaches>(cle: K, valeur: FiltresTaches[K]) =>
    setFiltres((f) => ({ ...f, [cle]: valeur }));

  const libelleVue: Record<VueTaches, string> = {
    miennes: 'Mes tâches',
    creees: 'Tâches que j’ai assignées',
    ensemble: pilotageComplet(acteur) ? 'Vue d’ensemble' : 'Tâches de mes pôles',
  };

  return (
    <>
      <EnTetePage
        titre="Tâches"
        description="Actions assignées aux intervenants et missions confiées aux bénévoles."
        actions={
          contraintes?.autorise ? (
            <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
              {contraintes.types.includes('mission_benevole') && (
                <Button
                  variant="outline"
                  className="h-11 md:h-9"
                  onClick={() => setCreation('mission_benevole')}
                >
                  <HandHeartIcon aria-hidden /> Nouvelle mission
                </Button>
              )}
              {contraintes.types.includes('tache') && (
                <Button className="h-11 md:h-9" onClick={() => setCreation('tache')}>
                  <ListPlusIcon aria-hidden /> Nouvelle tâche
                </Button>
              )}
            </div>
          ) : undefined
        }
      />

      {acteur.role === 'admin' &&
        acteur.permissions?.assignations === 1 &&
        contraintes &&
        !contraintes.autorise && (
          <Alert className="mb-4">
            <AlertDescription>{contraintes.raison}</AlertDescription>
          </Alert>
        )}

      <div className="flex flex-col gap-4">
        {vues.length > 1 && (
          <Tabs value={vue} onValueChange={(v) => setVue(v as VueTaches)}>
            <TabsList className="w-full overflow-x-auto sm:w-fit" aria-label="Vues des tâches">
              {vues.map((v) => (
                <TabsTrigger key={v} value={v} className="min-h-11 md:min-h-0">
                  {libelleVue[v]}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
          <ChampFiltre libelle="Afficher">
            {(id) => (
              <Select
                value={etat}
                onValueChange={(v) => {
                  setEtat(v as EtatTaches);
                  majFiltre('statut', 'tous');
                }}
              >
                <SelectTrigger id={id} className="h-11 w-full md:h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ouvertes">À faire et en cours</SelectItem>
                  <SelectItem value="closes">Terminées et annulées</SelectItem>
                </SelectContent>
              </Select>
            )}
          </ChampFiltre>
          <ChampFiltre libelle="Statut">
            {(id) => (
              <Select
                value={filtres.statut}
                onValueChange={(v) => majFiltre('statut', v as FiltresTaches['statut'])}
              >
                <SelectTrigger id={id} className="h-11 w-full md:h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={TOUS}>Tous</SelectItem>
                  {statutsEtat.map((s) => (
                    <SelectItem key={s} value={s}>
                      {LIBELLES_STATUT_TACHE[s]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </ChampFiltre>
          <ChampFiltre libelle="Échéance">
            {(id) => (
              <Select
                value={filtres.echeance}
                onValueChange={(v) => majFiltre('echeance', v as FiltreEcheance)}
              >
                <SelectTrigger id={id} className="h-11 w-full md:h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(LIBELLES_ECHEANCE) as FiltreEcheance[]).map((e) => (
                    <SelectItem key={e} value={e}>
                      {LIBELLES_ECHEANCE[e]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </ChampFiltre>
          <ChampFiltre libelle="Type">
            {(id) => (
              <Select
                value={filtres.type}
                onValueChange={(v) => majFiltre('type', v as FiltresTaches['type'])}
              >
                <SelectTrigger id={id} className="h-11 w-full md:h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={TOUS}>Tous</SelectItem>
                  {TYPES_TACHE.map((t) => (
                    <SelectItem key={t} value={t}>
                      {LIBELLES_TYPE_TACHE[t]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </ChampFiltre>
          <ChampFiltre libelle="Pôle">
            {(id) => (
              <Select
                value={filtres.pole}
                onValueChange={(v) => majFiltre('pole', v as FiltresTaches['pole'])}
              >
                <SelectTrigger id={id} className="h-11 w-full md:h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={TOUS}>Tous</SelectItem>
                  {DOMAINES.map((d) => (
                    <SelectItem key={d} value={d}>
                      {LIBELLES_DOMAINE[d]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </ChampFiltre>
          <ChampFiltre libelle="Assigné·e">
            {(id) => (
              <Select value={filtres.assigne} onValueChange={(v) => majFiltre('assigne', v)}>
                <SelectTrigger id={id} className="h-11 w-full md:h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={TOUS}>Toutes les personnes</SelectItem>
                  {assignes.map(([uid, nom]) => (
                    <SelectItem key={uid} value={uid}>
                      {nom}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </ChampFiltre>
        </div>

        <section aria-labelledby="titre-liste-taches" className="flex flex-col gap-3">
          <h2 id="titre-liste-taches" className="sr-only">
            {libelleVue[vue]}
          </h2>
          {chargement ? (
            <Chargement variante="lignes" libelle="Chargement des tâches…" />
          ) : accesRefuse ? (
            <AccesRefuse
              retour={null}
              description="Ces tâches ne sont pas accessibles avec vos droits actuels."
            />
          ) : erreur ? (
            <EtatVide titre="Impossible d’afficher les tâches" description={erreur.message} />
          ) : liste.length === 0 ? (
            <EtatVide
              icone={ListChecksIcon}
              titre={donnees.length === 0 ? 'Aucune tâche' : 'Aucune tâche ne correspond aux filtres'}
              description={
                donnees.length === 0
                  ? etat === 'ouvertes'
                    ? 'Rien à faire pour le moment.'
                    : 'Aucune tâche terminée ou annulée récemment.'
                  : undefined
              }
              action={
                donnees.length > 0 ? (
                  <Button variant="outline" onClick={() => setFiltres(FILTRES_TACHES_DEFAUT)}>
                    Réinitialiser les filtres
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <>
              <p className="text-muted-foreground text-sm" aria-live="polite">
                {liste.length} tâche{liste.length > 1 ? 's' : ''}
              </p>
              <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {liste.map((t) => (
                  <CarteTache key={t.id} tache={t} aujourdhui={aujourdhui} onOuvrir={setSelection} />
                ))}
              </ul>
            </>
          )}
        </section>
      </div>

      <DetailTache tache={tacheOuverte} onFermer={() => setSelection(null)} />
      {contraintes?.autorise && (
        <FormulaireTache
          ouvert={creation !== null}
          onOuvertChange={(o) => !o && setCreation(null)}
          contraintes={contraintes}
          typeInitial={creation ?? undefined}
        />
      )}
    </>
  );
}

function ChampFiltre({ libelle, children }: { libelle: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{libelle}</Label>
      {children(id)}
    </div>
  );
}
