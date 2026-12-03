import { PERMISSIONS_AUCUNES, PERMISSIONS_MAXIMALES, type Permissions } from '@diane/shared';
import { describe, expect, it } from 'vitest';

import {
  apercuDroits,
  differencesMatrice,
  enumerer,
  fixerNiveau,
  libelleNiveau,
  normaliserPoles,
  ouvreNotesConfidentielles,
  permissionsDepuis,
  permissionsDuPreset,
  presetCorrespondant,
  validerMatrice,
  type SectionApercu,
} from './permissions';

const textes = (sections: SectionApercu[]) => sections.flatMap((s) => s.elements.map((e) => e.texte));
const accordes = (sections: SectionApercu[]) =>
  sections.flatMap((s) => s.elements.filter((e) => e.accorde).map((e) => e.texte));
const sensibles = (sections: SectionApercu[]) =>
  sections.flatMap((s) => s.elements.filter((e) => e.sensible).map((e) => e.texte));

describe('niveaux et préréglages', () => {
  it('borne les niveaux au contrat', () => {
    const p = { ...PERMISSIONS_AUCUNES };
    expect(fixerNiveau(p, 'dossiers', 9).dossiers).toBe(2);
    expect(fixerNiveau(p, 'notes', -4).notes).toBe(0);
    expect(fixerNiveau(p, 'statistiques', 2.7).statistiques).toBe(2);
    expect(fixerNiveau(p, 'plans', Number.NaN).plans).toBe(0);
  });

  it('reconnaît les préréglages du cahier des charges', () => {
    expect(presetCorrespondant(permissionsDuPreset('coordination'))).toBe('coordination');
    expect(presetCorrespondant(permissionsDuPreset('logistique_pole'))).toBe('logistique_pole');
    expect(permissionsDuPreset('coordination')).toEqual({
      dossiers: 2,
      notes: 2,
      plans: 2,
      assignations: 2,
      statistiques: 3,
      basculePortail: false,
    });
    expect(presetCorrespondant({ ...permissionsDuPreset('coordination'), basculePortail: true })).toBeNull();
  });

  it('lit un document invalide comme « aucune permission »', () => {
    expect(permissionsDepuis({ dossiers: 7 })).toEqual(PERMISSIONS_AUCUNES);
    expect(permissionsDepuis(undefined)).toEqual(PERMISSIONS_AUCUNES);
    expect(permissionsDepuis(PERMISSIONS_MAXIMALES)).toEqual(PERMISSIONS_MAXIMALES);
  });

  it('donne le libellé complet des niveaux', () => {
    expect(libelleNiveau('notes', 3)).toBe('Accès complet, y compris les notes confidentielles');
    expect(ouvreNotesConfidentielles({ ...PERMISSIONS_AUCUNES, notes: 3 })).toBe(true);
    expect(ouvreNotesConfidentielles({ ...PERMISSIONS_AUCUNES, notes: 2 })).toBe(false);
  });

  it('normalise les pôles', () => {
    expect(normaliserPoles(['psychosocial', 'social', 'social', 'inconnu'])).toEqual([
      'social',
      'psychosocial',
    ]);
    expect(enumerer(['a', 'b', 'c'])).toBe('a, b et c');
    expect(enumerer(['a'])).toBe('a');
  });
});

describe('validerMatrice', () => {
  it('refuse une matrice hors contrat', () => {
    const v = validerMatrice({ ...PERMISSIONS_AUCUNES, notes: 4 }, []);
    expect(v.valide).toBe(false);
    expect(validerMatrice(PERMISSIONS_AUCUNES, ['lune']).valide).toBe(false);
  });

  it('accepte les préréglages et signale les incohérences', () => {
    expect(validerMatrice(permissionsDuPreset('coordination'), [])).toEqual({
      valide: true,
      erreurs: [],
      avertissements: [],
    });
    const logistiqueSansPole = validerMatrice(permissionsDuPreset('logistique_pole'), []);
    expect(logistiqueSansPole.valide).toBe(true);
    expect(logistiqueSansPole.avertissements).toHaveLength(2);
    expect(
      validerMatrice(permissionsDuPreset('logistique_pole'), ['aide_materielle']).avertissements,
    ).toEqual([]);
    const bilans = validerMatrice({ ...PERMISSIONS_AUCUNES, dossiers: 1, plans: 3 }, []);
    expect(bilans.avertissements.join(' ')).toMatch(/bilans/);
    const sansDossier = validerMatrice({ ...PERMISSIONS_AUCUNES, notes: 2 }, []);
    expect(sansDossier.avertissements.join(' ')).toMatch(/Sans accès aux dossiers/);
  });
});

