import type { Dossier, Evaluation } from '@diane/shared';
import { describe, expect, it } from 'vitest';

import {
  besoinsDepuisEvaluation,
  classerOrientations,
  domaineSuggere,
  formulaireOrientationSchema,
  estStatutFinal,
  etatConsentementPartage,
  genererTexteFicheLiaison,
  historiqueApres,
  historiqueChronologique,
  nomFichierFicheLiaison,
  OPTIONS_FICHE_DEFAUT,
  personneDepuisDossier,
  peutPasserA,
  statutsSuivants,
  texteCompatiblePdf,
  type DonneesFicheLiaison,
} from './logique';

const h = (s: number) => ({ seconds: s, nanoseconds: 0 });

describe('transitions de statut', () => {
  it('suivent le cycle Envoyée → Prise de contact → Acceptée / Liste d’attente / Refusée', () => {
    expect(statutsSuivants('envoyee')).toEqual(['contact_effectue', 'acceptee', 'liste_attente', 'refusee']);
    expect(peutPasserA('contact_effectue', 'liste_attente')).toBe(true);
    expect(peutPasserA('liste_attente', 'acceptee')).toBe(true);
    expect(peutPasserA('contact_effectue', 'envoyee')).toBe(false);
    expect(peutPasserA('envoyee', 'envoyee')).toBe(false);
  });

  it('Acceptée et Refusée sont finales', () => {
    expect(estStatutFinal('acceptee')).toBe(true);
    expect(estStatutFinal('refusee')).toBe(true);
    expect(estStatutFinal('liste_attente')).toBe(false);
    expect(peutPasserA('refusee', 'acceptee')).toBe(false);
  });

  it('l’historique est horodaté, refuse une transition interdite et reste borné à 100', () => {
    const debut = [{ statut: 'envoyee' as const, date: h(1), par: 'u' }];
    expect(historiqueApres(debut, 'envoyee', 'acceptee', { date: h(2), par: 'v' })).toEqual([
      ...debut,
      { statut: 'acceptee', date: h(2), par: 'v' },
    ]);
    expect(historiqueApres(debut, 'acceptee', 'refusee', { date: h(2), par: 'v' })).toBeNull();
    const long = Array.from({ length: 100 }, (_, i) => ({
      statut: 'liste_attente' as const,
      date: h(i),
      par: 'u',
    }));
    const r = historiqueApres(long, 'liste_attente', 'acceptee', { date: h(500), par: 'u' })!;
    expect(r).toHaveLength(100);
    expect(r[0]).toEqual(long[0]);
    expect(r.at(-1)?.statut).toBe('acceptee');
  });

  it('classe et trie', () => {
    const l = [
      { statut: 'envoyee' as const, dateEnvoi: h(1) },
      { statut: 'acceptee' as const, dateEnvoi: h(5) },
      { statut: 'liste_attente' as const, dateEnvoi: h(3) },
    ];
    const { enCours, terminees } = classerOrientations(l);
    expect(enCours.map((o) => o.dateEnvoi.seconds)).toEqual([3, 1]);
    expect(terminees.map((o) => o.statut)).toEqual(['acceptee']);
    expect(
      historiqueChronologique([
        { statut: 'envoyee', date: h(1), par: 'u' },
        { statut: 'acceptee', date: h(9), par: 'u' },
      ])[0]?.statut,
    ).toBe('acceptee');
  });
});

describe('vérification du consentement', () => {
  const aujourdhui = '2026-12-03';
  it('autorise seulement un consentement valide, non expiré, avec partage partenaires', () => {
    expect(
      etatConsentementPartage(
        { statut: 'valide', partageEquipe: true, partagePartenaires: true },
        aujourdhui,
      ),
    ).toEqual({ autorise: true, motifs: [] });
    expect(
      etatConsentementPartage(
        { statut: 'valide', partageEquipe: true, partagePartenaires: true, expireLe: '2026-12-03' },
        aujourdhui,
      ).autorise,
    ).toBe(true);
  });

  it('bloque et explique pourquoi', () => {
    const sansPartage = etatConsentementPartage(
      { statut: 'valide', partageEquipe: true, partagePartenaires: false },
      aujourdhui,
    );
    expect(sansPartage.autorise).toBe(false);
    expect(sansPartage.motifs[0]).toMatch(/partenaires/);
    expect(etatConsentementPartage(null, aujourdhui).motifs[0]).toMatch(/Aucun consentement/);
    expect(
      etatConsentementPartage(
        { statut: 'absent', partageEquipe: false, partagePartenaires: false },
        aujourdhui,
      ).motifs,
    ).toHaveLength(2);
    expect(
      etatConsentementPartage({ statut: 'retire', partageEquipe: true, partagePartenaires: true }, aujourdhui)
        .motifs[0],
    ).toMatch(/retiré/);
    expect(
      etatConsentementPartage(
        { statut: 'valide', partageEquipe: true, partagePartenaires: true, expireLe: '2026-12-02' },
        aujourdhui,
      ).motifs[0],
    ).toMatch(/expiré/);
    expect(
      etatConsentementPartage({ statut: 'expire', partageEquipe: true, partagePartenaires: true }, aujourdhui)
        .autorise,
    ).toBe(false);
  });
});

