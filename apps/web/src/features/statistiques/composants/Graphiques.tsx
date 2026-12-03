'use client';

/**
 * Graphiques accessibles : chaque graphique a un équivalent tabulaire (onglet « Tableau »), une
 * description textuelle (`aria-label`), des valeurs affichées directement sur les barres et une
 * légende lorsqu'il y a plusieurs séries (l'identité ne repose jamais sur la seule couleur).
 */
import type { ReactNode } from 'react';
import { Bar, BarChart, CartesianGrid, LabelList, XAxis, YAxis } from 'recharts';

import { EtatVide } from '@/components/commun';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@/components/ui/chart';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { BarChart3Icon } from 'lucide-react';

import type { PointMensuel, PointSerie } from '../logique';

const nombre = new Intl.NumberFormat('fr-CA');

/** Carte « graphique + tableau » (onglets). */
export function CarteGraphique({
  titre,
  description,
  graphique,
  tableau,
  vide,
}: {
  titre: string;
  description?: ReactNode;
  graphique: ReactNode;
  tableau: ReactNode;
  /** Aucune donnée : un état vide remplace graphique et tableau. */
  vide?: boolean;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2 className="text-base font-semibold">{titre}</h2>
        </CardTitle>
        {description ? <CardDescription>{description}</CardDescription> : null}
      </CardHeader>
      <CardContent>
        {vide ? (
          <EtatVide icone={BarChart3Icon} titre="Aucune donnée pour cette période" />
        ) : (
          <Tabs defaultValue="graphique">
            <TabsList aria-label={`Affichage : ${titre}`}>
              <TabsTrigger value="graphique" className="min-h-9">
                Graphique
              </TabsTrigger>
              <TabsTrigger value="tableau" className="min-h-9">
                Tableau
              </TabsTrigger>
            </TabsList>
            <TabsContent value="graphique">{graphique}</TabsContent>
            <TabsContent value="tableau">{tableau}</TabsContent>
          </Tabs>
        )}
      </CardContent>
    </Card>
  );
}

/** Tableau simple accessible (légende = titre du graphique). */
export function TableauSimple({
  legende,
  colonnes,
  lignes,
}: {
  legende: string;
  colonnes: string[];
  lignes: (string | number)[][];
}) {
  return (
    <div className="overflow-x-auto">
      <Table>
        <caption className="sr-only">{legende}</caption>
        <TableHeader>
          <TableRow>
            {colonnes.map((c, i) => (
              <TableHead key={c} scope="col" className={i > 0 ? 'text-right' : undefined}>
                {c}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {lignes.map((l, i) => (
            <TableRow key={i}>
              {l.map((v, j) =>
                j === 0 ? (
                  <TableHead key={j} scope="row" className="font-normal">
                    {v}
                  </TableHead>
                ) : (
                  <TableCell key={j} className="text-right tabular-nums">
                    {typeof v === 'number' ? nombre.format(v) : v}
                  </TableCell>
                ),
              )}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

/** Résumé textuel d'une série (lecteurs d'écran). */
export function resumeSerie(titre: string, serie: readonly PointSerie[]): string {
  return `${titre} : ${serie.map((p) => `${p.libelle}, ${nombre.format(p.valeur)}`).join(' ; ')}.`;
}

const CONFIG_BARRES: ChartConfig = { valeur: { label: 'Nombre', color: 'var(--chart-1)' } };

/**
 * Barres horizontales, une seule série (pas de légende : le titre la nomme), ordre des catégories
 * fixe, valeurs étiquetées en bout de barre. Hauteur proportionnelle au nombre de catégories.
 */
export function BarresHorizontales({ titre, serie }: { titre: string; serie: readonly PointSerie[] }) {
  const hauteur = Math.max(120, serie.length * 40 + 24);
  const largeurLibelle = Math.min(220, Math.max(90, ...serie.map((p) => p.libelle.length * 7)));
  return (
    <ChartContainer
      config={CONFIG_BARRES}
      className="aspect-auto w-full"
      style={{ height: hauteur }}
      role="img"
      aria-label={resumeSerie(titre, serie)}
    >
      <BarChart data={[...serie]} layout="vertical" margin={{ left: 4, right: 40, top: 4, bottom: 4 }}>
        <CartesianGrid horizontal={false} strokeDasharray="3 3" />
        <XAxis type="number" allowDecimals={false} tickLine={false} axisLine={false} hide />
        <YAxis
          type="category"
          dataKey="libelle"
          width={largeurLibelle}
          tickLine={false}
          axisLine={false}
          interval={0}
        />
        <ChartTooltip cursor={{ fillOpacity: 0.3 }} content={<ChartTooltipContent hideIndicator />} />
        <Bar
          dataKey="valeur"
          fill="var(--color-valeur)"
          radius={[0, 4, 4, 0]}
          maxBarSize={24}
          isAnimationActive={false}
        >
          <LabelList dataKey="valeur" position="right" className="fill-foreground" fontSize={12} />
        </Bar>
      </BarChart>
    </ChartContainer>
  );
}

const CONFIG_MENSUEL: ChartConfig = {
  ouvertures: { label: 'Ouvertures', color: 'var(--chart-1)' },
  clotures: { label: 'Clôtures', color: 'var(--chart-3)' },
};

/** Ouvertures et clôtures par mois (deux séries, légende toujours visible). */
export function BarresMensuelles({ serie }: { serie: readonly PointMensuel[] }) {
  const resume = `Ouvertures et clôtures de dossiers par mois : ${serie
    .map((m) => `${m.libelle}, ${m.ouvertures} ouverture(s) et ${m.clotures} clôture(s)`)
    .join(' ; ')}.`;
  return (
    <ChartContainer
      config={CONFIG_MENSUEL}
      className="aspect-auto h-72 w-full"
      role="img"
      aria-label={resume}
    >
      <BarChart data={[...serie]} margin={{ left: 0, right: 8, top: 16, bottom: 4 }} barGap={2}>
        <CartesianGrid vertical={false} strokeDasharray="3 3" />
        <XAxis
          dataKey="libelle"
          tickLine={false}
          axisLine={false}
          interval="preserveStartEnd"
          minTickGap={8}
        />
        <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={32} />
        <ChartTooltip cursor={{ fillOpacity: 0.3 }} content={<ChartTooltipContent />} />
        <ChartLegend content={<ChartLegendContent />} />
        <Bar
          dataKey="ouvertures"
          fill="var(--color-ouvertures)"
          radius={[4, 4, 0, 0]}
          isAnimationActive={false}
        />
        <Bar
          dataKey="clotures"
          fill="var(--color-clotures)"
          radius={[4, 4, 0, 0]}
          isAnimationActive={false}
        />
      </BarChart>
    </ChartContainer>
  );
}
