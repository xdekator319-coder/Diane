import type { Coordonnees, Identite } from '@diane/shared';
import { describe, expect, it } from 'vitest';

import {
  alertesDossier,
  champsRecherche,
  consentementCourant,
  dossierFige,
  statutPermetCloture,
  equipeApresChangementReferent,
  estLaPlusRecente,
  etapesEquipe,
  evolutionIndicateur,
  joursAvant,
  MAX_JETONS_RECHERCHE,
  moyenneIndicateurs,
  nettoyerBesoins,
  parcoursOuverture,
  resumeConsentement,
  serieIndicateurs,
  statutConsentementEffectif,
  urgencesDepuisDomaines,
  domainesParDefaut,
  conservationPourCloture,
  type EntreeAlertes,
  type EntreeConsentement,
} from './logique';

const h = (iso: string) => {
  const t = new Date(iso).getTime();
  return { seconds: Math.floor(t / 1000), nanoseconds: 0 };
};

const identiteComplete: Identite = {
  nom: 'Tremblay',
  prenom: 'Alex',
  dateNaissance: '1990-05-01',
  genre: 'non_precise',
  langues: ['français'],
  interpretariat: false,
};
const coordonneesCompletes: Coordonnees = {
  telephones: [{ numero: '514 555-0101', type: 'mobile', principal: true }],
  sansDomicileFixe: true,
};

describe('statut du dossier', () => {
  it('fige les dossiers clos, archivés et refusés', () => {
    expect(dossierFige('clos')).toBe(true);
    expect(dossierFige('archive')).toBe(true);
    expect(dossierFige('refuse')).toBe(true);
    expect(dossierFige('actif')).toBe(false);
    expect(dossierFige('pre_dossier')).toBe(false);
    // R-08 : un pré-dossier n'est jamais clôturé (refusé par les règles).
    expect(statutPermetCloture('pre_dossier')).toBe(false);
    expect(statutPermetCloture('actif')).toBe(true);
    expect(statutPermetCloture('en_attente')).toBe(true);
    expect(statutPermetCloture('clos')).toBe(false);
  });
});

describe('consentement', () => {
  const base: EntreeConsentement = {
    id: 'k1',
    dateMs: 1000,
    creeMs: 1000,
    revoque: false,
    partageEquipe: true,
    partagePartenaires: false,
  };

  it('statut effectif : expiré si la date de validité est passée', () => {
    expect(statutConsentementEffectif(undefined, '2026-12-03')).toBe('absent');
    expect(
      statutConsentementEffectif(
        { statut: 'valide', partageEquipe: true, partagePartenaires: true, expireLe: '2026-12-02' },
        '2026-12-03',
      ),
    ).toBe('expire');
    expect(
      statutConsentementEffectif(
        { statut: 'valide', partageEquipe: true, partagePartenaires: true, expireLe: '2026-12-03' },
        '2026-12-03',
      ),
    ).toBe('valide');
    expect(
      statutConsentementEffectif(
        { statut: 'retire', partageEquipe: false, partagePartenaires: false },
        '2026-12-03',
      ),
    ).toBe('retire');
  });

  it('le plus récent fait foi (date puis création)', () => {
    const a = { ...base, dateMs: 10, creeMs: 5 };
    const b = { ...base, dateMs: 10, creeMs: 9 };
    const c = { ...base, dateMs: 5, creeMs: 50 };
    expect(consentementCourant([a, b, c])).toBe(b);
    expect(consentementCourant([])).toBeNull();
  });

  it('résumé : absent, valide (forme exacte), retiré, expiré', () => {
    expect(resumeConsentement([], '2026-12-03')).toEqual({
      statut: 'absent',
      partageEquipe: false,
      partagePartenaires: false,
    });
    const valide = resumeConsentement([base], '2026-12-03');
    expect(valide).toEqual({
      statut: 'valide',
      partageEquipe: true,
      partagePartenaires: false,
      pieceId: 'k1',
    });
    expect(Object.keys(valide)).not.toContain('expireLe');
    expect(resumeConsentement([{ ...base, valideJusquau: '2027-12-02' }], '2026-12-03')).toEqual({
      statut: 'valide',
      partageEquipe: true,
      partagePartenaires: false,
      expireLe: '2027-12-02',
      pieceId: 'k1',
    });
    expect(
      resumeConsentement([base, { ...base, id: 'k2', dateMs: 2000, revoque: true }], '2026-12-03'),
    ).toEqual({
      statut: 'retire',
      partageEquipe: false,
      partagePartenaires: false,
    });
    expect(resumeConsentement([{ ...base, valideJusquau: '2026-01-01' }], '2026-12-03').statut).toBe(
      'expire',
    );
  });

  it('un nouveau consentement remplace un retrait antérieur', () => {
    const retire = { ...base, revoque: true };
    const nouveau = { ...base, id: 'k2', dateMs: 5000, creeMs: 5000, partagePartenaires: true };
    expect(resumeConsentement([retire, nouveau], '2026-12-03')).toEqual({
      statut: 'valide',
      partageEquipe: true,
      partagePartenaires: true,
      pieceId: 'k2',
    });
  });

  it('N-09 : le résumé « valide » cite la pièce courante, aux mêmes partages et échéance', () => {
    const ancien = { ...base, id: 'k-ancien', dateMs: 9000, creeMs: 9000, partageEquipe: false };
    // Recueil daté d'avant le consentement existant : c'est l'existant qui reste courant (et cité).
    const recueilAnterieur = { ...base, id: 'k-nouveau', dateMs: 100, creeMs: Number.MAX_SAFE_INTEGER };
    const r = resumeConsentement([ancien, recueilAnterieur], '2026-12-03');
    expect(r).toEqual({
      statut: 'valide',
      partageEquipe: false,
      partagePartenaires: false,
      pieceId: 'k-ancien',
    });
    // Expiré : aucun appui exigé, pas de pièce citée.
    const expire = resumeConsentement([{ ...base, valideJusquau: '2026-01-01' }], '2026-12-03');
    expect(expire).not.toHaveProperty('pieceId');
    // Retrait de la pièce citée : le résumé ne la cite plus (sinon la révocation est refusée).
    const retire = resumeConsentement([{ ...base, revoque: true }], '2026-12-03');
    expect(retire).toEqual({ statut: 'retire', partageEquipe: false, partagePartenaires: false });
  });

  it('jours avant une date civile', () => {
    expect(joursAvant('2026-12-03', '2026-12-03')).toBe(0);
    expect(joursAvant('2027-01-02', '2026-12-03')).toBe(30);
    expect(joursAvant('2026-12-01', '2026-12-03')).toBe(-2);
  });
});

