import { describe, expect, it } from 'vitest';

import {
  brouillonInitial,
  construireRequete,
  domainesProposes,
  etapesActives,
  progression,
  validerEtape,
  zonesPourDomaines,
  type BrouillonPreDemande,
} from './preDemande';

const MAINTENANT = new Date(2026, 11, 3, 12, 0);

function brouillonComplet(): BrouillonPreDemande {
  const b = brouillonInitial({ prenom: 'Alex', nom: 'Tremblay', courriel: 'alex@exemple.org' });
  b.identite.dateNaissance = '1990-05-12';
  b.coordonnees.telephone = '514 555-0100';
  b.besoins.domaines = ['logement'];
  b.besoins.parZone.logement = {
    besoins: ['Je risque de perdre mon logement'],
    precisions: '',
    niveau: 'eleve',
  };
  b.consentement.lu = true;
  return b;
}

describe('étapes de l’assistant', () => {
  it('retire l’étape des documents si le dépôt est fermé', () => {
    expect(etapesActives(true).map((e) => e.id)).toContain('pieces');
    expect(etapesActives(false).map((e) => e.id)).not.toContain('pieces');
    expect(etapesActives(false).at(-1)?.id).toBe('recapitulatif');
  });

  it('calcule la progression', () => {
    expect(progression(0, 4)).toBe(25);
    expect(progression(3, 4)).toBe(100);
    expect(progression(10, 4)).toBe(100);
    expect(progression(0, 0)).toBe(0);
  });
});

describe('besoins', () => {
  it('limite les domaines à ceux ouverts en ligne', () => {
    expect(domainesProposes([])).toHaveLength(5);
    expect(domainesProposes(['logement', 'social'])).toEqual(['social', 'logement']);
  });

  it('associe les zones de besoins aux domaines choisis, sans doublon', () => {
    expect(zonesPourDomaines(['logement'])).toEqual(['logement']);
    expect(zonesPourDomaines(['aide_materielle', 'logement'])).toEqual([
      'logement',
      'alimentation',
      'finances_droits',
    ]);
    expect(zonesPourDomaines(['social', 'logement'])).toHaveLength(5);
    expect(zonesPourDomaines([])).toEqual([]);
  });
});

