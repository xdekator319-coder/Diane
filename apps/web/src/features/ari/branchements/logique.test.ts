/**
 * Branchements d'Ari : contextes envoyés (aucune donnée directement identifiante ne sort) et analyse tolérante
 * des objectifs proposés. Données entièrement fictives.
 */
import { messageRessourcesUrgence } from '@diane/shared';
import { describe, expect, it } from 'vitest';

import {
  analyserSuggestionsObjectifs,
  contexteFicheLiaison,
  contexteMessagePersonnel,
  contexteMessagePortail,
  contexteNote,
  contextePlan,
  masquerValeurs,
  nettoyerTexteInsere,
  preparerProtection,
  protectionPersonne,
  valeursIdentifiantes,
  type PersonnesDossier,
} from './logique';

const personnes: PersonnesDossier = {
  identite: { prenom: 'Camille', nom: 'Fictif-Ouellet', nomUsage: 'Tremblay', dateNaissance: '1990-06-15' },
  coordonnees: {
    telephones: [{ numero: '514-555-0199' }, { numero: '(438) 555 0123' }],
    courriel: 'camille.fictif@exemple.test',
    adresse: { ligne1: '1234 rue des Érables', ligne2: 'app. 5', codePostal: 'H2X 1Y4' },
  },
  foyer: [{ prenom: 'Léo', nom: 'Fictif', dateNaissance: '2019-02-01' }],
  contacts: [
    { prenom: 'Martine', nom: 'Exemple', telephone: '819 555 0111', courriel: 'martine@exemple.test' },
  ],
  personnel: [{ prenom: 'Sacha', nom: 'Démo' }],
};

/** Données directement identifiantes qui ne doivent jamais sortir. */
const INTERDITS = [
  'Camille',
  'Fictif',
  'Ouellet',
  'Tremblay',
  'Léo',
  'Martine',
  'Exemple',
  'Sacha',
  'Démo',
  '514',
  '0199',
  '0123',
  '0111',
  '@exemple.test',
  '1234 rue',
  'Érables',
  'H2X',
  '1990',
  '15/06',
  '2019-02-01',
];

/** Texte truffé de données identifiantes, tel qu'un brouillon pourrait en contenir. */
const BRUT = [
  'Camille Fictif-Ouellet (née Tremblay, DDN 1990-06-15, aussi écrit 15/06/1990) a rencontré Sacha Démo.',
  'Son fils Léo (né le 2019-02-01) va bien. Contact : Martine Exemple au 819-555-0111, martine@exemple.test.',
  'Joindre Camille au 514 555 0199 ou au 438-555-0123, ou camille.fictif@exemple.test.',
  'Adresse : 1234 rue des Érables, app. 5, Montréal H2X 1Y4. Mme FICTIF rappellera.',
].join('\n');

function sansIdentifiant(texte: string) {
  for (const x of INTERDITS) expect(texte.toLowerCase(), `« ${x} » a fuité`).not.toContain(x.toLowerCase());
}

describe('protection', () => {
  it('masque les valeurs connues avec des séparateurs différents', () => {
    const v = valeursIdentifiantes(personnes);
    expect(masquerValeurs('Tél. 5145550199 ou (514) 555-0199', v)).toBe(
      'Tél. [téléphone retiré] ou [téléphone retiré]',
    );
    expect(masquerValeurs('Né le 15/06/1990', v)).not.toContain('1990');
  });

  it('masque les dates de naissance dans toutes leurs écritures, sans les prendre pour des numéros', () => {
    const v = valeursIdentifiantes(personnes);
    for (const ecriture of ['1990-06-15', '15-06-1990', '15/06/1990', '15.06.1990']) {
      expect(masquerValeurs(`DDN ${ecriture}.`, v)).toBe('DDN [date de naissance retirée].');
    }
    // Une autre date n'est pas touchée.
    expect(masquerValeurs('Rendez-vous le 1990-06-16', v)).toBe('Rendez-vous le 1990-06-16');
  });

  it('masque un numéro enregistré avec ou sans indicatif « 1 »', () => {
    const v = valeursIdentifiantes({
      ...personnes,
      coordonnees: { telephones: [{ numero: '1 514 555 0199' }] },
      foyer: [],
      contacts: [],
    });
    expect(masquerValeurs('Appeler le 514-555-0199 ou le +1 (514) 555-0199.', v)).toBe(
      'Appeler le [téléphone retiré] ou le [téléphone retiré].',
    );
    expect(masquerValeurs('Dossier 15145550199', v)).toBe('Dossier [téléphone retiré]');
    expect(masquerValeurs('Référence 915145550199', v)).toBe('Référence 915145550199');
  });

  it('reste rapide sur un texte long (motifs sans compilation coûteuse)', () => {
    const v = valeursIdentifiantes(personnes);
    const texte = `Consigne « longue » avec des caractères hors Latin-1 : n’invente rien… ${'mot '.repeat(400)}`;
    const debut = performance.now();
    masquerValeurs(texte, v);
    expect(performance.now() - debut).toBeLessThan(250);
  });

  it('la personne accompagnée est toujours [Personne A], le personnel en [Intervenant·e …]', () => {
    const pr = preparerProtection(personnes);
    expect(pr.proteger('Camille et Sacha Démo')).toBe('[Personne A] et [Intervenant·e A]');
    expect(pr.pseudonymiseur.depseudonymiser('[Personne A] et [Intervenant·e A]')).toBe(
      'Camille Fictif-Ouellet et Sacha Démo',
    );
  });
});