describe('apercuDroits (calculé avec peut())', () => {
  it('profil « Logistique / pôle » : aucune note, pas de pièces sensibles, missions de son pôle', () => {
    const s = apercuDroits(permissionsDuPreset('logistique_pole'), ['aide_materielle']);
    const t = textes(s);
    expect(t).toContain('Ne voit aucune note d’intervention.');
    expect(t).toContain('Ne voit pas les évaluations psychosociales, l’historique ni les pièces sensibles.');
    expect(accordes(s).join(' ')).toMatch(
      /Peut assigner des missions aux bénévoles .* de son pôle \(Aide alimentaire et financière\)/,
    );
    expect(accordes(s).join(' ')).toMatch(/indicateurs de son pôle/);
    expect(t).toContain('Consulte les plans d’accompagnement, sans les modifier.');
    expect(sensibles(s)).toEqual([]);
  });

  it('profil « Coordination » : dossier complet, notes d’équipe, confidentielles seulement via le cercle', () => {
    const s = apercuDroits(permissionsDuPreset('coordination'), []);
    const a = accordes(s);
    expect(a).toContain(
      'Accède au dossier complet : évaluations psychosociales, historique et pièces sensibles.',
    );
    expect(a).toContain('Lit et rédige des notes d’intervention d’équipe.');
    expect(textes(s)).toContain(
      'Ne voit une note confidentielle que si son auteur·e l’inclut dans le cercle de confidentialité.',
    );
    expect(a.join(' ')).toMatch(/exports complets/);
    expect(a.join(' ')).toMatch(/Attribue les dossiers/);
  });

  it('signale le niveau 3 des notes comme sensible', () => {
    const p: Permissions = { ...permissionsDuPreset('coordination'), notes: 3 };
    expect(sensibles(apercuDroits(p, [])).join(' ')).toMatch(/notes psychosociales confidentielles/);
  });

  it('aucune permission : rien n’est accordé, sauf la consultation de l’agenda', () => {
    const s = apercuDroits({ ...PERMISSIONS_AUCUNES }, []);
    expect(accordes(s)).toEqual(['Consulte l’agenda, sans planifier de rendez-vous.']);
    expect(textes(s)).toContain('N’a accès à aucun dossier (ni fiche, ni pièce, ni évaluation).');
  });

  it('assignations ponctuelles sans pôle : aucune tâche possible', () => {
    const s = apercuDroits({ ...PERMISSIONS_AUCUNES, assignations: 1 }, []);
    expect(textes(s)).toContain('N’a aucun pôle : ne peut assigner aucune tâche.');
  });

  it('jamais d’accès à l’administration système', () => {
    const s = apercuDroits({ ...PERMISSIONS_MAXIMALES }, ['social']);
    const admin = s.find((x) => x.titre === 'Administration');
    expect(admin?.elements.at(-1)?.accorde).toBe(false);
    expect(accordes(s).join(' ')).toMatch(/modules du portail/);
  });
});

describe('differencesMatrice', () => {
  it('décrit chaque changement', () => {
    const avant = { permissions: permissionsDuPreset('logistique_pole'), poles: [] };
    const apres = {
      permissions: { ...permissionsDuPreset('logistique_pole'), notes: 3 as const, basculePortail: true },
      poles: ['logement' as const],
    };
    const d = differencesMatrice(avant, apres);
    expect(d).toHaveLength(3);
    expect(d[0]).toMatch(/Masqué \(aucun accès\) → Accès complet/);
    expect(d[2]).toBe('Pôles : Logement et itinérance');
    expect(differencesMatrice(avant, avant)).toEqual([]);
  });
});
