import { erreurApiSchema, reponseSanteSchema } from '@diane/shared';
import { describe, expect, it } from 'vitest';

import { app } from './app';
import worker from './index';
import type { Env } from './env';

const env = { FIREBASE_PROJECT_ID: 'demo-diane', ENVIRONMENT: 'dev' } as unknown as Env;

describe('API', () => {
  it('GET /api/sante répond { ok: true }', async () => {
    const res = await app.request('/api/sante', {}, env);
    expect(res.status).toBe(200);
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(reponseSanteSchema.parse(await res.json())).toEqual({ ok: true });
  });

  it('route inconnue → 404 au format du contrat', async () => {
    const res = await app.request('/api/nexiste-pas', {}, env);
    expect(res.status).toBe(404);
    const corps = erreurApiSchema.parse(await res.json());
    expect(corps.erreur.code).toBe('introuvable');
  });

  it('expose un gestionnaire scheduled', () => {
    expect(typeof worker.scheduled).toBe('function');
  });
});