const dossier: Pick<Dossier, 'identite' | 'coordonnees'> = {
  identite: {
    nom: 'Tremblay',
    prenom: 'Marie',
    dateNaissance: '1990-05-04',
    langues: ['français', 'créole'],
    interpretariat: true,
    langueInterpretariat: 'créole haïtien',
  },
  coordonnees: {
    telephones: [
      { numero: '514 555-0000', type: 'domicile', principal: false },
      { numero: '514 555-1111', type: 'mobile', principal: true },
    ],
    courriel: 'marie@exemple.org',
    adresse: { ligne1: '10 rue Principale', ville: 'Montréal', province: 'QC', codePostal: 'H1H 1H1' },
    sansDomicileFixe: false,
  },
};

function donnees(p: Partial<DonneesFicheLiaison> = {}): DonneesFicheLiaison {
  return {
    date: '3 décembre 2026',
    organisme: { nom: 'Organisme Diane', telephone: '514 555-9999' },
    referent: 'Iris Nadeau',
    redacteur: { nom: 'Iris Nadeau', courriel: 'iris@organisme.exemple' },
    partenaire: { nom: 'Refuge Étoile' },
    domaine: 'logement',
    motif: 'Recherche d’un hébergement de transition.',
    besoins: '',
    personne: personneDepuisDossier(dossier),
    ...p,
  };
}

describe('fiche de liaison', () => {
  it('extrait le téléphone principal et l’adresse formatée', () => {
    const p = personneDepuisDossier(dossier);
    expect(p.telephone).toBe('514 555-1111');
    expect(p.adresse).toBe('10 rue Principale, Montréal (QC) H1H 1H1');
  });

  it('par défaut, ne reprend que le strict nécessaire', () => {
    const t = genererTexteFicheLiaison(donnees(), OPTIONS_FICHE_DEFAUT);
    expect(t).toContain('Nom : Marie Tremblay');
    expect(t).toContain('Téléphone : 514 555-1111');
    expect(t).toContain('Besoin d’interprétariat : oui (créole haïtien)');
    expect(t).toContain('Refuge Étoile');
    expect(t).toContain('Domaine : Logement et itinérance');
    expect(t).toContain('Recherche d’un hébergement de transition.');
    expect(t).toContain('Intervenant·e référent·e : Iris Nadeau');
    expect(t).not.toContain('1990-05-04');
    expect(t).not.toContain('marie@exemple.org');
    expect(t).not.toContain('rue Principale');
    expect(t).not.toContain('BESOINS IDENTIFIÉS');
  });

  it('ajoute les renseignements cochés et les besoins', () => {
    const t = genererTexteFicheLiaison(donnees({ besoins: '- Logement : urgence' }), {
      dateNaissance: true,
      telephone: false,
      courriel: true,
      adresse: true,
      langues: false,
    });
    expect(t).toContain('Date de naissance : 1990-05-04');
    expect(t).toContain('Courriel : marie@exemple.org');
    expect(t).toContain('Adresse : 10 rue Principale');
    expect(t).not.toContain('514 555-1111');
    expect(t).not.toContain('Langues parlées');
    expect(t).toContain('BESOINS IDENTIFIÉS\n- Logement : urgence');
  });

  it('reprend les besoins des domaines de niveau modéré ou plus, sans commentaire', () => {
    const e: Pick<Evaluation, 'domaines'> = {
      domaines: {
        logement: {
          niveau: 'eleve',
          besoins: ['Hébergement d’urgence', 'Meubles'],
          commentaire: 'Confidentiel',
        },
        alimentation: { niveau: 'faible', besoins: ['Panier'] },
        finances_droits: { niveau: 'modere', besoins: [] },
        emploi_formation: { niveau: 'critique', besoins: ['CV'] },
        sante_psychosocial: { niveau: 'modere', besoins: ['Suivi'] },
      },
    };
    const b = besoinsDepuisEvaluation(e);
    expect(b.split('\n')).toHaveLength(3);
    expect(b).toContain('Hébergement d’urgence ; Meubles');
    expect(b).not.toContain('Panier');
    expect(b).not.toContain('Confidentiel');
    expect(besoinsDepuisEvaluation(null)).toBe('');
  });

  it('prépare le texte pour les polices PDF standard et nomme le fichier sans nom de personne', () => {
    expect(texteCompatiblePdf('L’hébergement — « oui »…')).toBe("L'hébergement - « oui »...");
    expect(nomFichierFicheLiaison('D-261203-AB12', new Date(2026, 11, 3))).toBe(
      'fiche-liaison-D-261203-AB12-2026-12-03.pdf',
    );
  });
});

describe('formulaire de création', () => {
  it('exige un partenaire et un motif', () => {
    const r = formulaireOrientationSchema.safeParse({
      partenaireId: '',
      partenaireNom: '',
      domaine: 'logement',
      motif: '  ',
      dateEnvoi: '2026-12-03',
    });
    expect(r.error?.issues.map((i) => i.path[0])).toEqual(['partenaireId', 'motif']);
  });

  it('suggère le domaine commun au partenaire et au dossier', () => {
    expect(domaineSuggere(['insertion', 'logement'], ['logement'])).toBe('logement');
    expect(domaineSuggere(['insertion'], ['logement'])).toBe('insertion');
    expect(domaineSuggere([], ['psychosocial'])).toBe('psychosocial');
    expect(domaineSuggere([], [])).toBe('social');
  });
});
