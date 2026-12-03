import { calculerStatistiques, type Acteur, type StatistiquesGlobales } from '@diane/shared';
import { describe, expect, it } from 'vitest';

import {
  celluleCsv,
  masquerSerie,
  MENTION_MASQUE_COMPLEMENTAIRE,
  construireFeuilles,
  construireTableaux,
  droitsStatistiques,
  estStatistiquesValides,
  genererCsv,
  indicateursCles,
  libelleMois,
  libellePeriode,
  libellePeriodeExport,
  MENTION_EFFECTIF_INSUFFISANT,
  neutraliserFormule,
  nomFeuille,
  nomFichierExport,
  perimetresDisponibles,
  preparerSeries,
  serieDelais,
  serieRepartition,
} from './logique';

const admin = (statistiques: 0 | 1 | 2 | 3, poles: Acteur['poles'] = []): Acteur => ({
  uid: 'a1',
  role: 'admin',
  actif: true,
  permissions: { dossiers: 1, notes: 0, plans: 0, assignations: 0, statistiques, basculePortail: false },
  poles,
});

function statsExemple(): StatistiquesGlobales {
  const maintenant = new Date(2026, 11, 3);
  const jour = (j: number) => new Date(2026, 11, 3 - j);
  return calculerStatistiques({
    maintenant,
    dossiers: [
      ...Array.from({ length: 7 }, (_, i) => ({
        id: `a${i}`,
        statut: 'actif' as const,
        domaines: ['logement' as const],
        urgenceGlobale: 'eleve' as const,
        referentId: 'i1',
        creeLe: jour(30),
        ouvertLe: jour(28),
      })),
      {
        id: 'c1',
        statut: 'clos',
        domaines: ['social'],
        urgenceGlobale: null,
        referentId: 'i2',
        creeLe: jour(100),
        ouvertLe: jour(90),
        cloture: { date: jour(5), motif: 'objectifs_atteints' },
      },
    ],
    orientations: [{ statut: 'acceptee' }, { statut: 'refusee' }],
    rendezVous: Array.from({ length: 6 }, (_, i) => ({
      statut: i < 5 ? ('realise' as const) : ('manque' as const),
    })),
    equipe: [
      { uid: 'i1', nom: 'Alex Martin', role: 'intervenant' },
      { uid: 'i2', nom: 'Sam Roy', role: 'intervenant' },
    ],
  });
}

describe('perimetresDisponibles', () => {
  it('niveau 1 : uniquement les pôles de l’administrateur', () => {
    const o = perimetresDisponibles(admin(1, ['logement', 'insertion']));
    expect(o.map((x) => x.id)).toEqual(['pole_logement', 'pole_insertion']);
  });
  it('niveau 1 sans pôle : aucun accès', () => {
    expect(perimetresDisponibles(admin(1, []))).toEqual([]);
  });
  it('niveau 2 : global d’abord, puis tous les pôles', () => {
    const o = perimetresDisponibles(admin(2));
    expect(o[0]?.id).toBe('global');
    expect(o).toHaveLength(6);
  });
  it('superadmin : global et pôles', () => {
    const o = perimetresDisponibles({ uid: 's', role: 'superadmin', actif: true });
    expect(o[0]?.id).toBe('global');
  });
  it('intervenant : ses propres indicateurs seulement', () => {
    expect(perimetresDisponibles({ uid: 'i1', role: 'intervenant', actif: true }).map((o) => o.id)).toEqual([
      'intervenant_i1',
    ]);
  });
  it('accueil, bénévole, admin niveau 0 : aucun', () => {
    expect(perimetresDisponibles({ uid: 'x', role: 'accueil', actif: true })).toEqual([]);
    expect(perimetresDisponibles({ uid: 'x', role: 'benevole', actif: true })).toEqual([]);
    expect(perimetresDisponibles(admin(0, ['logement']))).toEqual([]);
  });
});

describe('droitsStatistiques', () => {
  it('niveau 1 : ni file active, ni export, ni recalcul', () => {
    expect(droitsStatistiques(admin(1, ['social']))).toEqual({
      voirFileActive: false,
      exporter: false,
      recalculer: false,
    });
  });
  it('niveau 2 : file active et recalcul, pas d’export', () => {
    expect(droitsStatistiques(admin(2))).toEqual({ voirFileActive: true, exporter: false, recalculer: true });
  });
  it('niveau 3 : export', () => {
    expect(droitsStatistiques(admin(3)).exporter).toBe(true);
  });
  it('intervenant : aucun', () => {
    expect(droitsStatistiques({ uid: 'i', role: 'intervenant', actif: true })).toEqual({
      voirFileActive: false,
      exporter: false,
      recalculer: false,
    });
  });
});

