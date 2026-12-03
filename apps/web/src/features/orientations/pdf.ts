'use client';

/**
 * Export PDF de la fiche de liaison (jsPDF, chargé à la demande). Le document est produit
 * localement dans le navigateur : rien n'est envoyé à un serveur.
 */
import { texteCompatiblePdf } from './logique';

const MARGE_MM = 20;
const INTERLIGNE_MM = 5.5;

/** Génère et télécharge le PDF d'une fiche de liaison. */
export async function telechargerFicheLiaisonPdf(texte: string, nomFichier: string): Promise<void> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: 'letter' });
  doc.setProperties({ title: 'Fiche de liaison', creator: 'Diane' });
  const largeur = doc.internal.pageSize.getWidth() - 2 * MARGE_MM;
  const hauteurPage = doc.internal.pageSize.getHeight();
  let y = MARGE_MM;

  const paragraphes = texteCompatiblePdf(texte).split('\n');
  paragraphes.forEach((paragraphe, index) => {
    // Première ligne du document et intertitres (lignes en majuscules) en gras.
    const intertitre =
      index === 0 || (/^[A-ZÀ-Ÿ' -]{6,}$/.test(paragraphe.trim()) && paragraphe.trim() !== '');
    doc.setFont('helvetica', intertitre ? 'bold' : 'normal');
    doc.setFontSize(index === 0 ? 14 : 11);
    const lignes: string[] =
      paragraphe.trim() === '' ? [''] : (doc.splitTextToSize(paragraphe, largeur) as string[]);
    for (const l of lignes) {
      if (y > hauteurPage - MARGE_MM) {
        doc.addPage();
        y = MARGE_MM;
      }
      doc.text(l, MARGE_MM, y);
      y += index === 0 ? INTERLIGNE_MM + 2 : INTERLIGNE_MM;
    }
  });

  const pages = doc.getNumberOfPages();
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.text(`Confidentiel - page ${i} / ${pages}`, MARGE_MM, hauteurPage - 10);
  }
  doc.save(nomFichier);
}