describe('parcours d’ouverture', () => {
  const entree = {
    identite: identiteComplete,
    coordonnees: coordonneesCompletes,
    situationMatrimoniale: undefined,
    urgenceGlobale: null,
    consentement: undefined,
    aujourdhui: '2026-12-03',
    nbMembresFoyer: 0,
    nbContactsUrgence: 0,
    nbObjectifs: 0,
  };

  it('liste les six étapes avec leur onglet', () => {
    const p = parcoursOuverture(entree);
    expect(p.map((e) => e.cle)).toEqual([
      'identite',
      'foyer',
      'contacts',
      'consentement',
      'evaluation',
      'plan',
    ]);
    expect(p.map((e) => e.onglet)).toEqual([
      'identite',
      'identite',
      'identite',
      'consentement',
      'evaluations',
      'plan',
    ]);
    expect(p[0]!.fait).toBe(true);
    expect(p[0]!.detail).toBeUndefined();
    expect(p.slice(1).every((e) => !e.fait)).toBe(true);
  });

  it('omet le plan si non lisible et détaille l’identité manquante', () => {
    const p = parcoursOuverture({
      ...entree,
      nbObjectifs: null,
      identite: { ...identiteComplete, dateNaissance: undefined, langues: [] },
      coordonnees: { telephones: [], sansDomicileFixe: false },
    });
    expect(p.find((e) => e.cle === 'plan')).toBeUndefined();
    expect(p[0]!.fait).toBe(false);
    expect(p[0]!.detail).toContain('date de naissance');
    expect(p[0]!.detail).toContain('téléphone ou courriel');
    expect(p[0]!.detail).toContain('adresse');
  });

  it('coche les étapes réalisées', () => {
    const p = parcoursOuverture({
      ...entree,
      situationMatrimoniale: 'celibataire',
      urgenceGlobale: 'modere',
      consentement: { statut: 'valide', partageEquipe: true, partagePartenaires: false },
      nbContactsUrgence: 1,
      nbObjectifs: 2,
    });
    expect(p.every((e) => e.fait)).toBe(true);
  });
});

