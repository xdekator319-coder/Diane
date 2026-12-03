'use client';

/**
 * Génération des fichiers d'export (navigateur uniquement) : PDF (jsPDF + jspdf-autotable),
 * Excel (write-excel-file) et CSV, puis enregistrement sur l'appareil.
 * Les bibliothèques sont chargées à la demande (import dynamique) pour alléger la page.
 * Les tableaux reçus doivent déjà être MASQUÉS (`construireTableaux(…, { masquer: true })`).
 */
import {
  construireFeuilles,
  genererCsv,
  MENTION_ANONYMISATION,
  type TableauStat,
  type ValeurCellule,
} from './logique';

/** Enregistre un contenu sur l'appareil (lien de téléchargement temporaire, URL libérée ensuite). */
export function enregistrerBlob(blob: Blob, nomFichier: string): void {
  const url = URL.createObjectURL(blob);
  const lien = document.createElement('a');
  lien.href = url;
  lien.download = nomFichier;
  lien.rel = 'noopener';
  document.body.appendChild(lien);
  lien.click();
  lien.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Métadonnées du rapport (en-tête des exports). */
export interface MetadonneesRapport {
  titre: string;
  organisme: string;
  perimetre: string;
  periode: string;
  /** Date du calcul des agrégats (lisible). */
  calculeLe: string;
  /** Date de génération du fichier (lisible). */
  genereLe: string;
}

function lignesMetadonnees(m: MetadonneesRapport): [string, string][] {
  return [
    ['Organisme', m.organisme],
    ['Périmètre', m.perimetre],
    ['Période', m.periode],
    ['Données calculées le', m.calculeLe],
    ['Rapport généré le', m.genereLe],
  ];
}

export function genererCsvRapport(tableaux: readonly TableauStat[], m: MetadonneesRapport): Blob {
  const entete: ValeurCellule[][] = [[m.titre], ...lignesMetadonnees(m), [MENTION_ANONYMISATION]];
  return new Blob([genererCsv(tableaux, entete)], { type: 'text/csv;charset=utf-8' });
}

export async function genererExcelRapport(
  tableaux: readonly TableauStat[],
  m: MetadonneesRapport,
): Promise<Blob> {
  const { default: writeXlsxFile } = await import('write-excel-file/browser');
  const feuilles = construireFeuilles(tableaux, lignesMetadonnees(m));
  return writeXlsxFile(feuilles, { fontFamily: 'Calibri', fontSize: 11 }).toBlob();
}

/** Texte compatible avec les polices standard de jsPDF (WinAnsi) : remplace les rares caractères hors jeu. */
export function textePdf(v: ValeurCellule): string {
  if (v === null) return '';
  const texte = typeof v === 'number' ? String(v).replace('.', ',') : v;
  return texte.replace(/[≥]/g, '>=').replace(/[≤]/g, '<=').replace(/ /g, ' ');
}

interface DocAvecTableau {
  lastAutoTable?: { finalY?: number };
}

/** Rapport PDF mis en page : titre, métadonnées, mention d'anonymisation, un tableau par thème, pied de page. */
export async function genererPdfRapport(
  tableaux: readonly TableauStat[],
  m: MetadonneesRapport,
): Promise<Blob> {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const doc = new jsPDF({ unit: 'pt', format: 'letter' });
  const marge = 48;
  const largeur = doc.internal.pageSize.getWidth() - marge * 2;
  const hauteurPage = doc.internal.pageSize.getHeight();
  doc.setProperties({ title: m.titre, subject: 'Statistiques anonymisées', creator: 'Diane' });

  let y = marge;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.text(textePdf(m.titre), marge, y);
  y += 22;
  doc.setFontSize(12);
  doc.text(textePdf(m.organisme), marge, y);
  y += 20;

  doc.setFontSize(10);
  for (const [cle, valeur] of lignesMetadonnees(m).slice(1)) {
    doc.setFont('helvetica', 'bold');
    doc.text(`${textePdf(cle)} :`, marge, y);
    doc.setFont('helvetica', 'normal');
    doc.text(textePdf(valeur), marge + 130, y);
    y += 14;
  }
  y += 6;
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(9);
  const mention = doc.splitTextToSize(textePdf(MENTION_ANONYMISATION), largeur) as string[];
  doc.text(mention, marge, y);
  y += mention.length * 11 + 14;

  for (const t of tableaux) {
    if (y > hauteurPage - 120) {
      doc.addPage();
      y = marge;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.text(textePdf(t.titre), marge, y);
    autoTable(doc, {
      startY: y + 8,
      margin: { left: marge, right: marge, bottom: marge + 10 },
      head: [t.colonnes.map(textePdf)],
      body: t.lignes.map((l) => l.map(textePdf)),
      theme: 'grid',
      styles: { font: 'helvetica', fontSize: 9, cellPadding: 4 },
      headStyles: { fillColor: [38, 70, 83], textColor: 255, fontStyle: 'bold' },
      columnStyles: Object.fromEntries(
        t.colonnes.slice(1).map((_, i) => [String(i + 1), { halign: 'right' }]),
      ),
    });
    y = ((doc as unknown as DocAvecTableau).lastAutoTable?.finalY ?? y + 40) + 8;
    if (t.note) {
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(8);
      const note = doc.splitTextToSize(textePdf(t.note), largeur) as string[];
      doc.text(note, marge, y + 6);
      y += note.length * 10 + 6;
    }
    y += 18;
  }

  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.text(textePdf(`${m.organisme} — ${m.titre} — données anonymisées`), marge, hauteurPage - 24);
    doc.text(`Page ${p} / ${pages}`, marge + largeur, hauteurPage - 24, { align: 'right' });
  }
  return doc.output('blob');
}
