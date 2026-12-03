'use client';

import { reponseRecalculStatistiquesSchema, type StatistiquesGlobales } from '@diane/shared';
import { BarChart3Icon, RefreshCwIcon, TriangleAlertIcon } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { toast } from 'sonner';

import { AccesRefuse, Chargement, EnTetePage, EtatVide } from '@/components/commun';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ErreurApi, appelApi } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formaterDateHeure, formaterRelatif } from '@/lib/dates';
import { refs, useDocument } from '@/lib/firestore';
import { useEtatReseau } from '@/lib/hors-ligne';

import {
  BarresHorizontales,
  BarresMensuelles,
  CarteGraphique,
  TableauSimple,
} from '../composants/Graphiques';
import { PanneauExports } from '../composants/PanneauExports';
import {
  construireTableaux,
  droitsStatistiques,
  estStatistiquesValides,
  indicateursCles,
  libellePeriode,
  perimetresDisponibles,
  preparerSeries,
  serieDelais,
  type OptionPerimetre,
  type PointSerie,
  type TableauStat,
} from '../logique';

const nombre = new Intl.NumberFormat('fr-CA', { maximumFractionDigits: 1 });
const formater = (v: number | null, suffixe = ''): string =>
  v === null ? '—' : `${nombre.format(v)}${suffixe}`;

/** Statistiques et tableaux de bord (cahier des charges §5.3). */
export default function StatistiquesPage() {
  const { acteur, config } = useAuth();
  const options = useMemo(() => (acteur ? perimetresDisponibles(acteur) : []), [acteur]);
  const droits = useMemo(
    () =>
      acteur ? droitsStatistiques(acteur) : { voirFileActive: false, exporter: false, recalculer: false },
    [acteur],
  );
  const [choix, setChoix] = useState<string | null>(null);
  const option = options.find((o) => o.id === choix) ?? options[0] ?? null;
  const etat = useDocument(option ? refs.statistiques(option.id) : null);

  const entete = (actions?: ReactNode) => (
    <EnTetePage
      titre="Statistiques"
      description="Indicateurs d’activité anonymisés, calculés à partir de l’ensemble des dossiers."
      actions={actions}
    />
  );

  if (!acteur) return <Chargement variante="page" />;
  if (!option) {
    return (
      <>
        {entete()}
        <AccesRefuse description="Votre profil ne donne accès à aucun tableau de bord statistique." />
      </>
    );
  }

  const stats: StatistiquesGlobales | null = estStatistiquesValides(etat.donnees) ? etat.donnees : null;

  return (
    <>
      {entete(droits.recalculer ? <BoutonRecalculer /> : undefined)}
      <div className="flex flex-col gap-6">
        <BarrePerimetre options={options} option={option} surChoix={setChoix} stats={stats} />

        {etat.chargement ? (
          <Chargement libelle="Chargement des statistiques…" />
        ) : etat.accesRefuse ? (
          <AccesRefuse description="Vous n’avez pas accès aux statistiques de ce périmètre." retour={null} />
        ) : etat.erreur ? (
          <Alert variant="destructive">
            <TriangleAlertIcon aria-hidden />
            <AlertTitle>Les statistiques n’ont pas pu être chargées</AlertTitle>
            <AlertDescription>{etat.erreur.message}</AlertDescription>
          </Alert>
        ) : !stats ? (
          <EtatVide
            icone={BarChart3Icon}
            titre="Aucune statistique calculée pour ce périmètre"
            description={
              droits.recalculer
                ? 'Les statistiques sont recalculées chaque nuit. Vous pouvez lancer un calcul maintenant.'
                : 'Les statistiques sont recalculées chaque nuit : revenez plus tard.'
            }
            action={droits.recalculer ? <BoutonRecalculer /> : undefined}
          />
        ) : (
          <TableauDeBord
            stats={stats}
            option={option}
            voirFileActive={droits.voirFileActive}
            exporter={droits.exporter}
            organisme={config.organisme.nom}
          />
        )}
      </div>
    </>
  );
}