describe('séries', () => {
  const stats = statsExemple();
  it('valide la forme du document', () => {
    expect(estStatistiquesValides(stats)).toBe(true);
    expect(estStatistiquesValides({ genereLe: 'x' })).toBe(false);
    expect(estStatistiquesValides(null)).toBe(false);
  });
  it('conserve l’ordre des catégories et remplace les valeurs absentes par 0', () => {
    const s = serieRepartition<'a' | 'b'>({ b: 3 }, ['a', 'b'], { a: 'A', b: 'B' });
    expect(s).toEqual([
      { cle: 'a', libelle: 'A', valeur: 0 },
      { cle: 'b', libelle: 'B', valeur: 3 },
    ]);
  });
  it('prépare les séries du tableau de bord', () => {
    const s = preparerSeries(stats);
    expect(s.domaines.find((p) => p.cle === 'logement')?.valeur).toBe(7);
    expect(s.urgences.at(-1)?.libelle).toBe('Non évaluée');
    expect(s.mensuel).toHaveLength(12);
    expect(s.mensuel.at(-1)?.libelle).toBe('déc. 2026');
    expect(s.fileActive[0]).toEqual({ cle: 'i1', libelle: 'Alex Martin', valeur: 7 });
  });
  it('libellés de mois et période', () => {
    expect(libelleMois('2026-08')).toBe('août 2026');
    expect(libelleMois('n/a')).toBe('n/a');
    expect(libellePeriode(stats)).toBe('janv. 2026 à déc. 2026');
  });
  it('indicateurs clés et délais', () => {
    const c = indicateursCles(stats);
    expect(c.dossiersActifs).toBe(7);
    expect(c.orientationsAbouties).toBe(2);
    expect(c.tauxAbsence).toBe(16.7);
    expect(serieDelais(stats).find((d) => d.cle === 'eleve')?.valeur).toBe(2);
    expect(serieDelais(stats).find((d) => d.cle === 'critique')?.valeur).toBeNull();
  });
});

describe('masquerSerie', () => {
  it('une seule cellule masquée : la plus petite autre cellule non nulle l’est aussi', () => {
    expect(masquerSerie([7, 2, 0, 12])).toEqual([MENTION_MASQUE_COMPLEMENTAIRE, '< 5', 0, 12]);
  });
  it('deux cellules masquées ou plus : rien de plus', () => {
    expect(masquerSerie([7, 2, 3, 12])).toEqual([7, '< 5', '< 5', 12]);
  });
  it('aucune cellule masquée : inchangé', () => {
    expect(masquerSerie([0, 5, 9])).toEqual([0, 5, 9]);
  });
});

describe('construireTableaux (masquage des petits effectifs)', () => {
  const stats = statsExemple();
  const masques = construireTableaux(stats, { masquer: true, inclureFileActive: false });
  const valeur = (id: string, libelle: string) =>
    masques.find((t) => t.id === id)?.lignes.find((l) => l[0] === libelle)?.[1];

  it('masque 1 à 4, conserve 0 et ≥ 5', () => {
    expect(valeur('statuts', 'Clos')).toBe('< 5');
    expect(valeur('statuts', 'Archivé')).toBe(0);
  });
  it('suppression complémentaire : le total ne permet pas de retrouver la cellule masquée (Q-18)', () => {
    // 7 actifs + 1 clos = 8 publiés : « Clos » masqué seul se déduirait par soustraction.
    expect(valeur('synthese', 'Dossiers (tous statuts)')).toBe(8);
    expect(valeur('statuts', 'Actif')).toBe(MENTION_MASQUE_COMPLEMENTAIRE);
    expect(valeur('synthese', 'Dossiers actifs')).toBe(MENTION_MASQUE_COMPLEMENTAIRE);
  });
  it('masque chaque délai par urgence selon son propre effectif (Q-18)', () => {
    const s2 = statsExemple();
    s2.delais.priseEnChargeParUrgenceJours.faible = 3;
    s2.delais.echantillonParUrgence = { faible: 1, modere: 0, eleve: 7, critique: 0, non_evaluee: 1 };
    const t = construireTableaux(s2, { masquer: true, inclureFileActive: false }).find(
      (x) => x.id === 'delais',
    );
    expect(t?.lignes.find((l) => l[0] === 'Faible')?.[1]).toBe(MENTION_EFFECTIF_INSUFFISANT);
  });
  it('ne publie pas un taux calculé sur moins de 5 cas', () => {
    expect(valeur('synthese', 'Taux d’orientations réussies (%)')).toBe(MENTION_EFFECTIF_INSUFFISANT);
    expect(valeur('synthese', 'Taux d’absence aux rendez-vous (%)')).toBe(16.7);
  });
  it('n’inclut la file active (noms) que sur demande', () => {
    expect(masques.some((t) => t.id === 'file_active')).toBe(false);
    const avec = construireTableaux(stats, { masquer: true, inclureFileActive: true });
    const file = avec.find((t) => t.id === 'file_active');
    expect(file?.lignes).toEqual([
      ['Alex Martin', 7],
      ['Sam Roy', 0],
    ]);
  });
  it('sans masquage (affichage), les valeurs brutes sont conservées', () => {
    const bruts = construireTableaux(stats, { masquer: false, inclureFileActive: false });
    expect(bruts.find((t) => t.id === 'statuts')?.lignes.find((l) => l[0] === 'Clos')?.[1]).toBe(1);
  });
  it('aucun effectif de 1 à 4 ne subsiste dans un export', () => {
    for (const t of construireTableaux(stats, { masquer: true, inclureFileActive: true })) {
      if (t.id === 'synthese' || t.id === 'delais' || t.id === 'indicateurs') continue;
      for (const l of t.lignes) {
        const libelle = String(l[0]);
        if (libelle.includes('(%)')) continue;
        for (const v of l.slice(1)) {
          if (typeof v === 'number') expect(v === 0 || v >= 5).toBe(true);
        }
      }
    }
  });
});

