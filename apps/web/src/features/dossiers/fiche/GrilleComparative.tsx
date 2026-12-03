'use client';

/**
 * Grille comparative des indicateurs d'évolution (ouverture → bilans → finale) : tableau (référence
 * accessible) et graphique en courbes (description textuelle, légende, motif de trait distinct par série).
 */
import {
  INDICATEURS,
  LIBELLES_ECHELLE_INDICATEUR,
  LIBELLES_INDICATEUR,
  type Indicateur,
} from '@diane/shared';
import { CartesianGrid, Line, LineChart, XAxis, YAxis } from 'recharts';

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
import { formaterDate } from '@/lib/dates';

import { evolutionIndicateur, moyenneIndicateurs, type PointIndicateurs } from './logique';

const CONFIG: ChartConfig = {
  stabiliteResidentielle: { label: LIBELLES_INDICATEUR.stabiliteResidentielle, color: 'var(--chart-1)' },
  autonomieFinanciere: { label: LIBELLES_INDICATEUR.autonomieFinanciere, color: 'var(--chart-2)' },
  insertion: { label: LIBELLES_INDICATEUR.insertion, color: 'var(--chart-3)' },
  bienEtre: { label: LIBELLES_INDICATEUR.bienEtre, color: 'var(--chart-4)' },
};

/** Motifs de trait distincts : l'identité des séries ne repose pas sur la seule couleur. */
const TIRETS: Record<Indicateur, string | undefined> = {
  stabiliteResidentielle: undefined,
  autonomieFinanciere: '6 3',
  insertion: '2 3',
  bienEtre: '8 3 2 3',
};

function signe(ecart: number): string {
  if (ecart > 0) return `+${ecart}`;
  if (ecart < 0) return `−${Math.abs(ecart)}`;
  return '0';
}

function description(serie: readonly PointIndicateurs[]): string {
  const parties = INDICATEURS.map((i) => {
    const evo = evolutionIndicateur(serie, i);
    return evo
      ? `${LIBELLES_INDICATEUR[i]} de ${evo.premier} à ${evo.dernier}`
      : `${LIBELLES_INDICATEUR[i]} : ${serie[0]?.indicateurs[i] ?? '—'}`;
  });
  return `Évolution des indicateurs sur ${serie.length} évaluation(s), échelle de 1 à 5 : ${parties.join(' ; ')}.`;
}

export function GrilleComparative({ serie }: { serie: readonly PointIndicateurs[] }) {
  const donnees = serie.map((p) => ({ libelle: p.libelle, ...p.indicateurs }));
  return (
    <Tabs defaultValue="tableau" className="gap-3">
      <TabsList aria-label="Affichage de la grille comparative">
        <TabsTrigger value="tableau" className="min-h-11 px-3 md:min-h-8">
          Tableau
        </TabsTrigger>
        <TabsTrigger value="graphique" className="min-h-11 px-3 md:min-h-8">
          Graphique
        </TabsTrigger>
      </TabsList>
      <TabsContent value="tableau">
        <div className="overflow-x-auto">
          <Table>
            <caption className="sr-only">
              Indicateurs d’évolution (1 : très précaire, 5 : stable / autonome) par évaluation
            </caption>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">Indicateur</TableHead>
                {serie.map((p) => (
                  <TableHead key={p.id} scope="col" className="text-center">
                    <span className="block">{p.libelle}</span>
                    <span className="text-muted-foreground block text-xs font-normal">
                      {formaterDate(p.dateMs)}
                    </span>
                  </TableHead>
                ))}
                {serie.length > 1 && (
                  <TableHead scope="col" className="text-center">
                    Évolution
                  </TableHead>
                )}
              </TableRow>
            </TableHeader>
            <TableBody>
              {INDICATEURS.map((i) => {
                const evo = evolutionIndicateur(serie, i);
                return (
                  <TableRow key={i}>
                    <TableHead scope="row" className="font-medium">
                      {LIBELLES_INDICATEUR[i]}
                    </TableHead>
                    {serie.map((p) => (
                      <TableCell
                        key={p.id}
                        className="text-center"
                        title={LIBELLES_ECHELLE_INDICATEUR[p.indicateurs[i]]}
                      >
                        {p.indicateurs[i]}
                      </TableCell>
                    ))}
                    {evo && (
                      <TableCell className="text-center font-medium">
                        <span className="sr-only">Écart entre la première et la dernière évaluation : </span>
                        {signe(evo.ecart)}
                      </TableCell>
                    )}
                  </TableRow>
                );
              })}
              <TableRow>
                <TableHead scope="row">Moyenne</TableHead>
                {serie.map((p) => (
                  <TableCell key={p.id} className="text-center font-medium">
                    {moyenneIndicateurs(p.indicateurs).toLocaleString('fr-CA')}
                  </TableCell>
                ))}
                {serie.length > 1 && <TableCell />}
              </TableRow>
            </TableBody>
          </Table>
        </div>
      </TabsContent>
      <TabsContent value="graphique">
        <ChartContainer
          config={CONFIG}
          className="aspect-auto h-72 w-full"
          role="img"
          aria-label={description(serie)}
        >
          <LineChart data={donnees} margin={{ left: 0, right: 16, top: 8, bottom: 8 }}>
            <CartesianGrid vertical={false} strokeDasharray="3 3" />
            <XAxis dataKey="libelle" tickLine={false} axisLine={false} interval={0} />
            <YAxis
              domain={[1, 5]}
              ticks={[1, 2, 3, 4, 5]}
              allowDecimals={false}
              width={24}
              tickLine={false}
            />
            <ChartTooltip content={<ChartTooltipContent />} />
            <ChartLegend content={<ChartLegendContent />} />
            {INDICATEURS.map((i) => (
              <Line
                key={i}
                dataKey={i}
                type="monotone"
                stroke={`var(--color-${i})`}
                strokeWidth={2}
                strokeDasharray={TIRETS[i]}
                dot={{ r: 4 }}
                isAnimationActive={false}
              />
            ))}
          </LineChart>
        </ChartContainer>
      </TabsContent>
    </Tabs>
  );
}
