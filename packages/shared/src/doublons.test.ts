import { describe, expect, it } from 'vitest';

import { estDoublonPotentiel, MOTIFS_DOUBLON, scoreDoublon, SEUIL_DOUBLON } from './doublons';

const base = { nom: 'Tremblay', prenom: 'Zoé', dateNaissance: '1990-04-12' };

describe('scoreDoublon', () => {
  it('clé exacte (accents et casse ignorés)', () => {
    const r = scoreDoublon(base, { nom: 'TREMBLAY', prenom: 'zoe', dateNaissance: '1990-04-12' });
    expect(r.score).toBeGreaterThanOrEqual(90);
    expect(r.motifs).toContain(MOTIFS_DOUBLON.cleExacte);
    expect(estDoublonPotentiel(r)).toBe(true);
  });

  it('noms proches (Levenshtein ≤ 2) avec la même date de naissance', () => {
    const r = scoreDoublon(base, { nom: 'Tremblai', prenom: 'Zoey', dateNaissance: '1990-04-12' });
    expect(r.motifs).toContain(MOTIFS_DOUBLON.nomsProches);
    expect(r.score).toBeGreaterThanOrEqual(SEUIL_DOUBLON);
  });

  it('noms proches mais date de naissance différente : pas de doublon', () => {
    const r = scoreDoublon(base, { nom: 'Tremblai', prenom: 'Zoey', dateNaissance: '1991-04-12' });
    expect(r.score).toBe(0);
    expect(estDoublonPotentiel(r)).toBe(false);
  });

  it('noms trop éloignés : pas de rapprochement', () => {
    const r = scoreDoublon(base, { nom: 'Bouchard', prenom: 'Zoé', dateNaissance: '1990-04-12' });
    expect(r.motifs).not.toContain(MOTIFS_DOUBLON.nomsProches);
    expect(r.score).toBeLessThan(SEUIL_DOUBLON);
  });

  it('inversion nom/prénom', () => {
    const r = scoreDoublon(base, { nom: 'Zoé', prenom: 'Tremblay', dateNaissance: '1990-04-12' });
    expect(r.motifs).toContain(MOTIFS_DOUBLON.inversion);
    expect(estDoublonPotentiel(r)).toBe(true);
  });

  it('même téléphone (formats différents)', () => {
    const r = scoreDoublon(
      { nom: 'A', prenom: 'B', telephones: ['+1 514-555-0199'] },
      { nom: 'C', prenom: 'D', telephones: ['(514) 555 0199'] },
    );
    expect(r.motifs).toEqual([MOTIFS_DOUBLON.telephone]);
    expect(r.score).toBe(40);
  });

  it('même courriel', () => {
    const r = scoreDoublon(
      { nom: 'A', prenom: 'B', courriel: 'Personne@Exemple.org ' },
      { nom: 'C', prenom: 'D', courriel: 'personne@exemple.org' },
    );
    expect(r.motifs).toEqual([MOTIFS_DOUBLON.courriel]);
  });

  it('cumul plafonné à 100 et motifs multiples', () => {
    const r = scoreDoublon(
      { ...base, telephones: ['5145550199'], courriel: 'a@exemple.org' },
      { ...base, telephones: ['514-555-0199'], courriel: 'a@exemple.org' },
    );
    expect(r.score).toBe(100);
    expect(r.motifs).toHaveLength(3);
  });

  it('mêmes noms, une date de naissance absente : doublon signalé (Q-28)', () => {
    const r = scoreDoublon(
      { nom: 'Dupont', prenom: 'Jean' },
      { ...{ nom: 'Dupont', prenom: 'Jean' }, dateNaissance: '1980-01-01' },
    );
    expect(r.motifs).toEqual([MOTIFS_DOUBLON.memesNomsDateInconnue]);
    expect(estDoublonPotentiel(r)).toBe(true);
    expect(
      estDoublonPotentiel(scoreDoublon({ nom: 'Roy', prenom: 'Luc' }, { nom: 'Roy', prenom: 'Luc' })),
    ).toBe(true);
  });

  it('mêmes noms, dates de naissance différentes : signal faible', () => {
    const r = scoreDoublon(
      { nom: 'Roy', prenom: 'Luc', dateNaissance: '1980-01-01' },
      { nom: 'Roy', prenom: 'Luc', dateNaissance: '1991-05-12' },
    );
    expect(r.motifs).toEqual([MOTIFS_DOUBLON.memesNoms]);
    expect(estDoublonPotentiel(r)).toBe(false);
  });

  it('personnes différentes : score nul', () => {
    expect(scoreDoublon(base, { nom: 'Gagnon', prenom: 'Luc', dateNaissance: '1970-01-01' })).toEqual({
      score: 0,
      motifs: [],
    });
  });
});
