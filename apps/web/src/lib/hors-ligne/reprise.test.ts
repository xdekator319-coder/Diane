import { describe, expect, it, vi } from 'vitest';

import {
  calculerDelaiReprise,
  creerPlanificateurReprise,
  DELAI_REPRISE_BASE_MS,
  DELAI_REPRISE_PLAFOND_MS,
  type MinuterieReprise,
} from './reprise';

describe('calculerDelaiReprise', () => {
  it('double à chaque niveau à partir de 60 s', () => {
    expect(calculerDelaiReprise(0)).toBe(60_000);
    expect(calculerDelaiReprise(1)).toBe(120_000);
    expect(calculerDelaiReprise(2)).toBe(240_000);
    expect(calculerDelaiReprise(3)).toBe(480_000);
  });

  it('est plafonné à 15 min, même pour un niveau très élevé', () => {
    expect(calculerDelaiReprise(4)).toBe(DELAI_REPRISE_PLAFOND_MS);
    expect(calculerDelaiReprise(10_000)).toBe(DELAI_REPRISE_PLAFOND_MS);
    expect(calculerDelaiReprise(Number.POSITIVE_INFINITY)).toBe(DELAI_REPRISE_PLAFOND_MS);
  });

  it('traite un niveau négatif ou invalide comme le premier', () => {
    expect(calculerDelaiReprise(-3)).toBe(DELAI_REPRISE_BASE_MS);
    expect(calculerDelaiReprise(Number.NaN)).toBe(DELAI_REPRISE_BASE_MS);
  });

  it('accepte une base et un plafond personnalisés', () => {
    expect(calculerDelaiReprise(2, 10, 35)).toBe(35);
    expect(calculerDelaiReprise(1, 10, 35)).toBe(20);
  });
});

/** Minuterie simulée : on déclenche à la main la dernière échéance armée. */
function minuterieSimulee() {
  const armees = new Map<number, { rappel: () => void; delai: number }>();
  let suivant = 1;
  const minuterie: MinuterieReprise = {
    armer: (rappel, delai) => {
      const jeton = suivant++;
      armees.set(jeton, { rappel, delai });
      return jeton;
    },
    annuler: (jeton) => void armees.delete(jeton as number),
  };
  const declencher = () => {
    const [jeton, entree] = [...armees.entries()].at(-1) ?? [];
    if (jeton === undefined || !entree) throw new Error('aucune minuterie armée');
    armees.delete(jeton);
    entree.rappel();
  };
  const delais = () => [...armees.values()].map((a) => a.delai);
  return { minuterie, declencher, delais };
}

function scenario() {
  const etat = { enLigne: true, echecs: true };
  const sim = minuterieSimulee();
  const declencher = vi.fn();
  const planificateur = creerPlanificateurReprise({
    declencher,
    estEnLigne: () => etat.enLigne,
    aDesEchecsTransitoires: () => etat.echecs,
    minuterie: sim.minuterie,
  });
  return { etat, sim, declencher, planificateur };
}

describe('creerPlanificateurReprise', () => {
  it('arme 60 s puis recule 2, 4, 8 min jusqu’au plafond de 15 min', () => {
    const { sim, declencher, planificateur } = scenario();
    const delaisObserves: number[] = [];
    for (let i = 0; i < 6; i++) {
      planificateur.evaluer();
      delaisObserves.push(...sim.delais());
      sim.declencher();
    }
    expect(delaisObserves).toEqual([60_000, 120_000, 240_000, 480_000, 900_000, 900_000]);
    expect(declencher).toHaveBeenCalledTimes(6);
  });

  it('n’arme rien hors-ligne ni sans échec transitoire, et annule une minuterie armée', () => {
    const { etat, sim, planificateur } = scenario();
    etat.enLigne = false;
    planificateur.evaluer();
    expect(sim.delais()).toEqual([]);

    etat.enLigne = true;
    etat.echecs = false;
    planificateur.evaluer();
    expect(sim.delais()).toEqual([]);

    etat.echecs = true;
    planificateur.evaluer();
    expect(sim.delais()).toEqual([60_000]);
    etat.enLigne = false;
    planificateur.evaluer();
    expect(sim.delais()).toEqual([]);
    expect(planificateur.etat().planifie).toBe(false);
  });

  it('ne repousse pas une échéance déjà armée', () => {
    const { sim, planificateur } = scenario();
    planificateur.evaluer();
    planificateur.evaluer();
    planificateur.evaluer();
    expect(sim.delais()).toEqual([60_000]);
  });

  it('réinitialise le recul après un succès (échéance ramenée à 60 s)', () => {
    const { sim, planificateur } = scenario();
    planificateur.evaluer();
    sim.declencher();
    planificateur.evaluer();
    sim.declencher();
    planificateur.evaluer();
    expect(sim.delais()).toEqual([240_000]);
    planificateur.signalerSucces();
    expect(sim.delais()).toEqual([60_000]);
    expect(planificateur.etat().niveau).toBe(0);
  });

  it('réinitialise le recul quand plus rien n’est en échec', () => {
    const { etat, sim, planificateur } = scenario();
    planificateur.evaluer();
    sim.declencher();
    expect(planificateur.etat().niveau).toBe(1);
    etat.echecs = false;
    planificateur.evaluer();
    expect(planificateur.etat()).toEqual({ planifie: false, niveau: 0, delai: null });
    etat.echecs = true;
    planificateur.evaluer();
    expect(sim.delais()).toEqual([60_000]);
  });

  it('arreter annule la minuterie', () => {
    const { sim, planificateur } = scenario();
    planificateur.evaluer();
    planificateur.arreter();
    expect(sim.delais()).toEqual([]);
  });

  it('utilise setTimeout par défaut', () => {
    vi.useFakeTimers();
    try {
      const declencher = vi.fn();
      const p = creerPlanificateurReprise({
        declencher,
        estEnLigne: () => true,
        aDesEchecsTransitoires: () => true,
      });
      p.evaluer();
      vi.advanceTimersByTime(59_999);
      expect(declencher).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(declencher).toHaveBeenCalledTimes(1);
      p.evaluer();
      p.arreter();
      vi.advanceTimersByTime(10 * 60_000);
      expect(declencher).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
