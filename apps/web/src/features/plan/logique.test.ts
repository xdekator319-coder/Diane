import { describe, expect, it } from 'vitest';

import {
  avancementObjectif,
  comparaisonVide,
  comparerPlans,
  deplacement,
  estEnRetard,
  etapeDepuisSuggestion,
  instantanePlan,
  objectifDepuisSuggestion,
  planTropVolumineux,
  prochainOrdre,
  progressionGlobale,
  trierParOrdre,
  type EtapeAvecId,
  type ObjectifAvecId,
} from './logique';

const audit = {
  creeLe: { seconds: 1, nanoseconds: 0 },
  creePar: 'u1',
  modifieLe: { seconds: 2, nanoseconds: 0 },
  modifiePar: 'u1',
};

function objectif(id: string, partiel: Partial<ObjectifAvecId> = {}): ObjectifAvecId {
  return {
    id,
    titre: `Objectif ${id}`,
    domaine: 'logement',
    horizon: 'court',
    statut: 'actif',
    partageBeneficiaire: false,
    ordre: 1,
    ...audit,
    ...partiel,
  };
}

function etape(id: string, objectifId: string, partiel: Partial<EtapeAvecId> = {}): EtapeAvecId {
  return {
    id,
    objectifId,
    titre: `Étape ${id}`,
    responsableType: 'intervenant',
    statut: 'a_planifier',
    partageBeneficiaire: false,
    ordre: 1,
    ...audit,
    ...partiel,
  };
}

const AUJOURDHUI = '2026-12-03';

describe('ordre', () => {
  it('trie par ordre puis titre ; prochain ordre après le dernier', () => {
    const l = [
      objectif('b', { ordre: 2 }),
      objectif('a', { ordre: 1, titre: 'Zèbre' }),
      objectif('c', { ordre: 1, titre: 'Abeille' }),
    ];
    expect(trierParOrdre(l).map((o) => o.id)).toEqual(['c', 'a', 'b']);
    expect(prochainOrdre(l)).toBe(3);
    expect(prochainOrdre([])).toBe(1);
  });

  it('déplacement : échange les ordres, refuse aux extrémités, départage les égalités', () => {
    const l = [objectif('a', { ordre: 1 }), objectif('b', { ordre: 2 }), objectif('c', { ordre: 3 })];
    expect(deplacement(l, 'b', -1)).toEqual([
      { id: 'b', ordre: 1 },
      { id: 'a', ordre: 2 },
    ]);
    expect(deplacement(l, 'a', -1)).toBeNull();
    expect(deplacement(l, 'c', 1)).toBeNull();
    const egaux = [objectif('a', { ordre: 1 }), objectif('b', { ordre: 1 })];
    expect(deplacement(egaux, 'b', -1)).toEqual([
      { id: 'b', ordre: 0.5 },
      { id: 'a', ordre: 1 },
    ]);
    expect(deplacement(egaux, 'a', 1)).toEqual([
      { id: 'a', ordre: 1.5 },
      { id: 'b', ordre: 1 },
    ]);
  });
});

describe('avancement', () => {
  it('étape en retard : échéance dépassée et non atteinte', () => {
    expect(estEnRetard({ echeance: '2026-12-02', statut: 'en_cours' }, AUJOURDHUI)).toBe(true);
    expect(estEnRetard({ echeance: '2026-12-03', statut: 'en_cours' }, AUJOURDHUI)).toBe(false);
    expect(estEnRetard({ echeance: '2026-12-02', statut: 'atteint' }, AUJOURDHUI)).toBe(false);
    expect(estEnRetard({ echeance: '2026-11-01', statut: 'reporte' }, AUJOURDHUI)).toBe(true);
    expect(estEnRetard({ statut: 'en_cours' }, AUJOURDHUI)).toBe(false);
  });

  it('avancement d’un objectif', () => {
    const etapes = [
      etape('1', 'o', { statut: 'atteint' }),
      etape('2', 'o', { statut: 'en_cours', echeance: '2026-11-30' }),
      etape('3', 'o'),
      etape('4', 'o', { statut: 'atteint' }),
    ];
    expect(avancementObjectif(objectif('o'), etapes, AUJOURDHUI)).toEqual({
      total: 4,
      atteintes: 2,
      enRetard: 1,
      pourcentage: 50,
    });
    expect(avancementObjectif(objectif('o'), [], AUJOURDHUI).pourcentage).toBe(0);
    expect(avancementObjectif(objectif('o', { statut: 'atteint' }), [], AUJOURDHUI).pourcentage).toBe(100);
  });

  it('progression globale : moyenne des objectifs non abandonnés', () => {
    const objectifs = [
      objectif('a'),
      objectif('b', { statut: 'atteint' }),
      objectif('c', { statut: 'abandonne' }),
    ];
    const etapes = [
      etape('1', 'a', { statut: 'atteint' }),
      etape('2', 'a', { echeance: '2026-01-01' }),
      etape('3', 'c', { statut: 'atteint' }),
    ];
    expect(progressionGlobale(objectifs, etapes, AUJOURDHUI)).toEqual({
      total: 2,
      atteintes: 1,
      enRetard: 1,
      pourcentage: 75, // (50 + 100) / 2
      objectifs: 2,
      objectifsAtteints: 1,
    });
    expect(progressionGlobale([objectif('x', { statut: 'abandonne' })], [], AUJOURDHUI)).toBeNull();
  });
});

