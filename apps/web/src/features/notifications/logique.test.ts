import { describe, expect, it } from 'vitest';

import {
  enPaquets,
  estLienInterne,
  filtrerNotifications,
  libelleEmetteur,
  trierNotifications,
} from './logique';

describe('estLienInterne', () => {
  it('accepte les chemins internes', () => {
    expect(estLienInterne('/')).toBe(true);
    expect(estLienInterne('/dossiers/fiche/?id=abc&onglet=rendez-vous')).toBe(true);
  });

  it('refuse les liens externes ou dangereux', () => {
    expect(estLienInterne('//exemple.org')).toBe(false);
    expect(estLienInterne('https://exemple.org')).toBe(false);
    expect(estLienInterne('javascript:alert(1)')).toBe(false);
    expect(estLienInterne('/\\exemple.org')).toBe(false);
    expect(estLienInterne('/a\nb')).toBe(false);
    expect(estLienInterne('')).toBe(false);
    expect(estLienInterne(undefined)).toBe(false);
    expect(estLienInterne(`/${'a'.repeat(600)}`)).toBe(false);
    expect(estLienInterne('/a b')).toBe(false);
    expect(estLienInterne('/a\u0085b')).toBe(false);
    expect(estLienInterne('/a b')).toBe(false);
  });
});

describe('libelleEmetteur', () => {
  const nomDe = (uid: string) => (uid === 'm1' ? 'Léa Roy' : null);
  it('distingue système, soi, membre connu et compte hors équipe', () => {
    expect(libelleEmetteur(undefined, 'moi', nomDe)).toBe('Système (Diane)');
    expect(libelleEmetteur('moi', 'moi', nomDe)).toBe('Vous');
    expect(libelleEmetteur('m1', 'moi', nomDe)).toBe('Léa Roy');
    expect(libelleEmetteur('x', 'moi', nomDe)).toBe('Compte hors équipe');
    expect(libelleEmetteur('x', 'moi', nomDe, 'message')).toBe('Personne accompagnée (portail)');
    expect(libelleEmetteur('m1', 'moi', nomDe, 'message')).toBe('Léa Roy');
  });
});

const h = (s: number) => ({ seconds: s, nanoseconds: 0 });

describe('tri et filtres', () => {
  const liste = [
    { id: 'a', lu: true, creeLe: h(300), type: 'message' as const },
    { id: 'b', lu: false, creeLe: h(100), type: 'rdv_manque' as const },
    { id: 'c', lu: false, creeLe: h(200), type: 'message' as const },
    { id: 'd', lu: true, creeLe: h(400), type: 'tache' as const },
  ];

  it('non lues d’abord, puis les plus récentes', () => {
    expect(trierNotifications(liste).map((n) => n.id)).toEqual(['c', 'b', 'd', 'a']);
  });

  it('filtre par type et par lecture', () => {
    expect(filtrerNotifications(liste, { type: 'message', lecture: 'toutes' }).map((n) => n.id)).toEqual([
      'a',
      'c',
    ]);
    expect(filtrerNotifications(liste, { type: 'tous', lecture: 'non_lues' }).map((n) => n.id)).toEqual([
      'b',
      'c',
    ]);
  });

  it('découpe en paquets', () => {
    expect(enPaquets([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(enPaquets([], 2)).toEqual([]);
  });
});
