import { CAPACITES, peut, type Acteur } from '@diane/shared';
import { describe, expect, it } from 'vitest';

import {
  changementMotDePasseSchema,
  GROUPES_CAPACITES,
  LIBELLES_CAPACITE,
  libellesPoles,
  niveauxPermissions,
  resumeCapacites,
} from './logique';

describe('permissions en langage clair', () => {
  it('chaque capacité (hors portail) figure dans un groupe', () => {
    const groupees = GROUPES_CAPACITES.flatMap((g) => g.capacites);
    for (const c of CAPACITES) {
      if (c === 'portail.acces') continue;
      expect(groupees).toContain(c);
      expect(LIBELLES_CAPACITE[c].length).toBeGreaterThan(0);
    }
  });

  it('bénévole : uniquement ses tâches', () => {
    const b: Acteur = { uid: 'b', role: 'benevole', actif: true };
    const r = resumeCapacites((c) => peut(b, c));
    expect(r.map((g) => g.titre)).toEqual(['Organisation']);
    expect(r[0]?.accordees).toContain(LIBELLES_CAPACITE['tache.lire']);
  });

  it('superadmin : tous les groupes', () => {
    const s: Acteur = { uid: 's', role: 'superadmin', actif: true };
    expect(resumeCapacites((c) => peut(s, c))).toHaveLength(GROUPES_CAPACITES.length);
  });

  it('niveaux d’un administrateur et pôles en clair', () => {
    const a: Acteur = {
      uid: 'a',
      role: 'admin',
      actif: true,
      permissions: {
        dossiers: 1,
        notes: 0,
        plans: 1,
        assignations: 1,
        statistiques: 1,
        basculePortail: false,
      },
      poles: ['logement'],
    };
    const n = niveauxPermissions(a);
    expect(n).toHaveLength(6);
    expect(n.find((x) => x.domaine.startsWith('Statistiques'))?.niveau).toBe(
      'Tableaux de bord de son périmètre (pôles)',
    );
    expect(n.at(-1)?.niveau).toBe('Non autorisé');
    expect(libellesPoles(a)).toEqual(['Logement et itinérance']);
    expect(niveauxPermissions({ uid: 'i', role: 'intervenant', actif: true })).toEqual([]);
  });
});

describe('politique de mot de passe', () => {
  const valider = (nouveau: string, confirmation = nouveau, actuel = 'AncienMotDePasse1') =>
    changementMotDePasseSchema.safeParse({ actuel, nouveau, confirmation });

  it('accepte un mot de passe conforme', () => {
    expect(valider('Ceci1EstSolide').success).toBe(true);
    expect(valider('ÉtéCanadien2026').success).toBe(true);
  });
  it('exige 12 caractères, majuscule, minuscule et chiffre', () => {
    expect(valider('Court1a').success).toBe(false);
    expect(valider('toutenminuscule1').success).toBe(false);
    expect(valider('TOUTENMAJUSCULE1').success).toBe(false);
    expect(valider('SansAucunChiffre').success).toBe(false);
  });
  it('exige une confirmation identique et un mot de passe différent de l’actuel', () => {
    const r = valider('Ceci1EstSolide', 'Ceci1EstSolidE');
    expect(r.success).toBe(false);
    expect(r.error?.issues.some((i) => i.path[0] === 'confirmation')).toBe(true);
    expect(valider('AncienMotDePasse1').success).toBe(false);
  });
});
