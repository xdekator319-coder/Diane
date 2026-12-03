import { describe, expect, it, vi } from 'vitest';

import {
  ajouterAnnees,
  ajouterJours,
  aplatir,
  confirmationNumeroValide,
  COLONNES_REGISTRE_INCIDENTS,
  echeancesConservation,
  effacerJusquaFin,
  genererRegistreIncidentsCsv,
  joursEntre,
  libelleEcheance,
  nomFichierExportDossier,
  validerProlongation,
  type DossierConservation,
} from './logique';

describe('dates civiles', () => {
  it('joursEntre, ajouterJours, ajouterAnnees', () => {
    expect(joursEntre('2026-12-03', '2027-01-02')).toBe(30);
    expect(joursEntre('2026-12-03', '2026-12-01')).toBe(-2);
    expect(joursEntre('x', '2026-12-01')).toBeNull();
    expect(ajouterJours('2026-12-31', 1)).toBe('2027-01-01');
    expect(ajouterAnnees('2028-02-29', 1)).toBe('2029-02-28');
    expect(ajouterAnnees('2026-03-15', 5)).toBe('2031-03-15');
  });
});

describe('echeancesConservation', () => {
  const d = (
    id: string,
    statut: DossierConservation['statut'],
    conservationJusquau?: string,
  ): DossierConservation => ({
    id,
    numero: `D-${id}`,
    statut,
    conservationJusquau,
  });
  const liste = [
    d('1', 'clos', '2026-11-01'),
    d('2', 'archive', '2027-01-15'),
    d('3', 'actif', '2020-01-01'),
    d('4', 'clos', '2028-01-01'),
    d('5', 'clos'),
    d('6', 'refuse', '2020-01-01'),
  ];
  it('ne retient que les dossiers clos/archivés échus ou proches, triés', () => {
    const r = echeancesConservation(liste, '2026-12-03', 90);
    expect(r.map((e) => [e.dossier.id, e.etat, e.joursRestants])).toEqual([
      ['1', 'depassee', -32],
      ['2', 'proche', 43],
    ]);
  });
  it('libellés', () => {
    expect(libelleEcheance(0)).toBe('Échéance aujourd’hui');
    expect(libelleEcheance(-1)).toBe('Dépassée depuis 1 jour');
    expect(libelleEcheance(12)).toBe('Dans 12 jours');
  });
});

describe('validerProlongation', () => {
  const base = {
    echeanceActuelle: '2026-12-01',
    aujourdhui: '2026-12-03',
    justification: 'Recours juridique en cours',
  };
  it('accepte une date future et une justification suffisante', () => {
    expect(validerProlongation({ ...base, nouvelleEcheance: '2027-12-01' })).toEqual({});
  });
  it('refuse une date passée, absente ou une justification trop courte', () => {
    expect(validerProlongation({ ...base, nouvelleEcheance: '2026-12-02' }).nouvelleEcheance).toBeDefined();
    expect(validerProlongation({ ...base, nouvelleEcheance: undefined }).nouvelleEcheance).toBeDefined();
    expect(
      validerProlongation({ ...base, nouvelleEcheance: '2027-12-01', justification: 'court' }).justification,
    ).toBeDefined();
  });
});

describe('effacement', () => {
  it('confirmation du numéro (casse et espaces ignorés)', () => {
    expect(confirmationNumeroValide(' d-261203-abcd ', 'D-261203-ABCD')).toBe(true);
    expect(confirmationNumeroValide('D-261203-ABCE', 'D-261203-ABCD')).toBe(false);
    expect(confirmationNumeroValide('', '')).toBe(false);
  });

  it('rappelle la route tant que termine = false et cumule la progression', async () => {
    const reponses = [
      { documentsSupprimes: 1500, fichiersSupprimes: 1000, termine: false },
      { documentsSupprimes: 1500, fichiersSupprimes: 20, termine: false },
      { documentsSupprimes: 12, fichiersSupprimes: 0, termine: true },
    ];
    const passe = vi.fn(async () => reponses.shift()!);
    const progressions: number[] = [];
    const fin = await effacerJusquaFin(passe, (p) => progressions.push(p.passes));
    expect(passe).toHaveBeenCalledTimes(3);
    expect(progressions).toEqual([1, 2, 3]);
    expect(fin).toEqual({ passes: 3, documentsSupprimes: 3012, fichiersSupprimes: 1020, termine: true });
  });

  it('s’arrête si le serveur ne progresse plus ou au nombre maximal de passes', async () => {
    const bloque = vi.fn(async () => ({ documentsSupprimes: 0, fichiersSupprimes: 0, termine: false }));
    expect((await effacerJusquaFin(bloque, () => undefined)).termine).toBe(false);
    expect(bloque).toHaveBeenCalledTimes(1);
    const lent = vi.fn(async () => ({ documentsSupprimes: 1, fichiersSupprimes: 0, termine: false }));
    const fin = await effacerJusquaFin(lent, () => undefined, 4);
    expect(lent).toHaveBeenCalledTimes(4);
    expect(fin.termine).toBe(false);
  });

  it('propage les erreurs de l’API', async () => {
    await expect(
      effacerJusquaFin(
        async () => {
          throw new Error('refus');
        },
        () => undefined,
      ),
    ).rejects.toThrow('refus');
  });
});

describe('export lisible', () => {
  it('aplatit un document en paires triées, sans valeurs vides ni images', () => {
    expect(
      aplatir({
        identite: { prenom: 'Léa', nom: 'Tremblay', langues: ['fr', 'en'] },
        actif: true,
        vide: [],
        signatureDataUrl: 'data:image/png;base64,AAAA',
        montant: 12.5,
        rien: null,
      }),
    ).toEqual([
      ['actif', 'Oui'],
      ['identite.langues[1]', 'fr'],
      ['identite.langues[2]', 'en'],
      ['identite.nom', 'Tremblay'],
      ['identite.prenom', 'Léa'],
      ['montant', '12,5'],
      ['signatureDataUrl', '[image intégrée]'],
    ]);
  });
  it('nom de fichier sans donnée nominative', () => {
    expect(nomFichierExportDossier('D-261203-AB/CD', '2026-12-03', 'json')).toBe(
      'export-dossier-D-261203-ABCD-2026-12-03.json',
    );
  });
});

describe('registre des incidents', () => {
  it('CSV vierge structuré (BOM, en-têtes, aucune ligne de données)', () => {
    const csv = genererRegistreIncidentsCsv('Organisme =test');
    expect(csv.startsWith('﻿')).toBe(true);
    const lignes = csv.slice(1).trimEnd().split('\r\n');
    expect(lignes).toHaveLength(4);
    expect(lignes[3]?.split(';')).toHaveLength(COLONNES_REGISTRE_INCIDENTS.length);
  });
});
