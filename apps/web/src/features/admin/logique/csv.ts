/**
 * Génération CSV sûre (RFC 4180) avec neutralisation des formules de tableur
 * (« injection CSV » : une cellule commençant par `=`, `+`, `-`, `@`, tabulation ou retour chariot
 * serait interprétée comme une formule par Excel, LibreOffice ou Google Sheets).
 */

export interface OptionsCsv {
  /** Séparateur de champs (défaut `;`, attendu par Excel en français canadien). */
  separateur?: string;
}

/** Caractères qui déclenchent l'interprétation d'une cellule comme formule. */
const DEBUT_FORMULE = /^[=+\-@\t\r]/;

/** Neutralise une éventuelle formule en préfixant la cellule d'une apostrophe. */
export function neutraliserFormule(valeur: string): string {
  return DEBUT_FORMULE.test(valeur) ? `'${valeur}` : valeur;
}

/** Échappe une cellule : neutralisation des formules, puis guillemets si nécessaire. */
export function echapperCellule(
  valeur: string | number | boolean | null | undefined,
  options: OptionsCsv = {},
): string {
  const separateur = options.separateur ?? ';';
  if (valeur === null || valeur === undefined) return '';
  const texte = neutraliserFormule(String(valeur));
  const doitEncadrer =
    texte.includes(separateur) || texte.includes('"') || texte.includes('\n') || texte.includes('\r');
  return doitEncadrer ? `"${texte.replace(/"/g, '""')}"` : texte;
}

/** Une ligne CSV (sans fin de ligne). */
export function ligneCsv(
  cellules: readonly (string | number | boolean | null | undefined)[],
  options: OptionsCsv = {},
): string {
  return cellules.map((c) => echapperCellule(c, options)).join(options.separateur ?? ';');
}

/** Marque d'ordre des octets UTF-8 : Excel reconnaît alors l'encodage (accents). */
export const BOM_UTF8 = '﻿';

/** Déclenche le téléchargement d'un texte CSV sur l'appareil (navigateur uniquement). */
export function telechargerCsv(contenu: string, nomFichier: string): void {
  const blob = new Blob([BOM_UTF8, contenu], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const lien = document.createElement('a');
  lien.href = url;
  lien.download = nomFichier;
  lien.rel = 'noopener';
  document.body.appendChild(lien);
  lien.click();
  lien.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
