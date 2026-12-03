import { describe, expect, it } from 'vitest';

import { compterSuperadminsActifs, filtrerComptes, restrictionsCompte } from './comptes';

const comptes = [
  { id: 'a', prenom: 'Émilie', nom: 'Côté', courriel: 'e@exemple.org', role: 'superadmin', actif: true },
  { id: 'b', prenom: 'Bruno', nom: 'Gagnon', courriel: 'b@exemple.org', role: 'admin', actif: false },
  { id: 'c', prenom: 'Chloé', nom: 'Roy', courriel: 'c@exemple.org', role: 'intervenant', actif: true },
  { id: 'd', prenom: 'Denis', nom: 'Morin', courriel: 'd@exemple.org', role: 'superadmin', actif: false },
] as const;

describe('filtrerComptes', () => {
  it('filtre par rôle, état et recherche insensible aux accents', () => {
    expect(filtrerComptes(comptes, { role: 'tous', etat: 'tous', recherche: '' }).map((u) => u.id)).toEqual([
      'b',
      'c',
      'd',
      'a',
    ]);
    expect(
      filtrerComptes(comptes, { role: 'superadmin', etat: 'actifs', recherche: '' }).map((u) => u.id),
    ).toEqual(['a']);
    expect(
      filtrerComptes(comptes, { role: 'tous', etat: 'inactifs', recherche: '' }).map((u) => u.id),
    ).toEqual(['b', 'd']);
    expect(
      filtrerComptes(comptes, { role: 'tous', etat: 'tous', recherche: 'emilie cote' }).map((u) => u.id),
    ).toEqual(['a']);
    expect(
      filtrerComptes(comptes, { role: 'tous', etat: 'tous', recherche: 'c@exemple' }).map((u) => u.id),
    ).toEqual(['c']);
  });

  it('compte les super administrateurs actifs', () => {
    expect(compterSuperadminsActifs(comptes)).toBe(1);
  });
});

describe('restrictionsCompte', () => {
  it('interdit de modifier son propre rôle ou de se désactiver', () => {
    const r = restrictionsCompte('c', comptes[2], 1);
    expect(r.roleModifiable).toBe(false);
    expect(r.desactivable).toBe(false);
    expect(r.raison).toMatch(/propre/);
  });

  it('protège le dernier super administrateur actif', () => {
    const r = restrictionsCompte('x', comptes[0], 1);
    expect(r).toMatchObject({ roleModifiable: false, desactivable: false });
    expect(r.raison).toMatch(/dernier super administrateur/);
    expect(restrictionsCompte('x', comptes[0], 2)).toMatchObject({
      roleModifiable: true,
      desactivable: true,
    });
  });

  it('un super administrateur inactif peut changer de rôle même s’il en reste un seul actif', () => {
    expect(restrictionsCompte('x', comptes[3], 1).roleModifiable).toBe(true);
  });

  it('un compte bénéficiaire ne change jamais de rôle mais peut être désactivé', () => {
    const r = restrictionsCompte('x', { id: 'z', role: 'beneficiaire', actif: true }, 1);
    expect(r).toMatchObject({ roleModifiable: false, desactivable: true, rolesProposes: [] });
  });
});
