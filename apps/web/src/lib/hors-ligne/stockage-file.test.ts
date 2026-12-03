// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { chiffrer, dechiffrer, genererCle } from './chiffrement';
import {
  construireElementV2,
  contexteContenu,
  dechiffrerLibelles,
  estEnEchecTransitoire,
  estFormatHistorique,
  lireLibelles,
  migrerElement,
  NOM_ILLISIBLE,
  type ElementStockeV1,
} from './stockage-file';

const octets = (s: string) => new TextEncoder().encode(s).buffer;
const texte = (b: ArrayBuffer) => new TextDecoder().decode(b);
const NOM = 'Attestation CAF - Dupont.pdf';

async function elementHistorique(cle: CryptoKey): Promise<ElementStockeV1> {
  const cible = { dossierId: 'd1', documentId: 'doc1' };
  const contenu = await chiffrer(cle, octets('contenu du fichier'), contexteContenu(cible));
  return {
    id: 'd1/doc1',
    ...cible,
    nom: NOM,
    type: 'application/pdf',
    taille: 18,
    ajouteLe: 1_700_000_000_000,
    tentatives: 2,
    erreur: 'Service indisponible.',
    bloque: false,
    iv: contenu.iv,
    donnees: contenu.donnees,
  };
}

/** Sérialise tout ce qui reste lisible en clair (hors octets chiffrés). */
function champsEnClair(element: object): string {
  return JSON.stringify(element, (_cle, valeur: unknown) =>
    valeur instanceof ArrayBuffer || ArrayBuffer.isView(valeur) ? '[octets]' : valeur,
  );
}

describe('stockage de la file : libellés chiffrés', () => {
  it('ne laisse en clair aucun libellé sensible (nom, erreur)', async () => {
    const cle = await genererCle();
    const ancien = await elementHistorique(cle);
    const v2 = await construireElementV2(cle, ancien, { nom: NOM, erreur: 'Échec pour Dupont' }, ancien);
    const clair = champsEnClair(v2);
    expect(clair).not.toContain('Dupont');
    expect(clair).not.toContain('Attestation');
    expect(v2).not.toHaveProperty('nom');
    expect(v2).not.toHaveProperty('erreur');
    expect(Object.keys(v2).sort()).toEqual(
      [
        'ajouteLe',
        'bloque',
        'documentId',
        'donnees',
        'dossierId',
        'id',
        'iv',
        'libelles',
        'taille',
        'tentatives',
        'type',
        'v',
      ].sort(),
    );
    expect(texte(v2.libelles.donnees)).not.toContain('Dupont');
    expect(await dechiffrerLibelles(cle, v2)).toEqual({ nom: NOM, erreur: 'Échec pour Dupont' });
  });

  it('lie les libellés à leur élément (un bloc déplacé est rejeté)', async () => {
    const cle = await genererCle();
    const ancien = await elementHistorique(cle);
    const v2 = await construireElementV2(cle, ancien, { nom: NOM, erreur: null }, ancien);
    const deplace = { ...v2, documentId: 'autre' };
    await expect(dechiffrerLibelles(cle, deplace)).rejects.toThrow();
    // Le bloc de libellés ne peut pas non plus servir de contenu.
    await expect(dechiffrer(cle, v2.libelles, contexteContenu(v2))).rejects.toThrow();
  });
});

describe('stockage de la file : migration de l’ancien format', () => {
  it('reconnaît le format historique', async () => {
    const cle = await genererCle();
    const ancien = await elementHistorique(cle);
    expect(estFormatHistorique(ancien)).toBe(true);
    expect(estFormatHistorique(await migrerElement(cle, ancien))).toBe(false);
  });

  it('migre sans perte : libellés, champs techniques et contenu', async () => {
    const cle = await genererCle();
    const ancien = await elementHistorique(cle);
    const migre = await migrerElement(cle, ancien);
    expect(migre.v).toBe(2);
    expect(champsEnClair(migre)).not.toContain('Dupont');
    expect(await lireLibelles(cle, migre)).toEqual({ nom: NOM, erreur: 'Service indisponible.' });
    expect(await lireLibelles(cle, ancien)).toEqual({ nom: NOM, erreur: 'Service indisponible.' });
    const { nom: _n, erreur: _e, iv: _i, donnees: _d, ...techniquesAvant } = ancien;
    const { v: _v, libelles: _l, iv: _i2, donnees: _d2, ...techniquesApres } = migre;
    expect(techniquesApres).toEqual(techniquesAvant);
    // Le contenu n'est pas rechiffré : mêmes octets, toujours lisible.
    expect(migre.donnees).toBe(ancien.donnees);
    expect(texte(await dechiffrer(cle, migre, contexteContenu(migre)))).toBe('contenu du fichier');
  });

  it('donne un libellé générique si la clé a changé', async () => {
    const cle = await genererCle();
    const migre = await migrerElement(cle, await elementHistorique(cle));
    const libelles = await lireLibelles(await genererCle(), migre);
    expect(libelles.nom).toBe(NOM_ILLISIBLE);
    expect(libelles.erreur).toMatch(/illisible/);
  });
});

describe('estEnEchecTransitoire', () => {
  it('vrai seulement pour un élément déjà tenté et non bloqué', () => {
    expect(estEnEchecTransitoire({ tentatives: 1, bloque: false })).toBe(true);
    expect(estEnEchecTransitoire({ tentatives: 0, bloque: false })).toBe(false);
    expect(estEnEchecTransitoire({ tentatives: 3, bloque: true })).toBe(false);
  });
});
