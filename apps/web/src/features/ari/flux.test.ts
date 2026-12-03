/**
 * Lecture du flux SSE d'Ari et préparation de l'historique (fonctions pures).
 */
import { LIMITES_ARI, type EvenementAri, type MessageAri } from '@diane/shared';
import { describe, expect, it } from 'vitest';

import { analyserEvenementAri, lireEvenementsAri, preparerHistorique } from './flux';

function flux(texte: string, taille: number): ReadableStream<Uint8Array> {
  const octets = new TextEncoder().encode(texte);
  let pos = 0;
  return new ReadableStream({
    pull(c) {
      if (pos >= octets.length) return c.close();
      c.enqueue(octets.slice(pos, pos + taille));
      pos += taille;
    },
  });
}

async function tous(f: ReadableStream<Uint8Array>): Promise<EvenementAri[]> {
  const res: EvenementAri[] = [];
  for await (const e of lireEvenementsAri(f)) res.push(e);
  return res;
}

const SSE =
  'data: {"type":"detresse"}\n\n' +
  'data: {"type":"texte","contenu":"Bonjour é"}\n\n' +
  ': commentaire\n\n' +
  'data: {"type":"inconnu"}\n\n' +
  'data: pas du json\n\n' +
  'data: {"type":"texte","contenu":" à vous"}\r\n\r\n' +
  'data: {"type":"fin","quotaRestant":4}\n\n';

describe('lireEvenementsAri', () => {
  it.each([1, 3, 7, 1000])(
    'fragments de %i octet(s), y compris au milieu d’un caractère accentué',
    async (taille) => {
      expect(await tous(flux(SSE, taille))).toEqual([
        { type: 'detresse' },
        { type: 'texte', contenu: 'Bonjour é' },
        { type: 'texte', contenu: ' à vous' },
        { type: 'fin', quotaRestant: 4 },
      ]);
    },
  );

  it('dernier événement sans ligne vide finale', async () => {
    expect(await tous(flux('data: {"type":"fin"}', 4))).toEqual([{ type: 'fin' }]);
  });

  it('analyserEvenementAri rejette les événements hors contrat', () => {
    expect(analyserEvenementAri('{"type":"erreur","code":"quota_depasse","message":"x"}')).toEqual({
      type: 'erreur',
      code: 'quota_depasse',
      message: 'x',
    });
    expect(analyserEvenementAri('{"type":"erreur","code":"inexistant","message":"x"}')).toBeNull();
    expect(analyserEvenementAri('{')).toBeNull();
  });
});

describe('preparerHistorique', () => {
  const m = (role: MessageAri['role'], contenu: string): MessageAri => ({ role, contenu });

  it('respecte le nombre maximal de messages et commence par l’utilisateur', () => {
    const h = Array.from({ length: 30 }, (_, i) => m(i % 2 === 0 ? 'user' : 'assistant', `m${i}`));
    h.push(m('user', 'dernier'));
    const r = preparerHistorique(h);
    expect(r.length).toBeLessThanOrEqual(LIMITES_ARI.messagesMax);
    expect(r[0]!.role).toBe('user');
    expect(r.at(-1)).toEqual(m('user', 'dernier'));
  });

  it('respecte la taille totale et retire les messages vides', () => {
    const h = [
      m('user', 'a'.repeat(8000)),
      m('assistant', ''),
      m('assistant', 'b'.repeat(8000)),
      m('user', 'c'.repeat(8000)),
      m('assistant', 'd'.repeat(8000)),
      m('user', 'fin'),
    ];
    const r = preparerHistorique(h);
    expect(r.reduce((n, x) => n + x.contenu.length, 0)).toBeLessThanOrEqual(
      LIMITES_ARI.caracteresMessagesMax,
    );
    expect(r.every((x) => x.contenu.length > 0)).toBe(true);
    expect(r.at(-1)!.contenu).toBe('fin');
  });
});