describe('contextes envoyés : aucune donnée directement identifiante', () => {
  const pr = () => preparerProtection(personnes);
  const tout = (c: { demande: string; contexte?: string }) => `${c.demande}\n${c.contexte ?? ''}`;

  it('note', () => {
    const c = contexteNote(BRUT, pr());
    sansIdentifiant(tout(c));
    expect(c.contexte).toContain('[Personne A]');
    expect(c.contexte).toContain('[téléphone retiré]');
  });

  it('plan : domaines, niveaux et titres seulement', () => {
    const c = contextePlan(
      {
        domaines: ['logement', 'insertion'],
        urgences: { logement: 'eleve', alimentation: 'modere' },
        titresObjectifs: ['Trouver un logement pour Camille Fictif (tél. 514-555-0199)'],
      },
      pr(),
    );
    sansIdentifiant(tout(c));
    expect(c.contexte).toContain('Logement : Élevé');
    expect(c.contexte).toContain('Alimentation : Modéré');
    expect(c.contexte).toContain('Trouver un logement pour [Personne A]');
    expect(c.demande).toContain('Objectif :');
  });

  it('fiche de liaison', () => {
    const c = contexteFicheLiaison(
      {
        partenaireNom: 'Organisme Partenaire Démo',
        domaine: 'logement',
        motif: 'Recherche de logement pour Camille.',
        texte: BRUT,
      },
      pr(),
    );
    sansIdentifiant(tout(c));
    expect(c.contexte).toContain('Organisme Partenaire');
  });

  it('message du personnel et message du portail', () => {
    sansIdentifiant(tout(contexteMessagePersonnel(BRUT, pr())));
    const portail = contexteMessagePortail(
      'Bonjour, ici Camille Fictif-Ouellet, 514-555-0199, camille.fictif@exemple.test',
      protectionPersonne('Camille', 'Fictif-Ouellet'),
    );
    expect(portail.demande).not.toMatch(/Camille|Fictif|514|exemple\.test/);
  });
});

describe('analyserSuggestionsObjectifs', () => {
  it('format en blocs (Markdown, numérotation, accents)', () => {
    const texte = `Voici mes propositions :

### Objectif 1 : **Stabiliser le logement d’ici trois mois**
Domaine : logement
Horizon : court terme
Description : Obtenir un bail stable.
Étapes :
- Contacter l’office d’habitation | responsable : intervenant | échéance : 2027-01-15
- Rassembler les pièces (responsable : personne accompagnée)
1. Visiter deux logements | responsable : partenaire

**Objectif 2 :** Reprendre une formation
Domaine : Insertion socioprofessionnelle
Horizon : moyen
Etapes :
* S’inscrire à une séance d’information | responsable : bénévole`;
    const r = analyserSuggestionsObjectifs(texte);
    expect(r).toHaveLength(2);
    expect(r[0]).toMatchObject({
      titre: 'Stabiliser le logement d’ici trois mois',
      domaine: 'logement',
      horizon: 'court',
      description: 'Obtenir un bail stable.',
    });
    expect(r[0]!.etapes).toEqual([
      { titre: 'Contacter l’office d’habitation', responsableType: 'intervenant', echeance: '2027-01-15' },
      { titre: 'Rassembler les pièces', responsableType: 'beneficiaire' },
      { titre: 'Visiter deux logements', responsableType: 'partenaire' },
    ]);
    expect(r[1]).toMatchObject({ titre: 'Reprendre une formation', domaine: 'insertion', horizon: 'moyen' });
    expect(r[1]!.etapes).toEqual([
      { titre: 'S’inscrire à une séance d’information', responsableType: 'benevole' },
    ]);
  });

  it('JSON balisé', () => {
    const texte =
      'Proposition :\n```json\n{"objectifs":[{"titre":"Ouvrir un compte bancaire","domaine":"aide_materielle","horizon":"court","etapes":["Prendre rendez-vous | responsable : beneficiaire",{"titre":"Accompagner au rendez-vous","responsable":"bénévole"}]}]}\n```';
    expect(analyserSuggestionsObjectifs(texte)).toEqual([
      {
        titre: 'Ouvrir un compte bancaire',
        domaine: 'aide_materielle',
        horizon: 'court',
        etapes: [
          { titre: 'Prendre rendez-vous', responsableType: 'beneficiaire' },
          { titre: 'Accompagner au rendez-vous', responsableType: 'benevole' },
        ],
      },
    ]);
  });

  it('valeurs inconnues ignorées (domaine, horizon, responsable)', () => {
    const [o] = analyserSuggestionsObjectifs(
      'Objectif : Mieux dormir\nDomaine : astrologie\nHorizon : jamais\nÉtapes :\n- Tenir un journal | responsable : le chat',
    );
    expect(o).toEqual({ titre: 'Mieux dormir', etapes: [{ titre: 'Tenir un journal' }] });
  });

  it('rien de reconnu : liste vide (copie seulement)', () => {
    expect(analyserSuggestionsObjectifs('Je ne peux pas proposer d’objectifs sans évaluation.')).toEqual([]);
    expect(analyserSuggestionsObjectifs('{pas du json')).toEqual([]);
    expect(analyserSuggestionsObjectifs('')).toEqual([]);
  });
});

describe('nettoyerTexteInsere', () => {
  it('retire les ressources d’urgence, les clôtures et les guillemets englobants', () => {
    expect(nettoyerTexteInsere(`${messageRessourcesUrgence('beneficiaires')}« Bonjour, merci. »`)).toBe(
      'Bonjour, merci.',
    );
    expect(nettoyerTexteInsere('```\nTexte\n```')).toBe('Texte');
    expect(nettoyerTexteInsere('  Texte « cité » au milieu  ')).toBe('Texte « cité » au milieu');
  });
});
