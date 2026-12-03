import type { PartenaireSaisie } from '@diane/shared';
import { describe, expect, it } from 'vitest';

import {
  filtrerPartenaires,
  FILTRES_PARTENAIRES_DEFAUT,
  formulairePartenaireSchema,
  jetonsRecherchePartenaire,
  lienCourriel,
  lienTelephone,
  MAX_JETONS_RECHERCHE,
  valeursFormulairePartenaire,
  versSaisiePartenaire,
} from './logique';

function partenaire(p: Partial<PartenaireSaisie>): PartenaireSaisie {
  return { nom: 'X', categories: [], domaines: [], contacts: [], actif: true, ...p };
}

const annuaire = [
  partenaire({
    nom: 'Maison d’hébergement Étoile',
    categories: ['hebergement'],
    domaines: ['logement'],
    criteresAdmissibilite: 'Femmes de 18 ans et plus',
    territoire: 'Montréal-Nord',
  }),
  partenaire({
    nom: 'Banque alimentaire du quartier',
    categories: ['banque_alimentaire'],
    domaines: ['aide_materielle'],
  }),
  partenaire({
    nom: 'Clinique juridique',
    categories: ['aide_juridique'],
    contacts: [{ nom: 'Élise Côté', fonction: 'Avocate' }],
  }),
  partenaire({
    nom: 'Ancien centre d’emploi',
    categories: ['emploi'],
    domaines: ['insertion'],
    actif: false,
  }),
];

describe('filtrage de l’annuaire', () => {
  const f = (p: Partial<typeof FILTRES_PARTENAIRES_DEFAUT>) =>
    filtrerPartenaires(annuaire, { ...FILTRES_PARTENAIRES_DEFAUT, ...p }).map((x) => x.nom);

  it('ignore les accents et la casse, tous les mots doivent correspondre', () => {
    expect(f({ texte: 'HEBERGEMENT etoile' })).toEqual(['Maison d’hébergement Étoile']);
    expect(f({ texte: 'femmes montreal' })).toEqual(['Maison d’hébergement Étoile']);
    expect(f({ texte: 'elise cote' })).toEqual(['Clinique juridique']);
    expect(f({ texte: 'avocate' })).toEqual(['Clinique juridique']);
    expect(f({ texte: 'introuvable' })).toEqual([]);
  });

  it('filtre par catégorie et domaine, trie par nom, masque les partenaires désactivés', () => {
    expect(f({})).toEqual([
      'Banque alimentaire du quartier',
      'Clinique juridique',
      'Maison d’hébergement Étoile',
    ]);
    expect(f({ categorie: 'aide_juridique' })).toEqual(['Clinique juridique']);
    expect(f({ domaine: 'aide_materielle' })).toEqual(['Banque alimentaire du quartier']);
    expect(f({ domaine: 'insertion' })).toEqual([]);
    expect(f({ domaine: 'insertion', inclureInactifs: true })).toEqual(['Ancien centre d’emploi']);
  });

  it('recherche par libellé de catégorie', () => {
    expect(f({ texte: 'banque' })).toEqual(['Banque alimentaire du quartier']);
  });
});

describe('jetons de recherche', () => {
  it('contiennent les préfixes normalisés du nom et du territoire', () => {
    const j = jetonsRecherchePartenaire(annuaire[0]!);
    expect(j).toEqual(expect.arrayContaining(['ma', 'maison', 'hebergement', 'etoile', 'montreal', 'nord']));
  });

  it('sont bornés à 100 en conservant ceux du nom', () => {
    const long = 'Organisme '.repeat(1) + Array.from({ length: 40 }, (_, i) => `mot${i}abcdef`).join(' ');
    const j = jetonsRecherchePartenaire(partenaire({ nom: long, territoire: 'Territoire tres eloigne' }));
    expect(j.length).toBe(MAX_JETONS_RECHERCHE);
    expect(j).toContain('organisme');
  });
});

describe('liens de contact', () => {
  it('construit un lien tel: avec poste', () => {
    expect(lienTelephone('514 555-1234')).toBe('tel:5145551234');
    expect(lienTelephone('+1 (514) 555-1234 poste 22')).toBe('tel:+15145551234,22');
    expect(lienTelephone('514-555-1234 ext. 7')).toBe('tel:5145551234,7');
    expect(lienTelephone('123')).toBeNull();
  });

  it('construit un lien mailto: sans contenu prérempli', () => {
    expect(lienCourriel(' info@exemple.org ')).toBe('mailto:info@exemple.org');
  });
});

describe('formulaire ↔ document', () => {
  it('retire les champs vides et valide contre le contrat', () => {
    const v = formulairePartenaireSchema.parse({
      ...valeursFormulairePartenaire(),
      nom: '  Refuge  ',
      categories: ['hebergement', 'hebergement'],
      siteWeb: 'https://refuge.exemple.org',
      contacts: [{ nom: 'Paul', fonction: '', telephone: '', courriel: 'PAUL@exemple.org' }],
    });
    const s = versSaisiePartenaire(v);
    expect(s.nom).toBe('Refuge');
    expect(s.categories).toEqual(['hebergement']);
    expect(s.telephone).toBeUndefined();
    expect(s.siteWeb).toBe('https://refuge.exemple.org');
    expect(s.contacts).toEqual([
      { nom: 'Paul', fonction: undefined, telephone: undefined, courriel: 'paul@exemple.org' },
    ]);
  });

  it('refuse un site non http(s), un courriel invalide et l’absence de catégorie', () => {
    const r = formulairePartenaireSchema.safeParse({
      ...valeursFormulairePartenaire(),
      nom: 'A',
      siteWeb: 'javascript:alert(1)',
      courriel: 'pas-un-courriel',
    });
    expect(r.success).toBe(false);
    expect(r.error?.issues.map((i) => i.path[0])).toEqual(
      expect.arrayContaining(['siteWeb', 'courriel', 'categories']),
    );
  });

  it('aller-retour document → formulaire', () => {
    const p = annuaire[2]!;
    const v = formulairePartenaireSchema.parse(valeursFormulairePartenaire(p));
    expect(versSaisiePartenaire(v)).toMatchObject({
      nom: p.nom,
      contacts: [{ nom: 'Élise Côté', fonction: 'Avocate' }],
    });
  });
});
