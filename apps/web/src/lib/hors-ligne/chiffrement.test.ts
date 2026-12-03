// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { chiffrer, dechiffrer, genererCle } from './chiffrement';

const texte = (b: ArrayBuffer) => new TextDecoder().decode(b);
const octets = (s: string) => new TextEncoder().encode(s).buffer;

describe('chiffrement local AES-GCM', () => {
  it('chiffre puis déchiffre avec le même contexte', async () => {
    const cle = await genererCle();
    const c = await chiffrer(cle, octets('pièce justificative'), 'dossier/a/document/b');
    expect(c.iv).toHaveLength(12);
    expect(texte(c.donnees)).not.toContain('pièce');
    expect(texte(await dechiffrer(cle, c, 'dossier/a/document/b'))).toBe('pièce justificative');
  });

  it('génère une clé non extractible', async () => {
    const cle = await genererCle();
    expect(cle.extractable).toBe(false);
    await expect(crypto.subtle.exportKey('raw', cle)).rejects.toThrow();
  });

  it('utilise un IV différent à chaque chiffrement', async () => {
    const cle = await genererCle();
    const a = await chiffrer(cle, octets('x'), 'c');
    const b = await chiffrer(cle, octets('x'), 'c');
    expect(Array.from(a.iv)).not.toEqual(Array.from(b.iv));
  });

  it('rejette un contenu altéré, un autre contexte ou une autre clé', async () => {
    const cle = await genererCle();
    const c = await chiffrer(cle, octets('secret'), 'dossier/a');
    const altere = new Uint8Array(c.donnees.slice(0));
    altere[0] = (altere[0] ?? 0) ^ 0xff;
    await expect(dechiffrer(cle, { iv: c.iv, donnees: altere.buffer }, 'dossier/a')).rejects.toThrow();
    await expect(dechiffrer(cle, c, 'dossier/b')).rejects.toThrow();
    await expect(dechiffrer(await genererCle(), c, 'dossier/a')).rejects.toThrow();
  });
});
