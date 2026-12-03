import { describe, expect, it } from 'vitest';

import { lienTelephone } from './telephone';

describe('lienTelephone (Q-33)', () => {
  it('compose le poste après une pause au lieu de le coller au numéro', () => {
    expect(lienTelephone('514 555-1234 poste 22')).toBe('tel:5145551234,22');
    expect(lienTelephone('+1 (514) 555-1234 ext. 7')).toBe('tel:+15145551234,7');
    expect(lienTelephone('514-555-1234 #301')).toBe('tel:5145551234,301');
  });
  it('numéro simple ; trop court → pas de lien', () => {
    expect(lienTelephone('514 555-1234')).toBe('tel:5145551234');
    expect(lienTelephone('123')).toBeNull();
  });
});
