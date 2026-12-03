import { DEFAUT_CONFIG_ORGANISME } from '@diane/shared';
import { describe, expect, it, vi } from 'vitest';

const appel = vi.fn((..._a: unknown[]) => Promise.resolve({}));
vi.mock('@/lib/api', () => ({ appelApi: (...a: unknown[]) => appel(...a) }));

import { configDepuisPublique, lireConfigPublique } from './config-publique';

const reponse = {
  portail: {
    modules: {
      autoInscription: { actif: true },
      priseRdv: { actif: false },
      depotPieces: { actif: true },
      planPartage: { actif: true },
      messagerie: { actif: false },
      ari: { actif: false },
    },
  },
  organisme: {
    nom: 'Organisme Exemple',
    telephone: '514 555-0100',
    mentionsConsentement: 'Texte',
    versionConsentement: '2.0',
  },
};

describe('configuration publique (N-07)', () => {
  it('lit la route publique sans jeton', async () => {
    await lireConfigPublique();
    expect(appel).toHaveBeenCalledWith(
      'GET',
      '/public/config',
      expect.objectContaining({ authentifie: false }),
    );
  });

  it('reprend les drapeaux et les coordonnées, garde les défauts pour le reste', () => {
    const c = configDepuisPublique(reponse);
    expect(c.portail.modules.autoInscription).toEqual({ actif: true, domaines: [], quotaMensuel: null });
    expect(c.portail.modules.priseRdv.actif).toBe(false);
    expect(c.portail.modules.messagerie.actif).toBe(false);
    expect(c.organisme.nom).toBe('Organisme Exemple');
    expect(c.organisme.telephone).toBe('514 555-0100');
    expect(c.organisme).not.toHaveProperty('courriel');
    expect(c.organisme.fuseauHoraire).toBe(DEFAUT_CONFIG_ORGANISME.fuseauHoraire);
    expect(c.organisme.versionConsentement).toBe('2.0');
  });
});