describe('CSV', () => {
  it('neutralise les formules de tableur', () => {
    expect(neutraliserFormule('=1+1')).toBe("'=1+1");
    expect(neutraliserFormule('+33')).toBe("'+33");
    expect(neutraliserFormule('-2')).toBe("'-2");
    expect(neutraliserFormule('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(neutraliserFormule('\tx')).toBe("'\tx");
    expect(neutraliserFormule('Logement')).toBe('Logement');
    expect(neutraliserFormule('< 5')).toBe('< 5');
  });
  it('formate les cellules (virgule décimale, guillemets, nombres négatifs non altérés)', () => {
    expect(celluleCsv(12.5)).toBe('12,5');
    expect(celluleCsv(-0.5)).toBe('-0,5');
    expect(celluleCsv(null)).toBe('');
    expect(celluleCsv('a;b')).toBe('"a;b"');
    expect(celluleCsv('dit "oui"')).toBe('"dit ""oui"""');
    expect(celluleCsv('=HYPERLINK("x";"y")')).toBe('"\'=HYPERLINK(""x"";""y"")"');
  });
  it('génère un CSV UTF-8 avec BOM, CRLF et un bloc par thème', () => {
    const csv = genererCsv(
      [{ id: 't', titre: 'Thème', colonnes: ['A', 'B'], lignes: [['x', 1]], note: 'Note' }],
      [['Rapport']],
    );
    expect(csv.startsWith('﻿')).toBe(true);
    expect(csv).toBe('﻿Rapport\r\n\r\nThème\r\nA;B\r\nx;1\r\nNote\r\n');
  });
});

describe('Excel', () => {
  it('noms de feuilles valides, tronqués et uniques', () => {
    const pris = new Set<string>(['rapport']);
    expect(nomFeuille('Rapport', pris)).toBe('Rapport (2)');
    expect(nomFeuille('a/b:c?', new Set())).toBe('a b c');
    expect(nomFeuille('x'.repeat(40), new Set())).toHaveLength(31);
  });
  it('une feuille « Rapport » puis une feuille par thème, textes neutralisés', () => {
    const feuilles = construireFeuilles(
      [{ id: 't', titre: 'Dossiers par statut', colonnes: ['Statut', 'Nombre'], lignes: [['=x', 3]] }],
      [['Organisme', 'Org']],
    );
    expect(feuilles.map((f) => f.sheet)).toEqual(['Rapport', 'Dossiers par statut']);
    const donnees = feuilles[1]!.data;
    expect(donnees[2]?.[0]).toMatchObject({ value: 'Statut', fontWeight: 'bold' });
    expect(donnees[3]?.[0]).toMatchObject({ value: "'=x", type: String });
    expect(donnees[3]?.[1]).toMatchObject({ value: 3, type: Number });
  });
});

describe('nomFichierExport', () => {
  it('ne contient aucun identifiant nominatif', () => {
    expect(
      nomFichierExport({ id: 'intervenant_abc', type: 'intervenant', libelle: 'x' }, '2026-12-03', 'pdf'),
    ).toBe('statistiques-intervenant-2026-12-03.pdf');
    expect(
      nomFichierExport(
        { id: 'pole_aide_materielle', type: 'pole', libelle: 'x', domaine: 'aide_materielle' },
        '2026-12-03',
        'csv',
      ),
    ).toBe('statistiques-pole-aide-materielle-2026-12-03.csv');
  });
});

describe('libellePeriodeExport (Q-19)', () => {
  it('n’annonce pas « 12 mois glissants » pour des totaux cumulés', () => {
    const l = libellePeriodeExport(statsExemple());
    expect(l).toMatch(/cumulés depuis la mise en service/);
    expect(l).not.toMatch(/glissants/);
  });
});
