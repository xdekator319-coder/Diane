import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  decouperLangues,
  donneesContact,
  donneesFoyer,
  donneesHistorique,
  donneesIdentite,
  formulaireConsentementSchema,
  formulaireContactSchema,
  formulaireEvaluationSchema,
  formulaireHistoriqueSchema,
  formulaireIdentiteSchema,
  formulaireFoyerSchema,
  validiteParDefaut,
  valeursContact,
  valeursIdentite,
  vide,
  type ValeursConsentement,
  type ValeursIdentite,
} from './formulaires';
import { domainesParDefaut } from './logique';

const dossier = {
  identite: {
    nom: 'Tremblay',
    prenom: 'Alex',
    langues: ['français', 'anglais'],
    interpretariat: false,
  },
  coordonnees: { telephones: [], sansDomicileFixe: false },
  situationMatrimoniale: undefined,
};

function identite(modif: Partial<ValeursIdentite> = {}): ValeursIdentite {
  return { ...valeursIdentite(dossier), ...modif };
}

describe('outils', () => {
  it('vide', () => {
    expect(vide('')).toBeUndefined();
    expect(vide('  ')).toBeUndefined();
    expect(vide(' a ')).toBe('a');
    expect(vide(undefined)).toBeUndefined();
  });

  it('langues', () => {
    expect(decouperLangues('français, Anglais ; anglais\n espagnol ,')).toEqual([
      'français',
      'Anglais',
      'espagnol',
    ]);
  });

  it('validité par défaut : un an moins un jour', () => {
    expect(validiteParDefaut(new Date(2026, 11, 3))).toBe('2027-12-02');
  });
});

describe('identité', () => {
  it('valeurs initiales : chaînes vides et province par défaut', () => {
    const v = valeursIdentite(dossier);
    expect(v.langues).toBe('français, anglais');
    expect(v.nomUsage).toBe('');
    expect(v.adresse.province).toBe('QC');
  });

  it('aller-retour sans champ vide écrit', () => {
    const v = formulaireIdentiteSchema.parse(identite());
    const d = donneesIdentite(v);
    expect(d.identite).toEqual({
      nom: 'Tremblay',
      prenom: 'Alex',
      langues: ['français', 'anglais'],
      interpretariat: false,
    });
    expect(d.coordonnees).toEqual({ telephones: [], sansDomicileFixe: false });
    expect(d.situationMatrimoniale).toBeUndefined();
  });

  it('adresse commencée : champs requis et code postal', () => {
    const r = formulaireIdentiteSchema.safeParse(
      identite({
        adresse: { ligne1: '12 rue Principale', ligne2: '', ville: '', province: 'QC', codePostal: 'X' },
      }),
    );
    expect(r.success).toBe(false);
    const chemins = r.error?.issues.map((i) => i.path.join('.'));
    expect(chemins).toContain('adresse.ville');
    expect(chemins).toContain('adresse.codePostal');
  });

  it('adresse complète normalisée, téléphone principal unique, courriel en minuscules', () => {
    const v = formulaireIdentiteSchema.parse(
      identite({
        courriel: ' Alex@Exemple.org ',
        telephones: [
          { numero: '514 555-0101', type: 'mobile', principal: false },
          { numero: '514 555-0102', type: 'domicile', principal: false },
        ],
        adresse: {
          ligne1: '12 rue Principale',
          ligne2: '',
          ville: 'Montréal',
          province: 'QC',
          codePostal: 'h2x1y4',
        },
        situationMatrimoniale: 'celibataire',
      }),
    );
    const d = donneesIdentite(v);
    expect(d.coordonnees.courriel).toBe('alex@exemple.org');
    expect(d.coordonnees.telephones.map((t) => t.principal)).toEqual([true, false]);
    expect(d.coordonnees.adresse).toEqual({
      ligne1: '12 rue Principale',
      ville: 'Montréal',
      province: 'QC',
      codePostal: 'H2X 1Y4',
    });
    expect(d.situationMatrimoniale).toBe('celibataire');
  });

  it('interprétariat : langue requise ; date de naissance future refusée', () => {
    const r = formulaireIdentiteSchema.safeParse(
      identite({ interpretariat: true, dateNaissance: '2999-01-01' }),
    );
    expect(r.success).toBe(false);
    const chemins = r.error?.issues.map((i) => i.path.join('.'));
    expect(chemins).toEqual(expect.arrayContaining(['langueInterpretariat', 'dateNaissance']));
  });

  it('langue d’interprétariat ignorée si l’interprétariat n’est pas requis', () => {
    const v = formulaireIdentiteSchema.parse(identite({ langueInterpretariat: 'arabe' }));
    expect(donneesIdentite(v).identite.langueInterpretariat).toBeUndefined();
  });
});