describe('alertes', () => {
  const maintenant = new Date('2026-12-03T12:00:00').getTime();
  const base: EntreeAlertes = {
    statut: 'actif',
    urgenceGlobale: 'faible',
    consentement: { statut: 'valide', partageEquipe: true, partagePartenaires: true },
    dernierContactLe: h('2026-12-01T10:00:00'),
    maintenant,
    aujourdhui: '2026-12-03',
    inactiviteJours: 30,
    alerteExpirationJours: [30, 7],
  };

  it('aucune alerte pour un dossier en ordre', () => {
    expect(alertesDossier(base)).toEqual([]);
  });

  it('urgence critique, consentement absent et inactivité, triés par gravité', () => {
    const a = alertesDossier({
      ...base,
      urgenceGlobale: 'critique',
      consentement: undefined,
      dernierContactLe: h('2026-10-01T10:00:00'),
    });
    expect(a.map((x) => x.cle)).toEqual(['urgence', 'consentement', 'inactivite']);
    expect(a[0]!.niveau).toBe('critique');
    expect(a[2]!.titre).toContain('Aucun contact depuis');
  });

  it('consentement retiré = critique ; expiration proche = info', () => {
    expect(
      alertesDossier({
        ...base,
        consentement: { statut: 'retire', partageEquipe: false, partagePartenaires: false },
      })[0],
    ).toMatchObject({ cle: 'consentement', niveau: 'critique' });
    const proche = alertesDossier({
      ...base,
      consentement: {
        statut: 'valide',
        partageEquipe: true,
        partagePartenaires: true,
        expireLe: '2026-12-10',
      },
    });
    expect(proche[0]).toMatchObject({ cle: 'consentement', niveau: 'info' });
    expect(proche[0]!.titre).toContain('7 jours');
  });

  it('inactivité calculée depuis l’ouverture si aucun contact', () => {
    const a = alertesDossier({ ...base, dernierContactLe: undefined, ouvertLe: h('2026-09-01T10:00:00') });
    expect(a[0]).toMatchObject({ cle: 'inactivite', titre: 'Aucun contact consigné' });
  });

  it('dossier clos : pas d’alerte d’inactivité, conservation dépassée signalée', () => {
    const a = alertesDossier({
      ...base,
      statut: 'clos',
      urgenceGlobale: 'critique',
      dernierContactLe: h('2020-01-01T10:00:00'),
      conservationJusquau: '2026-01-01',
    });
    expect(a.map((x) => x.cle)).toEqual(['conservation', 'statut']);
  });
});

describe('évaluations', () => {
  it('grille par défaut et urgences', () => {
    const g = domainesParDefaut();
    expect(Object.keys(g)).toHaveLength(5);
    g.logement = { niveau: 'critique', besoins: [] };
    expect(urgencesDepuisDomaines(g)).toMatchObject({ logement: 'critique', alimentation: 'faible' });
  });

  it('nettoie les besoins', () => {
    expect(nettoyerBesoins(['  Dépannage   alimentaire ', 'dépannage alimentaire', '', 'Loyer'])).toEqual([
      'Dépannage alimentaire',
      'Loyer',
    ]);
  });

  it('série d’indicateurs chronologique et libellée', () => {
    const ind = { stabiliteResidentielle: 1, autonomieFinanciere: 2, insertion: 1, bienEtre: 2 } as const;
    const serie = serieIndicateurs([
      { id: 'f', type: 'finale', date: h('2026-11-01'), indicateurs: { ...ind, bienEtre: 5 } },
      { id: 'b2', type: 'bilan', date: h('2026-06-01'), indicateurs: ind, valide: { par: 'x' } },
      { id: 'i', type: 'initiale', date: h('2026-01-01'), indicateurs: ind },
      { id: 'sans', type: 'bilan', date: h('2026-03-01') },
      { id: 'b1', type: 'bilan', date: h('2026-04-01'), indicateurs: ind },
    ]);
    expect(serie.map((p) => p.libelle)).toEqual(['Ouverture', 'Bilan 1', 'Bilan 2', 'Finale']);
    expect(serie[2]!.valide).toBe(true);
    expect(evolutionIndicateur(serie, 'bienEtre')).toEqual({ premier: 2, dernier: 5, ecart: 3 });
    expect(evolutionIndicateur(serie.slice(0, 1), 'bienEtre')).toBeNull();
    expect(moyenneIndicateurs(ind)).toBe(1.5);
  });

  it('plus récente', () => {
    expect(
      estLaPlusRecente({ id: 'a', dateMs: 10 }, [
        { id: 'a', dateMs: 1 },
        { id: 'b', dateMs: 10 },
      ]),
    ).toBe(true);
    expect(estLaPlusRecente({ id: 'a', dateMs: 10 }, [{ id: 'b', dateMs: 11 }])).toBe(false);
  });
});