describe('validation par étape', () => {
  it('pré-remplit à partir du compte et ignore les noms provisoires', () => {
    const b = brouillonInitial({ prenom: '—', nom: '—' });
    expect(b.identite.prenom).toBe('');
    expect(b.consentement.signataire).toBe('');
  });

  it('exige l’identité et une date de naissance plausible', () => {
    const b = brouillonInitial({});
    const e = validerEtape('identite', b, MAINTENANT);
    expect(e['identite.prenom']).toBe('Indiquez votre prénom.');
    expect(e['identite.nom']).toBe('Indiquez votre nom de famille.');
    expect(e['identite.dateNaissance']).toBe('Indiquez votre date de naissance.');
    b.identite.dateNaissance = '2030-01-01';
    expect(validerEtape('identite', b, MAINTENANT)['identite.dateNaissance']).toMatch(/futur/);
    b.identite.dateNaissance = '1990-02-31';
    expect(validerEtape('identite', b, MAINTENANT)['identite.dateNaissance']).toMatch(/valide/);
  });

  it('exige au moins une langue', () => {
    const b = brouillonComplet();
    b.identite.langues = [];
    expect(validerEtape('identite', b, MAINTENANT)['identite.langues']).toBeDefined();
    b.identite.autreLangue = 'Tagalog';
    expect(validerEtape('identite', b, MAINTENANT)['identite.langues']).toBeUndefined();
  });

  it('demande un moyen de contact et valide l’adresse seulement si elle est commencée', () => {
    const b = brouillonComplet();
    b.coordonnees.telephone = '';
    b.coordonnees.courriel = '';
    expect(validerEtape('coordonnees', b)['coordonnees.telephone']).toMatch(/au moins/);
    b.coordonnees.courriel = 'alex@exemple.org';
    expect(validerEtape('coordonnees', b)).toEqual({});
    b.coordonnees.adresse.ligne1 = '12 rue des Érables';
    const e = validerEtape('coordonnees', b);
    expect(e['coordonnees.adresse.ville']).toBe('Indiquez la ville.');
    expect(e['coordonnees.adresse.codePostal']).toMatch(/code postal/);
  });

  it('ignore l’adresse quand la personne n’a pas d’adresse fixe', () => {
    const b = brouillonComplet();
    b.coordonnees.sansDomicileFixe = true;
    b.coordonnees.adresse.ligne1 = '12 rue des Érables';
    expect(validerEtape('coordonnees', b)).toEqual({});
  });

  it('signale un téléphone invalide sur le champ unique', () => {
    const b = brouillonComplet();
    b.coordonnees.telephone = '12';
    expect(validerEtape('coordonnees', b)['coordonnees.telephone']).toBeDefined();
  });

  it('valide chaque membre du foyer', () => {
    const b = brouillonComplet();
    b.foyer.membres = [{ cle: 'm1', prenom: '', nom: '', lien: '', dateNaissance: '', aCharge: true }];
    const e = validerEtape('foyer', b);
    expect(e['foyer.membres.0.prenom']).toMatch(/prénom/);
    expect(e['foyer.membres.0.lien']).toMatch(/qui est/);
  });

  it('exige un type d’aide et l’accord', () => {
    const b = brouillonInitial({});
    expect(validerEtape('besoins', b)['besoins.domaines']).toBeDefined();
    expect(validerEtape('consentement', b)['consentement.lu']).toBeDefined();
    expect(validerEtape('pieces', b)).toEqual({});
  });
});

describe('construction de la requête', () => {
  it('produit une requête conforme au contrat de l’API', () => {
    const b = brouillonComplet();
    b.foyer.membres = [
      { cle: 'm1', prenom: 'Lou', nom: '', lien: 'enfant', dateNaissance: '2018-03-01', aCharge: true },
    ];
    b.besoins.parZone.alimentation = { besoins: ['Je manque de nourriture'], precisions: '', niveau: '' };
    const r = construireRequete(b, '1.0', MAINTENANT);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.requete.identite).toMatchObject({
      prenom: 'Alex',
      nom: 'Tremblay',
      dateNaissance: '1990-05-12',
    });
    expect(r.requete.coordonnees.telephones).toEqual([
      { numero: '514 555-0100', type: 'mobile', principal: true },
    ]);
    expect(r.requete.coordonnees.adresse).toBeUndefined();
    expect(r.requete.foyer.membres[0]).toEqual({
      prenom: 'Lou',
      dateNaissance: '2018-03-01',
      lien: 'enfant',
      aCharge: true,
    });
    // Zone hors des domaines choisis : ignorée.
    expect(r.requete.besoins.parDomaine).toEqual({
      logement: { niveau: 'eleve', besoins: ['Je risque de perdre mon logement'] },
    });
    expect(r.requete.consentement).toMatchObject({
      accepte: true,
      versionTexte: '1.0',
      signataire: 'Alex Tremblay',
    });
    expect(r.requete.consentement.signatureDataUrl).toBeUndefined();
  });

  it('indique la première étape à corriger', () => {
    const b = brouillonComplet();
    b.consentement.lu = false;
    const r = construireRequete(b, '1.0', MAINTENANT);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.etape).toBe('consentement');
  });

  it('fusionne les langues cochées et saisies', () => {
    const b = brouillonComplet();
    b.identite.autreLangue = 'Tagalog, Français';
    const r = construireRequete(b, '1.0', MAINTENANT);
    expect(r.ok && r.requete.identite.langues).toEqual(['Français', 'Tagalog']);
  });
});
