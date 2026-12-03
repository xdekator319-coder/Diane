import { describe, expect, it } from 'vitest';

import { lienPortail } from './portail';

describe('notifications du portail', () => {
  it('n’ouvre que des liens internes au portail', () => {
    expect(lienPortail('/portail/messages/')).toBe('/portail/messages/');
    expect(lienPortail('/portail')).toBe('/portail');
    expect(lienPortail('/dossiers/fiche/?id=x')).toBeNull();
    expect(lienPortail('/portailx/')).toBeNull();
    expect(lienPortail('//exemple.org/portail/')).toBeNull();
    expect(lienPortail('https://exemple.org/portail/')).toBeNull();
    expect(lienPortail(undefined)).toBeNull();
  });
});
