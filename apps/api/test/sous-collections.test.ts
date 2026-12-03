/**
 * N-06 : toute sous-collection de `dossiers/{dossierId}` déclarée dans les règles Firestore doit être connue
 * de l'API (effacement, export, fusion) — sinon ses documents survivraient à l'effacement d'un dossier.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { SOUS_COLLECTIONS_DOSSIER, SOUS_COLLECTIONS_HORS_EFFACEMENT } from '../src/lib/dossiers';

const REGLES = fileURLToPath(new URL('../../../firebase/firestore.rules', import.meta.url).href);

/** Noms des collections imbriquées (à toute profondeur) sous `match /dossiers/{dossierId}`. */
function sousCollectionsDesRegles(texte: string): string[] {
  // Commentaires retirés (les règles n'ont pas de chaîne contenant « // » ou des accolades significatives).
  const sansCommentaires = texte.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  const debut = /match\s+\/dossiers\/\{dossierId\}\s*\{/.exec(sansCommentaires);
  if (!debut) throw new Error('Bloc « match /dossiers/{dossierId} » introuvable dans les règles.');
  let profondeur = 1;
  let i = debut.index + debut[0].length;
  const ouverture = i;
  for (; i < sansCommentaires.length && profondeur > 0; i++) {
    const car = sansCommentaires[i];
    if (car === '{') profondeur++;
    else if (car === '}') profondeur--;
  }
  if (profondeur !== 0) throw new Error('Accolades non équilibrées dans le bloc des dossiers.');
  const bloc = sansCommentaires.slice(ouverture, i - 1);
  return [...bloc.matchAll(/match\s+\/([A-Za-z0-9_]+)\/\{[^}]+\}/g)].map((m) => m[1]!);
}

describe('N-06 : sous-collections des dossiers', () => {
  it('toute sous-collection des règles est effacée par l’API (ou exclue avec une raison)', () => {
    const regles = sousCollectionsDesRegles(readFileSync(REGLES, 'utf8'));
    expect(regles.length).toBeGreaterThan(5);
    const connues = new Set<string>([
      ...SOUS_COLLECTIONS_DOSSIER,
      ...Object.keys(SOUS_COLLECTIONS_HORS_EFFACEMENT),
    ]);
    const oubliees = regles.filter((n) => !connues.has(n));
    expect(oubliees, `à ajouter à SOUS_COLLECTIONS_DOSSIER : ${oubliees.join(', ')}`).toEqual([]);
    expect(regles).toContain('clotures');
  });

  it('les exclusions sont justifiées', () => {
    for (const [nom, raison] of Object.entries(SOUS_COLLECTIONS_HORS_EFFACEMENT)) {
      expect(raison.trim().length, nom).toBeGreaterThan(10);
      expect(SOUS_COLLECTIONS_DOSSIER as readonly string[]).not.toContain(nom);
    }
  });

  it('analyse : imbrication et commentaires', () => {
    const exemple = `
      match /dossiers/{dossierId} {
        allow read: if true;
        // match /commentee/{id} { }
        /* match /bloc/{id} {} */
        match /a/{id} {
          match /b/{x} { allow read: if true; }
        }
      }
      match /autre/{id} { match /c/{y} {} }
    `;
    expect(sousCollectionsDesRegles(exemple)).toEqual(['a', 'b']);
  });
});
