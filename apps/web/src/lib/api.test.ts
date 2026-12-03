import { describe, expect, it } from 'vitest';

import { ErreurApi, erreurDepuisReponse, nomDepuisContentDisposition } from './api';

describe('api', () => {
  it('lit une erreur au format du contrat', () => {
    const e = erreurDepuisReponse(403, { erreur: { code: 'acces_refuse', message: 'Accès refusé.' } });
    expect(e).toBeInstanceOf(ErreurApi);
    expect(e.code).toBe('acces_refuse');
    expect(e.message).toBe('Accès refusé.');
    expect(e.statut).toBe(403);
    expect(e.transitoire).toBe(false);
  });

  it('déduit le code du statut HTTP si le corps est inattendu', () => {
    expect(erreurDepuisReponse(401, '<html>').code).toBe('non_authentifie');
    expect(erreurDepuisReponse(413, null).code).toBe('fichier_trop_volumineux');
    const indisponible = erreurDepuisReponse(503, {});
    expect(indisponible.code).toBe('service_indisponible');
    expect(indisponible.transitoire).toBe(true);
    expect(indisponible.message.length).toBeGreaterThan(0);
  });

  it('donne un message français aux erreurs client', () => {
    expect(new ErreurApi('hors_ligne').message).toMatch(/hors-ligne/);
  });

  it('extrait le nom de fichier de Content-Disposition', () => {
    expect(nomDepuisContentDisposition('attachment; filename="releve.pdf"')).toBe('releve.pdf');
    expect(nomDepuisContentDisposition("attachment; filename*=UTF-8''pi%C3%A8ce%20d%27identit%C3%A9.pdf")).toBe(
      'pièce d\'identité.pdf',
    );
    expect(nomDepuisContentDisposition(null)).toBeNull();
  });
});