function BarrePerimetre({
  options,
  option,
  surChoix,
  stats,
}: {
  options: OptionPerimetre[];
  option: OptionPerimetre;
  surChoix: (id: string) => void;
  stats: StatistiquesGlobales | null;
}) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      {options.length > 1 ? (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="perimetre-stats">Périmètre</Label>
          <Select value={option.id} onValueChange={surChoix}>
            <SelectTrigger id="perimetre-stats" className="h-11 w-full sm:w-80 md:h-9">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {options.map((o) => (
                <SelectItem key={o.id} value={o.id}>
                  {o.libelle}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      ) : (
        <p className="text-sm font-medium">{option.libelle}</p>
      )}
      {stats ? (
        <p className="text-muted-foreground text-sm">
          Période : {libellePeriode(stats)} · Dernier calcul :{' '}
          <time dateTime={stats.genereLe} title={formaterDateHeure(stats.genereLe)}>
            {formaterRelatif(stats.genereLe)}
          </time>
        </p>
      ) : null}
    </div>
  );
}

function BoutonRecalculer() {
  const [enCours, setEnCours] = useState(false);
  const { enLigne } = useEtatReseau();
  const recalculer = async () => {
    setEnCours(true);
    try {
      const r = await appelApi('POST', '/statistiques/recalculer', {
        corps: {},
        schema: reponseRecalculStatistiquesSchema,
      });
      toast.success(`Statistiques recalculées (${formaterDateHeure(r.genereLe)}).`);
    } catch (e) {
      toast.error(e instanceof ErreurApi ? e.message : 'Le recalcul a échoué. Réessayez.');
    } finally {
      setEnCours(false);
    }
  };
  return (
    <Button
      variant="outline"
      className="h-11 md:h-9"
      disabled={enCours || !enLigne}
      title={enLigne ? undefined : 'Connexion Internet requise'}
      onClick={() => void recalculer()}
    >
      <RefreshCwIcon aria-hidden className={enCours ? 'animate-spin' : undefined} />
      {enCours ? 'Recalcul en cours…' : 'Recalculer'}
    </Button>
  );
}

function Tuile({ titre, valeur, detail }: { titre: string; valeur: string; detail?: string }) {
  return (
    <Card size="sm">
      <CardHeader>
        <CardDescription>
          <h2 className="text-sm font-normal">{titre}</h2>
        </CardDescription>
        <CardTitle>
          <p className="text-2xl font-semibold tabular-nums">{valeur}</p>
        </CardTitle>
      </CardHeader>
      {detail ? <CardContent className="text-muted-foreground text-xs">{detail}</CardContent> : null}
    </Card>
  );
}

const lignes = (serie: readonly PointSerie[]) => serie.map((p): (string | number)[] => [p.libelle, p.valeur]);
const estVide = (serie: readonly PointSerie[]) => serie.every((p) => p.valeur === 0);

function TableauDeBord({
  stats,
  option,
  voirFileActive,
  exporter,
  organisme,
}: {
  stats: StatistiquesGlobales;
  option: OptionPerimetre;
  voirFileActive: boolean;
  exporter: boolean;
  organisme: string;
}) {
  const series = useMemo(() => preparerSeries(stats), [stats]);
  const cles = useMemo(() => indicateursCles(stats), [stats]);
  const delais = useMemo(() => serieDelais(stats), [stats]);
  const tableauIndicateurs = useMemo<TableauStat | undefined>(
    () =>
      construireTableaux(stats, { masquer: false, inclureFileActive: false }).find(
        (t) => t.id === 'indicateurs',
      ),
    [stats],
  );
  const fileActiveVisible = voirFileActive && option.type !== 'intervenant';

  return (
    <>
      <section aria-label="Indicateurs clés" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tuile
          titre={option.type === 'intervenant' ? 'Mes dossiers actifs' : 'Dossiers actifs'}
          valeur={formater(cles.dossiersActifs)}
          detail={`${formater(cles.dossiersEnAttente)} en attente · ${formater(cles.preDossiers)} pré-dossier(s)`}
        />
        <Tuile
          titre="Délai moyen de prise en charge"
          valeur={formater(cles.delaiMoyenJours, ' j')}
          detail={`Sur ${formater(cles.echantillonDelai)} dossier(s)`}
        />
        <Tuile
          titre="Orientations réussies"
          valeur={formater(cles.tauxReussiteOrientations, ' %')}
          detail={`Sur ${formater(cles.orientationsAbouties)} orientation(s) abouties`}
        />
        <Tuile
          titre="Rendez-vous manqués"
          valeur={formater(cles.tauxAbsence, ' %')}
          detail={`${formater(cles.rdvRealises)} réalisé(s) · ${formater(cles.rdvManques)} manqué(s)`}
        />
      </section>

      {exporter ? (
        <PanneauExports
          stats={stats}
          option={option}
          organisme={organisme}
          fileActivePermise={voirFileActive}
        />
      ) : option.type === 'pole' ? (
        <p className="text-muted-foreground text-sm">
          Données anonymisées de votre périmètre. Les exports sont réservés aux profils disposant des exports
          complets.
        </p>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-2">
        <CarteGraphique
          titre="Demandes par domaine d’accompagnement"
          description="Dossiers actifs ou en attente ; un dossier peut relever de plusieurs domaines."
          vide={estVide(series.domaines)}
          graphique={<BarresHorizontales titre="Demandes par domaine" serie={series.domaines} />}
          tableau={
            <TableauSimple
              legende="Demandes par domaine"
              colonnes={['Domaine', 'Dossiers']}
              lignes={lignes(series.domaines)}
            />
          }
        />
        <CarteGraphique
          titre="Dossiers par niveau d’urgence"
          description="Dossiers actifs ou en attente, selon l’urgence globale de la dernière évaluation."
          vide={estVide(series.urgences)}
          graphique={<BarresHorizontales titre="Dossiers par urgence" serie={series.urgences} />}
          tableau={
            <TableauSimple
              legende="Dossiers par urgence"
              colonnes={['Urgence', 'Dossiers']}
              lignes={lignes(series.urgences)}
            />
          }
        />
        <CarteGraphique
          titre="Dossiers par statut"
          vide={estVide(series.statuts)}
          graphique={<BarresHorizontales titre="Dossiers par statut" serie={series.statuts} />}
          tableau={
            <TableauSimple
              legende="Dossiers par statut"
              colonnes={['Statut', 'Dossiers']}
              lignes={lignes(series.statuts)}
            />
          }
        />
        {fileActiveVisible ? (
          <CarteGraphique
            titre="File active par intervenant·e"
            description="Dossiers actifs ou en attente dont l’intervenant·e est référent·e."
            vide={series.fileActive.length === 0}
            graphique={<BarresHorizontales titre="File active par intervenant" serie={series.fileActive} />}
            tableau={
              <TableauSimple
                legende="File active par intervenant"
                colonnes={['Intervenant·e', 'Dossiers']}
                lignes={lignes(series.fileActive)}
              />
            }
          />
        ) : null}
        <CarteGraphique
          titre="Délais de prise en charge"
          description="Délai moyen entre la pré-demande (création du dossier) et son ouverture officielle, par urgence ; les dossiers ouverts dès leur création sont exclus."
          vide={stats.delais.echantillon === 0}
          graphique={
            <BarresHorizontales
              titre="Délai moyen en jours par urgence"
              serie={delais.map((p) => ({ ...p, valeur: p.valeur ?? 0 }))}
            />
          }
          tableau={
            <TableauSimple
              legende="Délai moyen de prise en charge par urgence"
              colonnes={['Urgence', 'Délai moyen (jours)']}
              lignes={delais.map((p) => [p.libelle, formater(p.valeur)])}
            />
          }
        />
        <CarteGraphique
          titre="Orientations vers les partenaires"
          description={`Taux de réussite : ${formater(stats.orientations.tauxReussite, ' %')} (acceptées ÷ acceptées et refusées).`}
          vide={stats.orientations.total === 0}
          graphique={<BarresHorizontales titre="Orientations par statut" serie={series.orientations} />}
          tableau={
            <TableauSimple
              legende="Orientations par statut"
              colonnes={['Statut', 'Orientations']}
              lignes={lignes(series.orientations)}
            />
          }
        />
        <CarteGraphique
          titre="Rendez-vous"
          description={`Taux d’absence : ${formater(stats.rendezVous.tauxAbsence, ' %')} (manqués ÷ réalisés et manqués).`}
          vide={stats.rendezVous.total === 0}
          graphique={<BarresHorizontales titre="Rendez-vous par statut" serie={series.rendezVous} />}
          tableau={
            <TableauSimple
              legende="Rendez-vous par statut"
              colonnes={['Statut', 'Rendez-vous']}
              lignes={lignes(series.rendezVous)}
            />
          }
        />
        <CarteGraphique
          titre="Motifs de clôture"
          vide={estVide(series.motifsCloture)}
          graphique={<BarresHorizontales titre="Motifs de clôture" serie={series.motifsCloture} />}
          tableau={
            <TableauSimple
              legende="Motifs de clôture"
              colonnes={['Motif', 'Dossiers']}
              lignes={lignes(series.motifsCloture)}
            />
          }
        />
      </div>

      <CarteGraphique
        titre="Ouvertures et clôtures par mois"
        description="12 derniers mois, mois en cours inclus."
        vide={series.mensuel.every((m) => m.ouvertures === 0 && m.clotures === 0)}
        graphique={<BarresMensuelles serie={series.mensuel} />}
        tableau={
          <TableauSimple
            legende="Ouvertures et clôtures par mois"
            colonnes={['Mois', 'Ouvertures', 'Clôtures']}
            lignes={series.mensuel.map((m) => [m.libelle, m.ouvertures, m.clotures])}
          />
        }
      />

      {tableauIndicateurs ? (
        <Card>
          <CardHeader>
            <CardTitle>
              <h2 className="text-base font-semibold">Évolution des indicateurs de progression</h2>
            </CardTitle>
            <CardDescription>{tableauIndicateurs.note}</CardDescription>
          </CardHeader>
          <CardContent>
            <TableauSimple
              legende="Évolution moyenne des indicateurs de progression"
              colonnes={tableauIndicateurs.colonnes}
              lignes={tableauIndicateurs.lignes.map((l) =>
                l.map((v) => (typeof v === 'number' ? v : (v ?? '—'))),
              )}
            />
          </CardContent>
        </Card>
      ) : null}
    </>
  );
}
