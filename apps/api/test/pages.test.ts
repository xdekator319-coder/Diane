import { describe, expect, it } from 'vitest';

import worker from '../src/index';
import { Simulateur } from './simulateur';

const ctx = {
  waitUntil: () => undefined,
  passThroughOnException: () => undefined,
} as unknown as ExecutionContext;

const HTML =
  '<!DOCTYPE html><html><head><link rel="preload" as="script" href="/_next/a.js"/>' +
  '<link rel="stylesheet" href="/_next/a.css"/><script src="/_next/b.js" async=""></script></head>' +
  '<body><script>self.__next_f=[]</script><script nonce="ancien">x()</script></body></html>';

describe('pages de la PWA (CSP à nonce)', () => {
  it('pose un nonce sur chaque script et envoie la CSP correspondante', async () => {
    const sim = new Simulateur().installer();
    sim.pages.set('/', ['text/html; charset=utf-8', HTML]);
    const env = await sim.env();
    const res = await worker.fetch(
      new Request('https://diane.exemple.test/', {
        headers: { 'if-none-match': '"v1"', accept: 'text/html' },
      }),
      env,
      ctx,
    );
    expect(res.status).toBe(200);
    const csp = res.headers.get('content-security-policy')!;
    const nonce = /'nonce-([^']+)'/.exec(csp)![1]!;
    expect(csp).toContain("'strict-dynamic'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    const html = await res.text();
    const scripts = html.match(/<script\b[^>]*>/g)!;
    expect(scripts).toHaveLength(3);
    for (const s of scripts) expect(s).toContain(`nonce="${nonce}"`);
    expect(html).not.toContain('ancien');
    expect(html).toContain(`<link rel="preload" as="script" href="/_next/a.js" nonce="${nonce}" />`);
    expect(html).toContain('<link rel="stylesheet" href="/_next/a.css"/>');
    expect(res.headers.get('etag')).toBeNull();
    expect(res.headers.get('cache-control')).toBe('no-cache, private');
    expect(res.headers.get('strict-transport-security')).toContain('max-age=');
    expect(res.headers.get('cross-origin-opener-policy')).toBe('same-origin');
    expect(res.headers.get('referrer-policy')).toBe('no-referrer');

    const res2 = await worker.fetch(new Request('https://diane.exemple.test/'), env, ctx);
    const nonce2 = /'nonce-([^']+)'/.exec(res2.headers.get('content-security-policy')!)![1];
    expect(nonce2).not.toBe(nonce);
  });

  it('API : no-store et en-têtes de base', async () => {
    const sim = new Simulateur().installer();
    const res = await worker.fetch(new Request('https://diane.exemple.test/api/sante'), await sim.env(), ctx);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('content-security-policy')).toContain("default-src 'none'");
  });

  it('fichier non HTML : servi tel quel avec les en-têtes de base', async () => {
    const sim = new Simulateur().installer();
    sim.pages.set('/robots.txt', ['text/plain', 'User-agent: *']);
    const res = await worker.fetch(
      new Request('https://diane.exemple.test/robots.txt'),
      await sim.env(),
      ctx,
    );
    expect(await res.text()).toBe('User-agent: *');
    expect(res.headers.get('content-security-policy')).toBeNull();
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
  });
});
