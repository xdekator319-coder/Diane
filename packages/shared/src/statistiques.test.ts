import { describe, expect, it } from 'vitest';

import { calculerStatistiques, ID_STATISTIQUES, instantEnMs, masquerPetitsEffectifs } from './statistiques';

const maintenant = new Date(2026, 5, 15, 12); // 15 juin 2026, heure locale
const jour = (a: number, m: number, j: number) => new Date(a, m - 1, j, 10);

const stats = calculerStatistiques({
  maintenant,
  dossiers: [
    {
      id: 'd1',
      statut: 'actif',
      domaines: ['logement', 'social'],
      urgenceGlobale: 'critique',
      referentId: 'i1',
      creeLe: jour(2026, 6, 1),
      ouvertLe: jour(2026, 6, 3),
    },
    {
      id: 'd2',
      statut: 'actif',
      domaines: ['logement'],
      urgenceGlobale: 'faible',
      referentId: 'i1',
      creeLe: jour(2026, 5, 1),
      ouvertLe: jour(2026, 5, 2),
    },
    {
      id: 'd3',
      statut: 'en_attente',
      domaines: ['insertion'],
      urgenceGlobale: null,
      referentId: 'i2',
      creeLe: jour(2026, 4, 10),
    },
    {
      id: 'd4',
      statut: 'clos',
      domaines: ['psychosocial'],
      urgenceGlobale: 'modere',
      referentId: 'i2',
      creeLe: jour(2025, 1, 5),
      ouvertLe: jour(2025, 1, 10),
      cloture: { date: jour(2026, 3, 20), motif: 'objectifs_atteints' },
    },
    {
      id: 'd5',
      statut: 'pre_dossier',
      domaines: ['aide_materielle'],
      urgenceGlobale: null,
      referentId: null,
      creeLe: { seconds: Math.floor(jour(2026, 6, 14).getTime() / 1000), nanoseconds: 0 },
    },
    {
      id: 'd6',
      statut: 'actif',
      domaines: ['social'],
      urgenceGlobale: 'eleve',
      referentId: 'inconnu',
      creeLe: jour(2026, 6, 10),
      ouvertLe: jour(2026, 6, 10),
    },
  ],
  orientations: [
    { statut: 'acceptee' },
    { statut: 'acceptee' },
    { statut: 'refusee' },
    { statut: 'envoyee' },
    { statut: 'liste_attente' },
  ],
  rendezVous: [
    { statut: 'realise' },
    { statut: 'realise' },
    { statut: 'realise' },
    { statut: 'manque' },
    { statut: 'annule' },
  ],
  evaluations: [
    {
      dossierId: 'd1',
      date: jour(2026, 6, 3),
      indicateurs: { stabiliteResidentielle: 1, autonomieFinanciere: 2, insertion: 2, bienEtre: 2 },
    },
    {
      dossierId: 'd1',
      date: jour(2026, 6, 14),
      indicateurs: { stabiliteResidentielle: 3, autonomieFinanciere: 2, insertion: 3, bienEtre: 4 },
    },
    {
      dossierId: 'd4',
      date: jour(2025, 1, 10),
      indicateurs: { stabiliteResidentielle: 2, autonomieFinanciere: 1, insertion: 1, bienEtre: 3 },
    },
    {
      dossierId: 'd4',
      date: jour(2026, 3, 15),
      indicateurs: { stabiliteResidentielle: 4, autonomieFinanciere: 3, insertion: 4, bienEtre: 3 },
    },
    { dossierId: 'd2', date: jour(2026, 5, 2), indicateurs: { stabiliteResidentielle: 2 } }, // une seule mesure : ignorée
  ],
  equipe: [
    { uid: 'i1', nom: 'Alex Martin', role: 'intervenant' },
    { uid: 'i2', nom: 'Camille Roy', role: 'intervenant' },
    { uid: 'i3', nom: 'Sam Lee', role: 'intervenant' },
    { uid: 'a1', nom: 'Coordination', role: 'admin' },
  ],
});