describe('équipe', () => {
  it('ajoute le nouveau référent et retire l’ancien sur demande', () => {
    expect(equipeApresChangementReferent(['a', 'b'], 'a', 'c', true)).toEqual(['b', 'c']);
    expect(equipeApresChangementReferent(['a', 'b'], 'a', 'c', false)).toEqual(['a', 'b', 'c']);
    expect(equipeApresChangementReferent(['a', 'b'], 'a', 'b', true)).toEqual(['b']);
    expect(equipeApresChangementReferent([], null, 'c', true)).toEqual(['c']);
  });

  it('découpe en écritures élémentaires (Q-08)', () => {
    // Remplacement du référent (ancien retiré) dans un seul lot.
    expect(
      etapesEquipe({ equipeIds: ['a', 'b'], referentId: 'a' }, { equipeIds: ['b', 'c'], referentId: 'c' }),
    ).toEqual([{ referentId: 'c', ajouts: ['c'], retraits: ['a'] }]);
    // Plusieurs ajouts : un lot chacun ; puis un lot par retrait.
    expect(
      etapesEquipe(
        { equipeIds: ['a', 'b'], referentId: 'a' },
        { equipeIds: ['a', 'c', 'd'], referentId: 'a' },
      ),
    ).toEqual([
      { ajouts: ['c'], retraits: [] },
      { ajouts: ['d'], retraits: [] },
      { ajouts: [], retraits: ['b'] },
    ]);
    // Référent choisi dans l'équipe, autre ajout : le changement de référent passe seul d'abord.
    expect(
      etapesEquipe(
        { equipeIds: ['a', 'b'], referentId: null },
        { equipeIds: ['a', 'b', 'e'], referentId: 'b' },
      ),
    ).toEqual([
      { referentId: 'b', ajouts: [], retraits: [] },
      { ajouts: ['e'], retraits: [] },
    ]);
    expect(
      etapesEquipe({ equipeIds: ['a'], referentId: 'a' }, { equipeIds: ['a'], referentId: 'a' }),
    ).toEqual([]);
  });

  it('S-02 : une étape par membre retiré (jamais deux retraits dans la même écriture)', () => {
    const etapes = etapesEquipe(
      { equipeIds: ['a', 'b', 'c', 'd'], referentId: 'a' },
      { equipeIds: ['e'], referentId: 'e' },
    );
    expect(etapes).toEqual([
      { referentId: 'e', ajouts: ['e'], retraits: ['a'] },
      { ajouts: [], retraits: ['b'] },
      { ajouts: [], retraits: ['c'] },
      { ajouts: [], retraits: ['d'] },
    ]);
    for (const e of etapes) {
      expect(e.retraits.length).toBeLessThanOrEqual(1);
      expect(e.ajouts.length).toBeLessThanOrEqual(1);
    }
  });
});

describe('clôture et recherche', () => {
  it('conservation : date de clôture + N années', () => {
    expect(conservationPourCloture(new Date(2026, 11, 3), 5)).toBe('2031-12-03');
    expect(conservationPourCloture(new Date(2024, 1, 29), 1)).toBe('2025-02-28');
  });

  it('jetons de recherche et clé de doublon', () => {
    const r = champsRecherche('D-261203-ABCD', identiteComplete, coordonneesCompletes);
    expect(r.cleDoublon).toBe('tremblay|alex|1990-05-01');
    expect(r.recherche).toContain('tremblay');
    expect(r.recherche).toContain('abcd');
    expect(r.recherche).toContain('5145550101');
  });

  it('borne les jetons à 100 en gardant les plus longs', () => {
    const r = champsRecherche(
      'D-261203-ABCD',
      {
        ...identiteComplete,
        nom: 'Abcdefghijklmnopqrstuvwxyz Bcdefghijklmnopqrstuvwxyza Cdefghijklmnopqrstuvwxyzab',
        prenom: 'Defghijklmnopqrstuvwxyzabc Efghijklmnopqrstuvwxyzabcd',
      },
      coordonneesCompletes,
    );
    expect(r.recherche.length).toBe(MAX_JETONS_RECHERCHE);
    expect(r.recherche).toContain('d-261203-abcd');
    expect(r.recherche).not.toContain('ab');
  });
});
