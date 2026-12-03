'use client';

/**
 * Droit d'accès : export complet d'un dossier (`GET /api/admin/dossiers/:id/export`, journalisé par
 * l'API avec l'action `export`), enregistré en JSON (version intégrale) et en PDF (version lisible).
 */
import { reponseExportDossierSchema, type ReponseExportDossier } from '@diane/shared';

import { enregistrerBlob, textePdf } from '@/features/statistiques';
import { appelApi } from '@/lib/api';
import { dateCivileAujourdhui, formaterDateHeure } from '@/lib/dates';

import { aplatir, LIBELLES_SOUS_COLLECTION, nomFichierExportDossier } from './logique';

export async function chargerExportDossier(dossierId: string): Promise<ReponseExportDossier> {
  return appelApi('GET', `/admin/dossiers/${encodeURIComponent(dossierId)}/export`, {
    schema: reponseExportDossierSchema,
  });
}

interface DocAvecTableau {
  lastAutoTable?: { finalY?: number };
}

/** Version lisible (PDF) : une section par type de renseignement, un tableau « champ / valeur » par élément. */
export async function genererPdfExportDossier(
  donnees: ReponseExportDossier,
  numero: string,
  organisme: string,
): Promise<Blob> {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const doc = new jsPDF({ unit: 'pt', format: 'letter' });
  const marge = 48;
  const largeur = doc.internal.pageSize.getWidth() - marge * 2;
  const hauteurPage = doc.internal.pageSize.getHeight();
  doc.setProperties({ title: `Export du dossier ${numero}`, creator: 'Diane' });

  let y = marge;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text(textePdf(`Renseignements personnels — dossier ${numero}`), marge, y);
  y += 20;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text(textePdf(`${organisme} — exporté le ${formaterDateHeure(donnees.exporteLe)}`), marge, y);
  y += 14;
  const avis = doc.splitTextToSize(
    textePdf(
      'Document CONFIDENTIEL remis au titre du droit d’accès. La version JSON jointe fait foi ; les fichiers des pièces justificatives sont listés et peuvent être remis séparément.',
    ),
    largeur,
  ) as string[];
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(9);
  doc.text(avis, marge, y);
  y += avis.length * 11 + 12;

  const section = (titre: string, lignes: [string, string][]) => {
    if (lignes.length === 0) return;
    if (y > hauteurPage - 100) {
      doc.addPage();
      y = marge;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text(textePdf(titre), marge, y);
    autoTable(doc, {
      startY: y + 6,
      margin: { left: marge, right: marge, bottom: marge },
      head: [['Champ', 'Valeur']],
      body: lignes.map(([c, v]) => [textePdf(c), textePdf(v)]),
      theme: 'grid',
      styles: { font: 'helvetica', fontSize: 8, cellPadding: 3, overflow: 'linebreak' },
      headStyles: { fillColor: [38, 70, 83], textColor: 255 },
      columnStyles: { 0: { cellWidth: 170 } },
    });
    y = ((doc as unknown as DocAvecTableau).lastAutoTable?.finalY ?? y + 40) + 18;
  };

  section('Fiche du dossier', aplatir(donnees.dossier));
  for (const [nom, elements] of Object.entries(donnees.sousCollections)) {
    const libelle = LIBELLES_SOUS_COLLECTION[nom] ?? nom;
    elements.forEach((element, i) => section(`${libelle} (${i + 1}/${elements.length})`, aplatir(element)));
  }
  section(
    'Fichiers conservés',
    donnees.fichiers.map((f): [string, string] => [
      f.nomOriginal,
      `${f.mime}, ${Math.ceil(f.taille / 1024)} Ko`,
    ]),
  );

  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.text(textePdf(`Confidentiel — dossier ${numero}`), marge, hauteurPage - 24);
    doc.text(`Page ${p} / ${pages}`, marge + largeur, hauteurPage - 24, { align: 'right' });
  }
  return doc.output('blob');
}

/** Télécharge l'export (JSON intégral + PDF lisible). L'API journalise l'export. */
export async function exporterDossier(dossierId: string, numero: string, organisme: string): Promise<void> {
  const donnees = await chargerExportDossier(dossierId);
  const date = dateCivileAujourdhui();
  enregistrerBlob(
    new Blob([JSON.stringify(donnees, null, 2)], { type: 'application/json' }),
    nomFichierExportDossier(numero, date, 'json'),
  );
  const pdf = await genererPdfExportDossier(donnees, numero, organisme);
  enregistrerBlob(pdf, nomFichierExportDossier(numero, date, 'pdf'));
}
