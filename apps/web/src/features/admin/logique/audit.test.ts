import type { EntreeAudit } from '@diane/shared';
import { describe, expect, it } from 'vitest';

import {
  bornesPeriode,
  CHAMPS_EGALITE_AUDIT,
  construireRequeteAudit,
  csvJournalAudit,
  analyserSaisieDossier,
  normaliserNumeroDossier,
  periodeParDefaut,
  resumeFiltresAudit,
} from './audit';

describe('bornesPeriode', () => {
  it('convertit une période civile en [début, lendemain de la fin[', () => {
    const { depuis, avant, erreur } = bornesPeriode('2026-11-01', '2026-11-30');
    expect(erreur).toBeNull();
    expect(depuis).toEqual(new Date(2026, 10, 1));
    expect(avant).toEqual(new Date(2026, 11, 1));
  });

  it('accepte une seule borne ou aucune', () => {
    expect(bornesPeriode(undefined, undefined)).toEqual({ depuis: null, avant: null, erreur: null });
    expect(bornesPeriode('2026-02-28', undefined).avant).toBeNull();
    expect(bornesPeriode(undefined, '2026-12-31').avant).toEqual(new Date(2027, 0, 1));
  });

  it('refuse une période inversée ou une date invalide', () => {
    expect(bornesPeriode('2026-12-02', '2026-12-01').erreur).toMatch(/postérieure/);
    expect(bornesPeriode('2026-02-31', undefined).erreur).toMatch(/invalide/);
    expect(bornesPeriode('2026-12-01', '2026-12-01').erreur).toBeNull();
  });
});

describe('construireRequeteAudit', () => {
  it('sans critère : tri par date décroissante uniquement', () => {
    const r = construireRequeteAudit({ critere: { type: 'aucun' } });
    expect(r).toEqual({ egalite: null, depuis: null, avant: null, tri: { champ: 'date', ordre: 'desc' } });
  });

  it('n’emploie que des champs indexés (un seul filtre d’égalité)', () => {
    const criteres = [
      { type: 'acteur', uid: 'u1' },
      { type: 'action', action: 'export' },
      { type: 'dossier', dossierId: 'd1', numero: 'D-261203-ABCD' },
    ] as const;
    const champs = criteres.map(
      (c) => construireRequeteAudit({ critere: c, debut: '2026-12-01' }).egalite?.champ,
    );
    expect(champs).toEqual(['acteurId', 'action', 'cible.dossierId']);
    for (const c of champs) expect(CHAMPS_EGALITE_AUDIT).toContain(c);
  });

  it('porte les bornes de la période', () => {
    const r = construireRequeteAudit({
      critere: { type: 'action', action: 'connexion' },
      debut: '2026-12-01',
      fin: '2026-12-03',
    });
    expect(r.egalite).toEqual({ champ: 'action', valeur: 'connexion' });
    expect(r.depuis).toEqual(new Date(2026, 11, 1));
    expect(r.avant).toEqual(new Date(2026, 11, 4));
  });

  it('refuse les critères vides ou invalides', () => {
    expect(() => construireRequeteAudit({ critere: { type: 'acteur', uid: '' } })).toThrow(/personne/);
    expect(() => construireRequeteAudit({ critere: { type: 'dossier', dossierId: '', numero: '' } })).toThrow(
      /dossier/,
    );
    expect(() =>
      construireRequeteAudit({ critere: { type: 'action', action: 'piratage' as never } }),
    ).toThrow(/inconnue/);
    expect(() =>
      construireRequeteAudit({ critere: { type: 'aucun' }, debut: '2026-12-05', fin: '2026-12-01' }),
    ).toThrow();
  });
});

describe('numéro de dossier et résumé', () => {
  it('normalise le numéro', () => {
    expect(normaliserNumeroDossier(' d-261203-ab2c ')).toBe('D-261203-AB2C');
    expect(normaliserNumeroDossier('D-2612-AB2C')).toBeNull();
    expect(normaliserNumeroDossier('')).toBeNull();
  });

  it('résume les filtres sans donnée nominative', () => {
    expect(resumeFiltresAudit({ critere: { type: 'aucun' } })).toBe('toute période');
    expect(
      resumeFiltresAudit({
        critere: { type: 'dossier', dossierId: 'abc', numero: 'D-261203-AB2C' },
        debut: '2026-12-01',
      }),
    ).toBe('période 2026-12-01 → aujourd’hui, dossier D-261203-AB2C');
  });
});

describe('csvJournalAudit', () => {
  const entree: EntreeAudit = {
    date: { seconds: Math.floor(new Date(2026, 11, 3, 9, 5, 7).getTime() / 1000), nanoseconds: 0 },
    acteurId: 'u1',
    acteurRole: 'superadmin',
    action: 'export',
    cible: { type: 'dossier', id: 'd1', dossierId: 'd1' },
    details: '=cmd|calc',
    source: 'serveur',
  };

  it('produit en-têtes et lignes échappées, formules neutralisées', () => {
    const csv = csvJournalAudit([entree], new Map([['u1', 'Alex Tremblay']]));
    const lignes = csv.split('\r\n');
    expect(lignes[0]).toBe(
      'Date;Acteur;Rôle;Identifiant de l’acteur;Action;Type de cible;Identifiant de la cible;Dossier;Détails;Source',
    );
    expect(lignes[1]).toBe(
      "2026-12-03 09:05:07;Alex Tremblay;Super administrateur;u1;Export;dossier;d1;d1;'=cmd|calc;Serveur (API)",
    );
    expect(lignes[2]).toBe('');
  });

  it('préfère le nom porté par l’entrée', () => {
    const csv = csvJournalAudit([{ ...entree, acteurNom: '@Nom', details: undefined }], new Map());
    expect(csv.split('\r\n')[1]).toContain(";'@Nom;");
  });
});

describe('saisies de la page', () => {
  it('période par défaut : 30 jours, aujourd’hui inclus', () => {
    expect(periodeParDefaut(new Date(2026, 2, 15, 18))).toEqual({ debut: '2026-02-14', fin: '2026-03-15' });
  });

  it('distingue numéro et identifiant de dossier', () => {
    expect(analyserSaisieDossier('d-261203-ab2c')).toEqual({ type: 'numero', numero: 'D-261203-AB2C' });
    expect(analyserSaisieDossier('Xy12AbCd34')).toEqual({ type: 'identifiant', dossierId: 'Xy12AbCd34' });
    expect(analyserSaisieDossier('Marie Tremblay')).toBeNull();
    expect(analyserSaisieDossier('abc')).toBeNull();
  });
});
