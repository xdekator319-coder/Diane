'use client';

import type { StatistiquesGlobales } from '@diane/shared';
import { FileDownIcon, FileSpreadsheetIcon, FileTextIcon } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { journaliser } from '@/lib/audit';
import { dateCivileAujourdhui, formaterDateHeure } from '@/lib/dates';

import {
  enregistrerBlob,
  genererCsvRapport,
  genererExcelRapport,
  genererPdfRapport,
  type MetadonneesRapport,
} from '../exports';
import {
  construireTableaux,
  libellePeriodeExport,
  MENTION_ANONYMISATION,
  nomFichierExport,
  type OptionPerimetre,
} from '../logique';

type Format = 'pdf' | 'xlsx' | 'csv';

const LIBELLES_FORMAT: Record<Format, string> = { pdf: 'PDF', xlsx: 'Excel', csv: 'CSV' };

/**
 * Exports anonymisés (niveau 3) : PDF mis en page, classeur Excel (une feuille par thème) et CSV.
 * Petits effectifs TOUJOURS masqués. Chaque export est journalisé (`export`).
 */
export function PanneauExports({
  stats,
  option,
  organisme,
  fileActivePermise,
}: {
  stats: StatistiquesGlobales;
  option: OptionPerimetre;
  organisme: string;
  /** La file active (noms du personnel) peut être incluse (niveaux ≥ 2). */
  fileActivePermise: boolean;
}) {
  const [inclureFileActive, setInclureFileActive] = useState(false);
  const [enCours, setEnCours] = useState<Format | null>(null);

  const exporter = async (format: Format) => {
    setEnCours(format);
    try {
      const tableaux = construireTableaux(stats, {
        masquer: true,
        inclureFileActive: fileActivePermise && inclureFileActive,
      });
      const meta: MetadonneesRapport = {
        titre: 'Rapport statistique d’activité',
        organisme,
        perimetre: option.libelle,
        // Q-19 : seul le tableau mensuel couvre 12 mois ; les autres totaux sont cumulés depuis la mise en service.
        periode: libellePeriodeExport(stats),
        calculeLe: formaterDateHeure(stats.genereLe),
        genereLe: formaterDateHeure(new Date()),
      };
      const blob =
        format === 'pdf'
          ? await genererPdfRapport(tableaux, meta)
          : format === 'xlsx'
            ? await genererExcelRapport(tableaux, meta)
            : genererCsvRapport(tableaux, meta);
      enregistrerBlob(blob, nomFichierExport(option, dateCivileAujourdhui(), format));
      journaliser({
        action: 'export',
        cible: { type: 'statistiques', id: option.id },
        details: `Export ${LIBELLES_FORMAT[format]} anonymisé — ${option.libelle}${
          inclureFileActive && fileActivePermise ? ' (avec file active par intervenant)' : ''
        }`,
      });
      toast.success(`Rapport ${LIBELLES_FORMAT[format]} généré.`);
    } catch {
      toast.error(`Le rapport ${LIBELLES_FORMAT[format]} n’a pas pu être généré. Réessayez.`);
    } finally {
      setEnCours(null);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2 className="text-base font-semibold">Exports anonymisés</h2>
        </CardTitle>
        <CardDescription>
          Pour les bilans annuels et les comptes rendus aux partenaires financiers. {MENTION_ANONYMISATION}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {fileActivePermise ? (
          <div className="flex items-start gap-3">
            <Checkbox
              id="inclure-file-active"
              checked={inclureFileActive}
              onCheckedChange={(v) => setInclureFileActive(v === true)}
              className="mt-0.5"
            />
            <Label htmlFor="inclure-file-active" className="leading-snug font-normal">
              Inclure la file active par intervenant·e (noms des membres du personnel). À éviter pour un
              document diffusé à l’extérieur de l’organisme.
            </Label>
          </div>
        ) : null}
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button className="h-11 md:h-9" disabled={enCours !== null} onClick={() => void exporter('pdf')}>
            <FileTextIcon aria-hidden /> {enCours === 'pdf' ? 'Génération…' : 'Rapport PDF'}
          </Button>
          <Button
            variant="outline"
            className="h-11 md:h-9"
            disabled={enCours !== null}
            onClick={() => void exporter('xlsx')}
          >
            <FileSpreadsheetIcon aria-hidden /> {enCours === 'xlsx' ? 'Génération…' : 'Classeur Excel'}
          </Button>
          <Button
            variant="outline"
            className="h-11 md:h-9"
            disabled={enCours !== null}
            onClick={() => void exporter('csv')}
          >
            <FileDownIcon aria-hidden /> {enCours === 'csv' ? 'Génération…' : 'Fichier CSV'}
          </Button>
        </div>
        <p className="text-muted-foreground text-xs" aria-live="polite">
          {enCours ? `Génération du fichier ${LIBELLES_FORMAT[enCours]} en cours…` : ''}
        </p>
      </CardContent>
    </Card>
  );
}