describe('contacts, foyer, historique', () => {
  it('contact : facultatifs vides absents', () => {
    const v = formulaireContactSchema.parse({ ...valeursContact(), nom: 'Roy', lien: 'Sœur' });
    expect(donneesContact(v)).toEqual({
      nom: 'Roy',
      lien: 'Sœur',
      role: 'urgence',
      prenom: undefined,
      telephone: undefined,
      courriel: undefined,
      notes: undefined,
    });
    expect(
      formulaireContactSchema.safeParse({ ...valeursContact(), nom: 'Roy', lien: 'x', telephone: '12' })
        .success,
    ).toBe(false);
  });

  it('foyer', () => {
    const v = formulaireFoyerSchema.parse({
      prenom: 'Léa',
      nom: '',
      dateNaissance: '2015-02-03',
      lien: 'enfant',
      aCharge: true,
      notes: '',
    });
    expect(donneesFoyer(v)).toMatchObject({ prenom: 'Léa', dateNaissance: '2015-02-03', nom: undefined });
  });

  it('historique : fin après début', () => {
    const base = {
      type: 'demarche' as const,
      organisme: 'Office municipal',
      referentExterne: '',
      nature: 'Demande de logement social',
      statut: 'en_attente' as const,
      dateDebut: '2026-05-01',
      dateFin: '2026-04-01',
      notes: '',
    };
    expect(formulaireHistoriqueSchema.safeParse(base).success).toBe(false);
    const v = formulaireHistoriqueSchema.parse({ ...base, dateFin: '' });
    expect(donneesHistorique(v)).toMatchObject({ dateDebut: '2026-05-01', dateFin: undefined });
  });
});

describe('consentement', () => {
  const base: ValeursConsentement = {
    textePresente: true,
    partageEquipe: true,
    partagePartenaires: false,
    mode: 'verbal_consigne',
    signataire: 'Alex Tremblay',
    date: '2026-01-10',
    valideJusquau: '2099-01-09',
    signatureDataUrl: null,
    fichier: null,
  };

  it('verbal valide', () => {
    expect(formulaireConsentementSchema.safeParse(base).success).toBe(true);
  });

  it('texte non présenté, validité antérieure au recueil', () => {
    const r = formulaireConsentementSchema.safeParse({
      ...base,
      textePresente: false,
      valideJusquau: '2025-01-01',
    });
    expect(r.error?.issues.map((i) => i.path.join('.'))).toEqual(['textePresente', 'valideJusquau']);
  });

  describe('échéance déjà passée (N-09)', () => {
    afterEach(() => vi.useRealTimers());

    it('refusée avec un message clair ; aujourd’hui reste permis', () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date(2026, 11, 3, 12));
      const passe = formulaireConsentementSchema.safeParse({
        ...base,
        date: '2026-01-10',
        valideJusquau: '2026-12-02',
      });
      expect(passe.error?.issues.map((i) => i.path.join('.'))).toEqual(['valideJusquau']);
      expect(passe.error?.issues[0]?.message).toMatch(/déjà passée/);
      expect(formulaireConsentementSchema.safeParse({ ...base, valideJusquau: '2026-12-03' }).success).toBe(
        true,
      );
      expect(formulaireConsentementSchema.safeParse({ ...base, valideJusquau: '' }).success).toBe(true);
    });
  });

  it('signature requise et au bon format', () => {
    const sans = formulaireConsentementSchema.safeParse({ ...base, mode: 'signature_electronique' });
    expect(sans.error?.issues[0]?.path).toEqual(['signatureDataUrl']);
    const mauvaise = formulaireConsentementSchema.safeParse({
      ...base,
      mode: 'signature_electronique',
      signatureDataUrl: 'data:image/jpeg;base64,xxx',
    });
    expect(mauvaise.success).toBe(false);
    const bonne = formulaireConsentementSchema.safeParse({
      ...base,
      mode: 'signature_electronique',
      signatureDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
    });
    expect(bonne.success).toBe(true);
  });

  it('papier : fichier requis, type contrôlé', () => {
    expect(formulaireConsentementSchema.safeParse({ ...base, mode: 'papier_televerse' }).success).toBe(false);
    const html = new File(['<p>'], 'x.html', { type: 'text/html' });
    expect(
      formulaireConsentementSchema.safeParse({ ...base, mode: 'papier_televerse', fichier: html }).success,
    ).toBe(false);
    const pdf = new File(['%PDF-1.7'], 'consentement.pdf', { type: 'application/pdf' });
    expect(
      formulaireConsentementSchema.safeParse({ ...base, mode: 'papier_televerse', fichier: pdf }).success,
    ).toBe(true);
  });
});

describe('évaluation', () => {
  const indicateurs = { stabiliteResidentielle: 3, autonomieFinanciere: 3, insertion: 3, bienEtre: 3 };
  it('bilan : indicateurs requis', () => {
    const base = { type: 'bilan' as const, date: '2026-01-10', domaines: domainesParDefaut(), indicateurs };
    expect(formulaireEvaluationSchema.safeParse({ ...base, avecIndicateurs: false }).success).toBe(false);
    expect(formulaireEvaluationSchema.safeParse({ ...base, avecIndicateurs: true }).success).toBe(true);
    expect(
      formulaireEvaluationSchema.safeParse({ ...base, type: 'initiale', avecIndicateurs: false }).success,
    ).toBe(true);
  });
});