describe('calculerStatistiques', () => {
  it('dossiers par statut, domaine (file active) et urgence', () => {
    expect(stats.dossiers.total).toBe(6);
    expect(stats.dossiers.parStatut).toMatchObject({
      actif: 3,
      en_attente: 1,
      clos: 1,
      pre_dossier: 1,
      archive: 0,
    });
    expect(stats.dossiers.parDomaine).toEqual({
      social: 2,
      logement: 2,
      insertion: 1,
      aide_materielle: 0,
      psychosocial: 0,
    });
    expect(stats.dossiers.parUrgence).toEqual({
      faible: 1,
      modere: 0,
      eleve: 1,
      critique: 1,
      non_evaluee: 1,
    });
  });

  it('file active par intervenant (avec les intervenants sans dossier, sans les admins)', () => {
    expect(stats.fileActive).toEqual([
      { uid: 'i1', nom: 'Alex Martin', dossiers: 2 },
      { uid: 'i2', nom: 'Camille Roy', dossiers: 1 },
      { uid: 'inconnu', nom: 'Intervenant·e inconnu·e', dossiers: 1 },
      { uid: 'i3', nom: 'Sam Lee', dossiers: 0 },
    ]);
  });

  it('délais moyens de prise en charge (Q-17 : délais nuls exclus ; Q-18 : petits effectifs non stockés)', () => {
    // d1 : 2 j, d2 : 1 j, d4 : 5 j ; d6 (0 j, ouvert dès sa création) exclu → 8/3 j
    expect(stats.delais.echantillon).toBe(3);
    expect(stats.delais.priseEnChargeMoyenJours).toBe(2.7);
    // Moins de 5 dossiers par niveau d'urgence : la moyenne n'est pas publiée, l'effectif l'est.
    expect(stats.delais.priseEnChargeParUrgenceJours.critique).toBeNull();
    expect(stats.delais.echantillonParUrgence?.critique).toBeGreaterThan(0);
    expect(stats.delais.priseEnChargeParUrgenceJours.non_evaluee).toBeNull();
  });

  it('Q-01 : les compteurs agrégés côté serveur priment et `partiel` est reporté', () => {
    const s = calculerStatistiques({
      dossiers: [],
      comptes: {
        dossiersParStatut: { actif: 12, clos: 3 },
        rendezVousParStatut: { realise: 9, manque: 1 },
        orientationsParStatut: { acceptee: 1, refusee: 1 },
        motifsCloture: { objectifs_atteints: 3 },
      },
      partiel: true,
    });
    expect(s.dossiers.total).toBe(15);
    expect(s.rendezVous.total).toBe(10);
    expect(s.rendezVous.tauxAbsence).toBe(10);
    expect(s.orientations.tauxReussite).toBe(50);
    expect(s.motifsCloture.objectifs_atteints).toBe(3);
    expect(s.partiel).toBe(true);
    expect(calculerStatistiques({ dossiers: [] }).partiel).toBeUndefined();
  });

  it('Q-19 : le découpage mensuel suit le fuseau de l’organisme', () => {
    const s = calculerStatistiques({
      maintenant: new Date('2026-03-15T12:00:00Z'),
      fuseau: 'America/Toronto',
      dossiers: [
        {
          id: 'x',
          statut: 'actif',
          domaines: [],
          urgenceGlobale: null,
          referentId: null,
          creeLe: '2026-01-01T00:00:00Z',
          // 31 janvier 22 h à Toronto = 1er février 03 h UTC : compté en janvier.
          ouvertLe: '2026-02-01T03:00:00Z',
        },
      ],
    });
    expect(s.mensuel.at(-1)?.mois).toBe('2026-03');
    expect(s.mensuel.find((m) => m.mois === '2026-01')?.ouvertures).toBe(1);
    expect(s.mensuel.find((m) => m.mois === '2026-02')?.ouvertures).toBe(0);
  });

  it('orientations et taux de réussite', () => {
    expect(stats.orientations.total).toBe(5);
    expect(stats.orientations.parStatut.acceptee).toBe(2);
    expect(stats.orientations.tauxReussite).toBe(66.7);
  });

  it('rendez-vous par statut et taux d’absence', () => {
    expect(stats.rendezVous.parStatut).toMatchObject({ realise: 3, manque: 1, annule: 1 });
    expect(stats.rendezVous.tauxAbsence).toBe(25);
  });

  it('ouvertures et clôtures sur 12 mois glissants', () => {
    expect(stats.mensuel).toHaveLength(12);
    expect(stats.mensuel[0]!.mois).toBe('2025-07');
    expect(stats.mensuel[11]).toEqual({ mois: '2026-06', ouvertures: 2, clotures: 0 });
    expect(stats.mensuel.find((m) => m.mois === '2026-05')?.ouvertures).toBe(1);
    expect(stats.mensuel.find((m) => m.mois === '2026-03')?.clotures).toBe(1);
  });

  it('motifs de clôture', () => {
    expect(stats.motifsCloture.objectifs_atteints).toBe(1);
    expect(stats.motifsCloture.perte_contact).toBe(0);
  });

  it('évolution moyenne des 4 indicateurs (dossiers avec au moins deux mesures)', () => {
    expect(stats.indicateurs.stabiliteResidentielle).toEqual({
      initiale: 1.5,
      derniere: 3.5,
      evolution: 2,
      dossiers: 2,
    });
    expect(stats.indicateurs.autonomieFinanciere.evolution).toBe(1);
    expect(stats.indicateurs.bienEtre).toEqual({ initiale: 2.5, derniere: 3.5, evolution: 1, dossiers: 2 });
  });

  it('entrées vides', () => {
    const vide = calculerStatistiques({ dossiers: [], maintenant });
    expect(vide.dossiers.total).toBe(0);
    expect(vide.delais.priseEnChargeMoyenJours).toBeNull();
    expect(vide.orientations.tauxReussite).toBeNull();
    expect(vide.indicateurs.insertion).toEqual({
      initiale: null,
      derniere: null,
      evolution: null,
      dossiers: 0,
    });
    expect(vide.genereLe).toBe(maintenant.toISOString());
  });
});

describe('utilitaires', () => {
  it('masquerPetitsEffectifs', () => {
    expect(masquerPetitsEffectifs(0)).toBe(0);
    expect(masquerPetitsEffectifs(1)).toBe('< 5');
    expect(masquerPetitsEffectifs(4)).toBe('< 5');
    expect(masquerPetitsEffectifs(5)).toBe(5);
    expect(masquerPetitsEffectifs(2, 3)).toBe('< 3');
  });
  it('instantEnMs', () => {
    expect(instantEnMs({ seconds: 10, nanoseconds: 500_000_000 })).toBe(10_500);
    expect(instantEnMs('2026-01-01T00:00:00Z')).toBe(Date.UTC(2026, 0, 1));
    expect(instantEnMs('pas une date')).toBeNull();
    expect(instantEnMs(null)).toBeNull();
  });
  it('identifiants des documents', () => {
    expect(ID_STATISTIQUES.pole('logement')).toBe('pole_logement');
    expect(ID_STATISTIQUES.intervenant('abc')).toBe('intervenant_abc');
  });
});
