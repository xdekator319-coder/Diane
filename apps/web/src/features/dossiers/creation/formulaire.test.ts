import type { AvecId, Dossier } from '@diane/shared';
import { describe, expect, it } from 'vitest';

import { correspondancesDoublons, criteresDoublons, detailAuditDoublons, jetonTelephone } from './doublons';
import {
  canalCreation,
  construireDossier,
  equipeInitiale,
  formaterCodePostal,
  formulaireDossierSchema,
  modeAttribution,
  telephonesDepuis,
  valeursInitiales,
  type FormulaireDossier,
} from './formulaire';

const saisie = (f: Partial<FormulaireDossier>): FormulaireDossier => ({
  ...valeursInitiales('aucune'),
  ...f,
});

describe('modeAttribution', () => {
  it('suit les règles d’équipe initiale', () => {
    expect(modeAttribution({ uid: 'a', role: 'superadmin', actif: true })).toBe('libre');
    expect(modeAttribution({ uid: 'a', role: 'intervenant', actif: true })).toBe('soi');
    expect(modeAttribution({ uid: 'a', role: 'accueil', actif: true })).toBe('referent');
    expect(
      modeAttribution({
        uid: 'a',
        role: 'admin',
        actif: true,
        permissions: {
          dossiers: 1,
          notes: 0,
          plans: 0,
          assignations: 0,
          statistiques: 0,
          basculePortail: false,
        },
      }),
    ).toBe('aucune');
    expect(
      modeAttribution({
        uid: 'a',
        role: 'admin',
        actif: true,
        permissions: {
          dossiers: 1,
          notes: 0,
          plans: 0,
          assignations: 2,
          statistiques: 0,
          basculePortail: false,
        },
      }),
    ).toBe('libre');
  });
});

describe('equipeInitiale', () => {
  const attribution = (a: Partial<FormulaireDossier['attribution']>): FormulaireDossier['attribution'] => ({
    referentId: null,
    equipeIds: [],
    inclusion: 'aucun',
    ...a,
  });

  it('intervenant : équipe ⊆ [uid], référent ∈ {null, uid}', () => {
    expect(equipeInitiale('soi', attribution({ inclusion: 'referent' }), 'u')).toEqual({
      referentId: 'u',
      equipeIds: ['u'],
    });
    expect(equipeInitiale('soi', attribution({ inclusion: 'membre' }), 'u')).toEqual({
      referentId: null,
      equipeIds: ['u'],
    });
    // Une saisie de référent tiers est ignorée.
    expect(equipeInitiale('soi', attribution({ inclusion: 'aucun', referentId: 'x' }), 'u')).toEqual({
      referentId: null,
      equipeIds: [],
    });
  });

  it('accueil : équipe ⊆ [référent]', () => {
    expect(equipeInitiale('referent', attribution({ referentId: 'r', equipeIds: ['z'] }), 'u')).toEqual({
      referentId: 'r',
      equipeIds: ['r'],
    });
    expect(equipeInitiale('referent', attribution({}), 'u')).toEqual({ referentId: null, equipeIds: [] });
  });

  it('libre : le référent est toujours membre de l’équipe, sans doublon', () => {
    const r = equipeInitiale('libre', attribution({ referentId: 'r', equipeIds: ['a', 'r', 'a'] }), 'u');
    expect(r.referentId).toBe('r');
    expect([...r.equipeIds].sort()).toEqual(['a', 'r']);
  });

  it('aucune : ni équipe ni référent', () => {
    expect(equipeInitiale('aucune', attribution({ referentId: 'r' }), 'u')).toEqual({
      referentId: null,
      equipeIds: [],
    });
  });
});

describe('formulaireDossierSchema', () => {
  it('accepte une saisie rapide minimale', () => {
    expect(formulaireDossierSchema.safeParse(saisie({ nom: 'Roy', prenom: 'Léa' })).success).toBe(true);
  });
  it('refuse une date de naissance future', () => {
    const r = formulaireDossierSchema.safeParse(
      saisie({ nom: 'Roy', prenom: 'Léa', dateNaissance: '2999-01-01' }),
    );
    expect(r.success).toBe(false);
  });
  it('exige la langue d’interprétariat', () => {
    const r = formulaireDossierSchema.safeParse(saisie({ nom: 'Roy', prenom: 'Léa', interpretariat: true }));
    expect(r.success).toBe(false);
  });
  it('exige une adresse complète si elle est commencée', () => {
    const base = valeursInitiales('aucune').adresse;
    const r = formulaireDossierSchema.safeParse(
      saisie({ nom: 'Roy', prenom: 'Léa', adresse: { ...base, ligne1: '12 rue Principale' } }),
    );
    expect(r.success).toBe(false);
  });
  it('plafonne l’équipe initiale à 3 membres, référent·e compris·e', () => {
    const attribution = (referentId: string | null, equipeIds: string[]) =>
      saisie({ nom: 'Roy', prenom: 'Léa', attribution: { referentId, equipeIds, inclusion: 'aucun' } });
    expect(formulaireDossierSchema.safeParse(attribution('r', ['a', 'b'])).success).toBe(true);
    expect(formulaireDossierSchema.safeParse(attribution('r', ['a', 'b', 'r'])).success).toBe(true);
    expect(formulaireDossierSchema.safeParse(attribution('r', ['a', 'b', 'c'])).success).toBe(false);
  });
});

