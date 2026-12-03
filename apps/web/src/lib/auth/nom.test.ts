import { describe, expect, it } from 'vitest';

import { nomCompletProfil } from './nom';

describe('nomCompletProfil (S-17, nomComplet() des règles)', () => {
  it('« prénom nom » exact, sans trim', () => {
    expect(nomCompletProfil({ prenom: 'Alex', nom: 'Exemple' })).toBe('Alex Exemple');
    expect(nomCompletProfil({ prenom: '', nom: 'Exemple' })).toBe(' Exemple');
    expect(nomCompletProfil({ prenom: 'Alex ', nom: 'Exemple' })).toBe('Alex  Exemple');
    expect(nomCompletProfil({ prenom: 'Alex' })).toBe('Alex ');
    expect(nomCompletProfil(null)).toBe('');
  });

  it('tronqué à 200 caractères (points de code)', () => {
    const long = nomCompletProfil({ prenom: 'a'.repeat(150), nom: 'b'.repeat(150) });
    expect(long).toHaveLength(200);
    expect(long).toBe(`${'a'.repeat(150)} ${'b'.repeat(49)}`);
    const emoji = nomCompletProfil({ prenom: '😀'.repeat(150), nom: 'x'.repeat(100) });
    expect(Array.from(emoji)).toHaveLength(200);
  });
});