describe('révisions', () => {
  it('instantané : champs de saisie + id, sans audit ni undefined, trié', () => {
    const i = instantanePlan(
      [objectif('b', { ordre: 2 }), objectif('a', { ordre: 1, description: undefined })],
      [etape('e', 'a', { echeance: '2027-01-15', responsableNom: undefined })],
    );
    expect(i.objectifs.map((o) => o.id)).toEqual(['a', 'b']);
    expect(i.objectifs[0]).toEqual({
      id: 'a',
      titre: 'Objectif a',
      domaine: 'logement',
      horizon: 'court',
      statut: 'actif',
      partageBeneficiaire: false,
      ordre: 1,
    });
    expect(Object.keys(i.etapes[0]!)).not.toContain('creeLe');
    expect(Object.keys(i.etapes[0]!)).not.toContain('responsableNom');
    expect(i.etapes[0]!.echeance).toBe('2027-01-15');
  });

  it('borne l’instantané aux limites des règles', () => {
    const beaucoup = Array.from({ length: 205 }, (_, k) => objectif(`o${k}`, { ordre: k }));
    expect(instantanePlan(beaucoup, []).objectifs).toHaveLength(200);
    expect(planTropVolumineux(201, 0)).toBe(true);
    expect(planTropVolumineux(10, 1000)).toBe(false);
  });

  it('comparaison : ajouts, retraits, changements de statut', () => {
    const avant = instantanePlan(
      [objectif('a'), objectif('b')],
      [etape('1', 'a'), etape('2', 'b', { statut: 'en_cours' })],
    );
    const apres = instantanePlan(
      [objectif('a', { statut: 'atteint' }), objectif('c')],
      [etape('2', 'b', { statut: 'atteint' }), etape('3', 'c')],
    );
    const c = comparerPlans(avant, apres);
    expect(c.objectifsAjoutes.map((o) => o.id)).toEqual(['c']);
    expect(c.objectifsRetires.map((o) => o.id)).toEqual(['b']);
    expect(c.objectifsStatut).toEqual([{ id: 'a', titre: 'Objectif a', de: 'actif', a: 'atteint' }]);
    expect(c.etapesAjoutees.map((e) => e.id)).toEqual(['3']);
    expect(c.etapesRetirees.map((e) => e.id)).toEqual(['1']);
    expect(c.etapesStatut).toEqual([{ id: '2', titre: 'Étape 2', de: 'en_cours', a: 'atteint' }]);
    expect(comparaisonVide(c)).toBe(false);
    expect(comparaisonVide(comparerPlans(apres, apres))).toBe(true);
  });
});

describe('pré-remplissage depuis une suggestion (point d’extension Ari)', () => {
  it('nettoie, valide et ne partage jamais par défaut', () => {
    const v = objectifDepuisSuggestion(
      {
        titre: '  Trouver   un logement  ',
        domaine: 'inconnu',
        horizon: 'long',
        description: 'x'.repeat(3000),
      },
      'social',
    );
    expect(v).toMatchObject({
      titre: 'Trouver un logement',
      domaine: 'social',
      horizon: 'long',
      statut: 'actif',
      partageBeneficiaire: false,
    });
    expect(v.description).toHaveLength(2000);
    expect(
      objectifDepuisSuggestion({ titre: 'x', domaine: 'logement', horizon: '?' }, 'social'),
    ).toMatchObject({
      domaine: 'logement',
      horizon: 'court',
    });
  });

  it('étape : responsable et échéance validés', () => {
    expect(
      etapeDepuisSuggestion({ titre: 'Appeler', responsableType: 'partenaire', echeance: '2027-02-30' }),
    ).toEqual({
      titre: 'Appeler',
      description: undefined,
      ressources: undefined,
      responsableType: 'partenaire',
      echeance: undefined,
      statut: 'a_planifier',
      partageBeneficiaire: false,
    });
    expect(
      etapeDepuisSuggestion({ titre: 'A', responsableType: 'pirate', echeance: '2027-02-28' }),
    ).toMatchObject({
      responsableType: 'intervenant',
      echeance: '2027-02-28',
    });
  });
});
