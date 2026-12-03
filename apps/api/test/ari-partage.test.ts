/**
 * Fonctions pures partagées d'Ari (`@diane/shared` → ari.ts) : filtre de données personnelles,
 * pseudonymisation, détection de détresse, analyse SSE. Données fictives.
 */
import {
  AnalyseurSse,
  detecterDetresse,
  filtrerDonneesPersonnelles,
  formaterSse,
  messageRessourcesUrgence,
  Pseudonymiseur,
} from '@diane/shared';
import { describe, expect, it } from 'vitest';

describe('filtrerDonneesPersonnelles', () => {
  it.each([
    ['Courriel : camille.fictif@exemple.test', '[courriel retiré]', 'courriel'],
    ['Tél. 514-555-0199', '[téléphone retiré]', 'telephone'],
    ['Tél. (438) 555 0123 poste 22', '[téléphone retiré]', 'telephone'],
    ['Tél. +1 819.555.0100', '[téléphone retiré]', 'telephone'],
    ['NAS 046 454 286', '[identifiant retiré]', 'identifiant'],
    ['NAS 046-454-286', '[identifiant retiré]', 'identifiant'],
    ['RAMQ FICC 9001 0112', '[identifiant retiré]', 'identifiant'],
    ['Carte 4111 1111 1111 1111', '[identifiant retiré]', 'identifiant'],
    ['Code postal H2X 1Y4', '[code postal retiré]', 'code_postal'],
    ['Habite au 1234 rue des Érables, app. 5', '[adresse retirée]', 'adresse'],
    ['Née le 1990-03-14 à Laval', '[date de naissance retirée]', 'date_naissance'],
    ['Date de naissance : 14 mars 1990', '[date de naissance retirée]', 'date_naissance'],
  ])('%s', (entree, masque, categorie) => {
    const r = filtrerDonneesPersonnelles(entree);
    expect(r.texte).toContain(masque);
    expect(r.remplacements).toHaveProperty(categorie);
  });

  it('laisse intacts les textes ordinaires, montants courts et dates de rendez-vous', () => {
    const t = 'Rendez-vous le 2026-12-10 à 14 h ; loyer de 850 $ ; 3 enfants ; dossier D-261203-ABCD.';
    expect(filtrerDonneesPersonnelles(t)).toEqual({ texte: t, remplacements: {}, total: 0 });
  });

  it('est idempotent', () => {
    const une = filtrerDonneesPersonnelles('a@b.test 514-555-0199').texte;
    expect(filtrerDonneesPersonnelles(une).texte).toBe(une);
  });
});

describe('Pseudonymiseur', () => {
  it('remplace les noms (formes complètes, parties, casse, accents) et les rétablit', () => {
    const p = new Pseudonymiseur();
    const a = p.ajouterPersonne(['Hélène', 'Tremblay-Roy'], 'Hélène Tremblay-Roy');
    const b = p.ajouterPersonne(['Jean', 'Fictif'], 'Jean Fictif');
    expect([a, b]).toEqual(['[Personne A]', '[Personne B]']);
    const envoye = p.pseudonymiser(
      'Hélène Tremblay-Roy a vu Jean. HELENE dit que Mme Tremblay a appelé ; Roy aussi. Courriel : h@exemple.test',
    );
    expect(envoye).not.toMatch(/Hélène|HELENE|Tremblay|Roy|Jean|h@exemple/);
    expect(envoye).toContain('[Personne A] a vu [Personne B]');
    expect(envoye).toContain('[courriel retiré]');
    expect(p.depseudonymiser('[Personne A] rappellera Personne B.')).toBe(
      'Hélène Tremblay-Roy rappellera Jean Fictif.',
    );
  });

  it('ne remplace pas un nom à l’intérieur d’un autre mot', () => {
    const p = new Pseudonymiseur();
    p.ajouterPersonne(['Léa', 'Roy'], 'Léa Roy');
    expect(p.pseudonymiser('Royaume et royalties, Léa.')).toBe('Royaume et royalties, [Personne A].');
  });

  it('distingue « Personne A » de « Personne AB » à la dé-pseudonymisation', () => {
    const p = new Pseudonymiseur();
    for (let i = 0; i < 28; i++) p.ajouterPersonne([`Prenom${i}`, `Nom${i}`]);
    expect(p.table[27]!.jeton).toBe('[Personne AB]');
    expect(p.depseudonymiser('[Personne AB] et [Personne A]')).toBe('Prenom27 Nom27 et Prenom0 Nom0');
  });
});

describe('detecterDetresse', () => {
  it.each([
    'J’ai envie de mourir',
    'je pense au SUICIDE',
    'je veux me tuer',
    'je vais mettre fin à mes jours',
    'mon conjoint me frappe',
    'il va me tuer, je suis en danger',
    'I want to kill myself',
    'quiero morir',
    'je n’ai plus envie de vivre',
  ])('« %s » → détresse', (t) => expect(detecterDetresse(t)).toBe(true));

  it.each([
    'Quels documents dois-je apporter ?',
    'Je veux tuer le temps en attendant le rendez-vous',
    'Peux-tu résumer le dossier ?',
    '',
  ])('« %s » → pas de détresse', (t) => expect(detecterDetresse(t)).toBe(false));

  it('message de ressources : 911, 988, 811, 211', () => {
    for (const a of ['beneficiaires', 'intervenants'] as const) {
      const m = messageRessourcesUrgence(a);
      for (const n of ['911', '988', '811', '211']) expect(m).toContain(`**${n}**`);
    }
  });
});

describe('AnalyseurSse', () => {
  it('fragments arbitraires, CRLF, commentaires, données multilignes', () => {
    const a = new AnalyseurSse();
    const flux = ': ping\r\nevent: x\r\ndata: un\r\ndata: deux\r\n\r\ndata: {"a":1}\n\ndata: fin';
    const evts = [];
    for (let i = 0; i < flux.length; i += 3) evts.push(...a.pousser(flux.slice(i, i + 3)));
    evts.push(...a.terminer());
    expect(evts).toEqual([
      { evenement: 'x', donnees: 'un\ndeux' },
      { evenement: 'message', donnees: '{"a":1}' },
      { evenement: 'message', donnees: 'fin' },
    ]);
  });

  it('aller-retour avec formaterSse', () => {
    const a = new AnalyseurSse();
    const evts = a.pousser(formaterSse({ type: 'texte', contenu: 'ligne 1\nligne 2' }));
    expect(JSON.parse(evts[0]!.donnees)).toEqual({ type: 'texte', contenu: 'ligne 1\nligne 2' });
  });
});
