import type { StatutEtape, StatutObjectif, TypeResponsableEtape } from '@diane/shared';
import { describe, expect, it } from 'vitest';

import { echeanceDepassee, resumerPlan } from './plan';

const objectif = (id: string, ordre: number, statut: StatutObjectif = 'actif') => ({
  id,
  titre: id,
  statut,
  ordre,
});
const etape = (
  id: string,
  objectifId: string,
  ordre: number,
  statut: StatutEtape = 'en_cours',
  responsableType: TypeResponsableEtape = 'intervenant',
  echeance?: string,
) => ({ id, objectifId, titre: id, statut, responsableType, ordre, ...(echeance ? { echeance } : {}) });

describe('résumé du plan partagé', () => {
  const objectifs = [
    objectif('o2', 2),
    objectif('o1', 1),
    objectif('fini', 3, 'atteint'),
    objectif('arrete', 4, 'abandonne'),
  ];
  const etapes = [
    etape('e1', 'o1', 1, 'atteint'),
    etape('e2', 'o1', 2, 'en_cours', 'beneficiaire', '2026-12-20'),
    etape('e3', 'o1', 3, 'a_planifier', 'beneficiaire', '2026-12-10'),
    etape('e4', 'o2', 1, 'en_cours', 'partenaire', '2026-12-05'),
    etape('e5', 'o2', 2, 'a_planifier', 'beneficiaire'),
    etape('e6', 'arrete', 1, 'en_cours', 'beneficiaire', '2026-12-01'),
    etape('e7', 'inconnu', 1, 'en_cours', 'intervenant'),
  ];
  const r = resumerPlan(objectifs, etapes);

  it('ordonne les objectifs et calcule l’avancement', () => {
    expect(r.enCours.map((o) => o.objectif.id)).toEqual(['o1', 'o2']);
    expect(r.enCours[0]).toMatchObject({ faites: 1, total: 3, pourcentage: 33 });
    expect(r.atteints.map((o) => o.objectif.id)).toEqual(['fini']);
    expect(r.atteints[0]?.pourcentage).toBe(100);
  });

  it('écarte les objectifs abandonnés et isole les étapes orphelines', () => {
    expect([...r.enCours, ...r.atteints].map((o) => o.objectif.id)).not.toContain('arrete');
    expect(r.autresEtapes.map((e) => e.id)).toEqual(['e7']);
  });

  it('met en avant ce que la personne doit faire, par échéance', () => {
    expect(r.aFaire.map((e) => e.id)).toEqual(['e3', 'e2', 'e5']);
    expect(r.prochainesEcheances.map((e) => e.id)).toEqual(['e4', 'e3', 'e2']);
  });

  it('gère un plan vide', () => {
    const vide = resumerPlan([], []);
    expect(vide.enCours).toEqual([]);
    expect(vide.aFaire).toEqual([]);
  });
});

describe('échéances', () => {
  it('repère une date dépassée', () => {
    expect(echeanceDepassee('2026-12-01', '2026-12-03')).toBe(true);
    expect(echeanceDepassee('2026-12-03', '2026-12-03')).toBe(false);
    expect(echeanceDepassee(undefined, '2026-12-03')).toBe(false);
  });
});
