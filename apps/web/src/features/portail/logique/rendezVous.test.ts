import type { CategorieCreneau, Horodatage, StatutRendezVous } from '@diane/shared';
import { describe, expect, it } from 'vitest';

import {
  annulationPossible,
  decrireLieu,
  libelleStatutRendezVous,
  prochainRendezVous,
  regrouperCreneauxParJour,
  separerRendezVous,
} from './rendezVous';

const h = (d: Date): Horodatage => ({ seconds: Math.floor(d.getTime() / 1000), nanoseconds: 0 });
const MAINTENANT = new Date(2026, 11, 3, 9, 0).getTime();

function creneau(id: string, debut: Date, categorie: CategorieCreneau = 'accueil') {
  return { id, debut: h(debut), fin: h(new Date(debut.getTime() + 45 * 60_000)), categorie };
}

function rdv(id: string, debut: Date, statut: StatutRendezVous = 'planifie') {
  return { id, debut: h(debut), fin: h(new Date(debut.getTime() + 3_600_000)), statut };
}

describe('créneaux libres', () => {
  it('regroupe par jour, trie, et écarte les créneaux trop proches', () => {
    const jours = regrouperCreneauxParJour(
      [
        creneau('c3', new Date(2026, 11, 4, 14, 0)),
        creneau('c1', new Date(2026, 11, 3, 10, 0)), // dans 1 h : trop proche
        creneau('c2', new Date(2026, 11, 3, 15, 0)),
        creneau('c4', new Date(2026, 11, 4, 9, 30)),
      ],
      { maintenant: MAINTENANT },
    );
    expect(jours.map((j) => j.jour)).toEqual(['2026-12-03', '2026-12-04']);
    expect(jours[0]?.creneaux.map((c) => c.id)).toEqual(['c2']);
    expect(jours[1]?.creneaux.map((c) => c.id)).toEqual(['c4', 'c3']);
  });

  it('filtre par catégorie', () => {
    const jours = regrouperCreneauxParJour(
      [
        creneau('a', new Date(2026, 11, 5, 10, 0), 'accueil'),
        creneau('s', new Date(2026, 11, 5, 11, 0), 'suivi'),
      ],
      { maintenant: MAINTENANT, categories: ['suivi'] },
    );
    expect(jours.flatMap((j) => j.creneaux.map((c) => c.id))).toEqual(['s']);
  });

  it('renvoie une liste vide sans créneau', () => {
    expect(regrouperCreneauxParJour([], { maintenant: MAINTENANT })).toEqual([]);
  });
});

describe('rendez-vous de la personne', () => {
  const liste = [
    rdv('passe', new Date(2026, 10, 20, 10, 0), 'realise'),
    rdv('loin', new Date(2026, 11, 20, 10, 0)),
    rdv('proche', new Date(2026, 11, 5, 10, 0), 'confirme'),
    rdv('annule', new Date(2026, 11, 6, 10, 0), 'annule'),
    rdv('en-cours', new Date(2026, 11, 3, 8, 30)),
  ];

  it('sépare à venir et passés', () => {
    const { aVenir, passes } = separerRendezVous(liste, MAINTENANT);
    expect(aVenir.map((r) => r.id)).toEqual(['en-cours', 'proche', 'loin']);
    expect(passes.map((r) => r.id)).toEqual(['annule', 'passe']);
    expect(prochainRendezVous(liste, MAINTENANT)?.id).toBe('en-cours');
  });

  it('n’autorise l’annulation en ligne qu’à plus de 24 h', () => {
    expect(annulationPossible(rdv('x', new Date(2026, 11, 4, 8, 0)), MAINTENANT)).toBe(false);
    expect(annulationPossible(rdv('x', new Date(2026, 11, 4, 10, 0)), MAINTENANT)).toBe(true);
    expect(annulationPossible(rdv('x', new Date(2026, 11, 10, 10, 0), 'annule'), MAINTENANT)).toBe(false);
  });

  it('donne des libellés simples', () => {
    expect(libelleStatutRendezVous(rdv('x', new Date(2026, 11, 10, 10, 0)), MAINTENANT)).toBe('Prévu');
    expect(libelleStatutRendezVous(rdv('x', new Date(2026, 10, 10, 10, 0)), MAINTENANT)).toBe('Passé');
    expect(libelleStatutRendezVous(rdv('x', new Date(2026, 10, 10, 10, 0), 'manque'), MAINTENANT)).toBe(
      'Manqué',
    );
  });

  it('décrit le lieu', () => {
    expect(decrireLieu(undefined)).toBe('Lieu à confirmer');
    expect(decrireLieu({ type: 'salle', salleNom: 'Salle 2' })).toBe('Dans nos locaux — Salle 2');
    expect(decrireLieu({ type: 'telephone' })).toBe('Par téléphone');
    expect(decrireLieu({ type: 'exterieur', adresse: '10 rue Principale', details: 'Porte B' })).toBe(
      'À l’extérieur · 10 rue Principale · Porte B',
    );
  });
});
