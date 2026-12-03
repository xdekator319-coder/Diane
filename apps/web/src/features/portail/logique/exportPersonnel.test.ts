import { describe, expect, it } from 'vitest';

import { construireExportPersonnel, nettoyerPourExport, nomFichierExport } from './exportPersonnel';

describe('export des données personnelles (S-29)', () => {
  it('convertit les horodatages et retire les champs internes', () => {
    const r = nettoyerPourExport({
      numero: 'D-000001',
      recherche: ['abc'],
      cleDoublon: 'x|y|z',
      equipeIds: ['u1'],
      creeLe: { seconds: 1_700_000_000, nanoseconds: 0 },
      creePar: 'u1',
      identite: { prenom: 'Camille', langues: ['français'] },
      fichier: { taille: 10, chemin: 'dossiers/1/doc' },
      signatureDataUrl: 'data:image/png;base64,AAAA',
      vide: undefined,
    });
    expect(r).toEqual({
      numero: 'D-000001',
      creeLe: '2023-11-14T22:13:20.000Z',
      identite: { prenom: 'Camille', langues: ['français'] },
      fichier: { taille: 10 },
      signatureDataUrl: '[signature enregistrée]',
    });
  });

  it('distingue rubrique lue, illisible et module fermé', () => {
    const r = construireExportPersonnel({
      genereLe: new Date('2026-12-03T12:00:00Z'),
      organisme: 'Organisme fictif',
      compte: { prenom: 'Camille', courriel: 'camille@example.org' },
      dossier: null,
      rubriques: {
        rendezVous: { etat: 'lu', elements: [{ debut: { seconds: 0, nanoseconds: 0 }, intervenantId: 'u' }] },
        planPartage: { etat: 'sans_objet' },
        documents: { etat: 'erreur' },
        messages: { etat: 'lu', elements: [] },
        consentements: { etat: 'lu', elements: [] },
      },
    });
    expect(r['Mes rendez-vous']).toEqual([{ debut: '1970-01-01T00:00:00.000Z' }]);
    expect(r['Mon plan d’accompagnement (partie partagée)']).toMatch(/pas ouvert/);
    expect(r['Mes documents (informations, sans les fichiers)']).toMatch(/Non disponible/);
    expect(r['Mes messages']).toEqual([]);
    expect(r['Mon dossier']).toMatch(/Aucun dossier/);
    expect(JSON.parse(JSON.stringify(r))).toEqual(r);
  });

  it('nom de fichier sans donnée nominative', () => {
    expect(nomFichierExport(new Date(2026, 11, 3))).toBe('mes-donnees-2026-12-03.json');
  });
});