describe('construction du document', () => {
  it('formate le code postal canadien', () => {
    expect(formaterCodePostal('h2x1y4')).toBe('H2X 1Y4');
  });

  it('ne garde qu’un téléphone principal parmi les numéros non vides', () => {
    const t = telephonesDepuis(
      saisie({
        telephones: [
          { numero: ' ', type: 'mobile', principal: true },
          { numero: '514 555-1234', type: 'domicile', principal: false },
          { numero: '438 555-0000', type: 'mobile', principal: false },
        ],
      }),
    );
    expect(t.map((x) => x.principal)).toEqual([true, false]);
  });

  it('crée un dossier actif, sans titulaire, consentement absent, conforme au canal', () => {
    const v = saisie({
      nom: ' Roy ',
      prenom: 'Léa',
      dateNaissance: '1990-04-05',
      courriel: 'Lea@Exemple.CA',
      telephones: [{ numero: '514 555-1234', type: 'mobile', principal: true }],
      attribution: { referentId: null, equipeIds: [], inclusion: 'referent' },
    });
    const d = construireDossier(v, { numero: 'D-261203-AB12', uid: 'u', role: 'intervenant', mode: 'soi' });
    expect(d).toMatchObject({
      numero: 'D-261203-AB12',
      statut: 'actif',
      canal: 'intervenant',
      beneficiaireUid: null,
      referentId: 'u',
      equipeIds: ['u'],
      urgenceGlobale: null,
      cleDoublon: 'roy|lea|1990-04-05',
      consentement: { statut: 'absent', partageEquipe: false, partagePartenaires: false },
    });
    expect(d.identite.nom).toBe('Roy');
    expect(d.coordonnees.courriel).toBe('lea@exemple.ca');
    expect(d.recherche.length).toBeLessThanOrEqual(100);
    expect(d.recherche).toContain('d-261203-ab12');
    expect(canalCreation('accueil')).toBe('accueil');
  });
});

describe('doublons', () => {
  const dossier = (id: string, f: Partial<Dossier>): AvecId<Dossier> =>
    ({
      id,
      numero: `D-000000-${id}`,
      statut: 'actif',
      identite: {
        nom: 'Roy',
        prenom: 'Léa',
        dateNaissance: '1990-04-05',
        langues: [],
        interpretariat: false,
      },
      coordonnees: { telephones: [], sansDomicileFixe: false },
      ...f,
    }) as AvecId<Dossier>;
  const candidat = { nom: 'Roy', prenom: 'Lea', dateNaissance: '1990-04-05', telephones: ['514-555-1234'] };

  it('construit les critères des requêtes ciblées', () => {
    expect(criteresDoublons({ ...candidat, courriel: ' A@B.CA ' })).toEqual({
      cle: 'roy|lea|1990-04-05',
      jetons: ['learoy', '1990-04-05', '5145551234'],
      courriel: 'a@b.ca',
    });
    expect(jetonTelephone('555-12')).toBeNull();
    expect(jetonTelephone('+1 514 555 1234')).toBe('5145551234');
  });

  it('retient les correspondances au-dessus du seuil, sans doublon ni dossier refusé', () => {
    const r = correspondancesDoublons(candidat, [
      dossier('A', {}),
      dossier('A', {}),
      dossier('B', { statut: 'refuse' }),
      dossier('C', {
        identite: { nom: 'Tremblay', prenom: 'Marc', langues: [], interpretariat: false },
      }),
    ]);
    expect(r.map((c) => c.dossier.id)).toEqual(['A']);
    expect(r[0]?.score).toBeGreaterThanOrEqual(50);
  });

  it('le détail d’audit ne contient que des numéros et la justification', () => {
    const d = detailAuditDoublons(['D-1', 'D-2'], '  Homonyme vérifié au téléphone ');
    expect(d).toBe(
      'Création malgré 2 doublon(s) potentiel(s) : D-1, D-2. Justification : Homonyme vérifié au téléphone',
    );
  });
});
