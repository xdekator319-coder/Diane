import { describe, expect, it } from 'vitest';

import { requeteConversationAriSchema, requetePreDemandeSchema } from './api';
import {
  DEFAUT_CONFIG_ARI,
  DEFAUT_CONFIG_ORGANISME,
  DEFAUT_CONFIG_PORTAIL,
  DEFAUT_CONFIG_SECURITE,
} from './constantes';
import {
  configAriSaisieSchema,
  configOrganismeSaisieSchema,
  configPortailSaisieSchema,
  configSecuriteSaisieSchema,
  dateCivileSchema,
  dossierSaisieSchema,
  horodatageSchema,
  noteSchema,
} from './schemas';

describe('schémas', () => {
  it('les valeurs par défaut des configurations sont valides', () => {
    expect(configPortailSaisieSchema.parse(DEFAUT_CONFIG_PORTAIL)).toEqual(DEFAUT_CONFIG_PORTAIL);
    expect(configSecuriteSaisieSchema.parse(DEFAUT_CONFIG_SECURITE)).toEqual(DEFAUT_CONFIG_SECURITE);
    expect(configOrganismeSaisieSchema.parse(DEFAUT_CONFIG_ORGANISME)).toEqual(DEFAUT_CONFIG_ORGANISME);
    expect(configAriSaisieSchema.parse(DEFAUT_CONFIG_ARI)).toEqual(DEFAUT_CONFIG_ARI);
  });

  it('horodatage : conserve l’objet tel quel (compatible Timestamp)', () => {
    class FauxTimestamp {
      constructor(
        readonly seconds: number,
        readonly nanoseconds: number,
      ) {}
      toDate() {
        return new Date(this.seconds * 1000);
      }
    }
    const t = new FauxTimestamp(1, 0);
    expect(horodatageSchema.parse(t)).toBe(t);
    expect(horodatageSchema.safeParse(new Date()).success).toBe(false);
  });

  it('date civile validée', () => {
    expect(dateCivileSchema.safeParse('2026-02-28').success).toBe(true);
    expect(dateCivileSchema.safeParse('2026-02-30').success).toBe(false);
    expect(dateCivileSchema.safeParse('28/02/2026').success).toBe(false);
  });

  it('saisie d’un dossier minimal', () => {
    const r = dossierSaisieSchema.safeParse({
      canal: 'accueil',
      identite: { nom: 'Roy', prenom: 'Luc', langues: ['français'], interpretariat: false },
      coordonnees: {
        telephones: [{ numero: '514 555-0101', type: 'mobile', principal: true }],
        sansDomicileFixe: false,
      },
      domaines: ['social'],
      referentId: null,
    });
    expect(r.success).toBe(true);
    expect(dossierSaisieSchema.safeParse({ canal: 'accueil' }).success).toBe(false);
  });

  it('note stockée : horodatage obligatoire', () => {
    const ts = { seconds: 1, nanoseconds: 0 };
    const note = {
      auteurId: 'u1',
      auteurNom: 'A',
      date: ts,
      modalite: 'entretien',
      thematiques: ['social'],
      contenu: 'Texte',
      confidentialite: 'equipe',
      cercle: [],
      creeLe: ts,
      creePar: 'u1',
      modifieLe: ts,
      modifiePar: 'u1',
    };
    expect(noteSchema.safeParse(note).success).toBe(true);
    expect(noteSchema.safeParse({ ...note, date: new Date() }).success).toBe(false);
  });

  it('conversation Ari : fonction cohérente avec l’audience', () => {
    const base = { audience: 'beneficiaires', messages: [{ role: 'user', contenu: 'Bonjour' }] };
    expect(requeteConversationAriSchema.safeParse({ ...base, fonction: 'preparer_rdv' }).success).toBe(true);
    expect(requeteConversationAriSchema.safeParse({ ...base, fonction: 'synthese_dossier' }).success).toBe(
      false,
    );
    expect(
      requeteConversationAriSchema.safeParse({
        ...base,
        fonction: 'question_libre',
        messages: [{ role: 'assistant', contenu: 'Bonjour' }],
      }).success,
    ).toBe(false);
  });

  it('pré-demande : consentement obligatoire', () => {
    const demande = {
      identite: {
        nom: 'Roy',
        prenom: 'Luc',
        dateNaissance: '1990-01-01',
        langues: [],
        interpretariat: false,
      },
      coordonnees: { telephones: [], sansDomicileFixe: true },
      foyer: { membres: [] },
      besoins: { domaines: ['logement'], parDomaine: { logement: { besoins: ['Hébergement'] } } },
      consentement: {
        accepte: true,
        versionTexte: '1.0',
        partageEquipe: true,
        partagePartenaires: false,
        signataire: 'Luc Roy',
      },
    };
    expect(requetePreDemandeSchema.safeParse(demande).success).toBe(true);
    expect(
      requetePreDemandeSchema.safeParse({
        ...demande,
        consentement: { ...demande.consentement, accepte: false },
      }).success,
    ).toBe(false);
  });
});

describe('identifiants sûrs (S-18)', () => {
  it('refuse les identifiants qui changeraient un chemin REST ou une clé R2', async () => {
    const { idDocumentSchema, uidSchema } = await import('./schemas');
    const { cleR2Fichier } = await import('./api');
    for (const id of ['a/b', '..', '.', 'a?b', 'a#b', '%2F', 'a b', '__x__', 'a\b', '']) {
      expect(idDocumentSchema.safeParse(id).success, id).toBe(false);
      expect(uidSchema.safeParse(id).success, id).toBe(false);
    }
    for (const id of ['abc', 'pole_social', 'intervenant_U1-x', 'Zz09']) {
      expect(idDocumentSchema.safeParse(id).success, id).toBe(true);
    }
    expect(() => cleR2Fichier('d1', '../x')).toThrow();
    expect(cleR2Fichier('d1', 'doc1')).toBe('dossiers/d1/doc1');
  });
});
