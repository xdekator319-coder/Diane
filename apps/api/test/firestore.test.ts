import { describe, expect, it } from 'vitest';

import {
  ajouterAuTableau,
  cheminChamp,
  decoderValeur,
  encoderValeur,
  ErreurFirestore,
  Firestore,
  HEURE_SERVEUR,
  HorodatageFs,
  incrementer,
  SUPPRIMER,
  versJson,
} from '../src/lib/firestore';
import { JETON_SERVEUR, PROJET, Simulateur } from './simulateur';

describe('encodage / décodage des valeurs Firestore', () => {
  it('types scalaires', () => {
    expect(encoderValeur(null)).toEqual({ nullValue: null });
    expect(encoderValeur(undefined)).toEqual({ nullValue: null });
    expect(encoderValeur(true)).toEqual({ booleanValue: true });
    expect(encoderValeur(42)).toEqual({ integerValue: '42' });
    expect(encoderValeur(-3.5)).toEqual({ doubleValue: -3.5 });
    expect(encoderValeur(Number.NaN)).toEqual({ doubleValue: 'NaN' });
    expect(encoderValeur(Number.POSITIVE_INFINITY)).toEqual({ doubleValue: 'Infinity' });
    expect(encoderValeur(2n ** 60n)).toEqual({ integerValue: '1152921504606846976' });
    expect(encoderValeur('é')).toEqual({ stringValue: 'é' });
    expect(encoderValeur(new Uint8Array([1, 2, 255]))).toEqual({ bytesValue: 'AQL/' });
    expect(encoderValeur(new Date('2026-03-01T12:00:00.123Z'))).toEqual({
      timestampValue: '2026-03-01T12:00:00.123000000Z',
    });
  });

  it('structures imbriquées (aller-retour)', () => {
    const v = { a: [1, 'x', { b: null, c: [true] }], d: { e: 1.25 }, vide: [], absent: undefined };
    const enc = encoderValeur(v);
    expect(enc).toEqual({
      mapValue: {
        fields: {
          a: {
            arrayValue: {
              values: [
                { integerValue: '1' },
                { stringValue: 'x' },
                {
                  mapValue: {
                    fields: {
                      b: { nullValue: null },
                      c: { arrayValue: { values: [{ booleanValue: true }] } },
                    },
                  },
                },
              ],
            },
          },
          d: { mapValue: { fields: { e: { doubleValue: 1.25 } } } },
          vide: { arrayValue: { values: [] } },
        },
      },
    });
    const { absent: _absent, ...sansAbsent } = v;
    expect(decoderValeur(enc)).toEqual(sansAbsent);
  });

  it('horodatages à la nanoseconde, références, points géographiques', () => {
    const h = decoderValeur({ timestampValue: '2026-01-02T03:04:05.123456789Z' }) as HorodatageFs;
    expect(h).toBeInstanceOf(HorodatageFs);
    expect(h.nanoseconds).toBe(123456789);
    expect(h.toISOString()).toBe('2026-01-02T03:04:05.123456789Z');
    expect(h.toMillis()).toBe(Date.parse('2026-01-02T03:04:05.123Z'));
    expect(versJson({ h })).toEqual({ h: '2026-01-02T03:04:05.123Z' });
    expect(encoderValeur(h)).toEqual({ timestampValue: '2026-01-02T03:04:05.123456789Z' });
    expect(decoderValeur({ timestampValue: '2026-01-02T03:04:05Z' })).toEqual(
      new HorodatageFs(1767323045, 0),
    );
    expect(decoderValeur({ referenceValue: 'projects/p/databases/(default)/documents/a/b' })).toBe(
      'projects/p/databases/(default)/documents/a/b',
    );
    expect(decoderValeur({ geoPointValue: { latitude: 45.5, longitude: -73.6 } })).toEqual({
      latitude: 45.5,
      longitude: -73.6,
    });
    expect(decoderValeur({ integerValue: '-7' })).toBe(-7);
    expect(decoderValeur({ doubleValue: 'NaN' })).toBeNaN();
  });

  it('refuse une valeur spéciale à un emplacement interdit', () => {
    expect(() => encoderValeur(HEURE_SERVEUR)).toThrow();
  });

  it('échappement des chemins de champs', () => {
    expect(cheminChamp(['a', 'b_c'])).toBe('a.b_c');
    expect(cheminChamp(['a-b', '1x', 'é'])).toBe('`a-b`.`1x`.`é`');
    expect(cheminChamp(['a`b'])).toBe('`a\\`b`');
  });
});

describe('écritures REST', () => {
  const fs = new Firestore({ projectId: PROJET, jeton: () => 'x' });
  const nom = (c: string): string => `projects/${PROJET}/databases/(default)/documents/${c}`;

  it('modifier : masque, valeurs imbriquées, suppression, transformations, précondition par défaut', () => {
    const w = fs.ecritureRest({
      type: 'modifier',
      chemin: 'dossiers/d1',
      champs: {
        'consentement.statut': 'expire',
        note: SUPPRIMER,
        majLe: HEURE_SERVEUR,
        compte: incrementer(2),
        'rappels.envoyes': ajouterAuTableau(24),
      },
    });
    expect(w).toEqual({
      update: {
        name: nom('dossiers/d1'),
        fields: { consentement: { mapValue: { fields: { statut: { stringValue: 'expire' } } } } },
      },
      updateMask: { fieldPaths: ['consentement.statut', 'note'] },
      updateTransforms: [
        { fieldPath: 'majLe', setToServerValue: 'REQUEST_TIME' },
        { fieldPath: 'compte', increment: { integerValue: '2' } },
        { fieldPath: 'rappels.envoyes', appendMissingElements: { values: [{ integerValue: '24' }] } },
      ],
      currentDocument: { exists: true },
    });
  });

  it('créer : exists=false ; transformations imbriquées extraites', () => {
    const w = fs.ecritureRest({
      type: 'creer',
      chemin: 'a/b',
      donnees: { x: 1, m: { quand: HEURE_SERVEUR } },
    });
    expect(w).toEqual({
      update: { name: nom('a/b'), fields: { x: { integerValue: '1' }, m: { mapValue: { fields: {} } } } },
      updateTransforms: [{ fieldPath: 'm.quand', setToServerValue: 'REQUEST_TIME' }],
      currentDocument: { exists: false },
    });
  });

  it('supprimer avec précondition d’horodatage', () => {
    expect(
      fs.ecritureRest({ type: 'supprimer', chemin: 'a/b', precondition: { majLe: '2026-01-01T00:00:00Z' } }),
    ).toEqual({ delete: nom('a/b'), currentDocument: { updateTime: '2026-01-01T00:00:00Z' } });
  });
});

describe('client Firestore sur le simulateur', () => {
  it('lecture, requête filtrée, commit et transaction (réessai sur contention)', async () => {
    const sim = new Simulateur().installer();
    const fs = new Firestore({ projectId: PROJET, jeton: () => JETON_SERVEUR });
    await fs.ecrireLot([
      { type: 'creer', chemin: 'c/a', donnees: { n: 1, t: ['x'] } },
      { type: 'creer', chemin: 'c/b', donnees: { n: 5, t: ['y'] } },
    ]);
    expect(await fs.lire('c/inexistant')).toBeNull();
    const r = await fs.requete({ collection: 'c', filtres: [['n', '>', 2]], champs: ['n'] });
    expect(r.map((d) => [d.id, d.donnees])).toEqual([['b', { n: 5 }]]);
    await expect(fs.ecrireLot([{ type: 'creer', chemin: 'c/a', donnees: {} }])).rejects.toSatisfy(
      (e) => e instanceof ErreurFirestore && e.estConflit,
    );

    let tentatives = 0;
    const res = await fs.transaction(async (tx) => {
      tentatives++;
      const d = await tx.lire<{ n: number }>('c/a');
      if (tentatives === 1) sim.poser('c/a', { n: 100, t: [] }); // écriture concurrente
      tx.ecrire({ type: 'modifier', chemin: 'c/a', champs: { n: d!.donnees.n + 1 } });
      return d!.donnees.n;
    });
    expect(tentatives).toBe(2);
    expect(res).toBe(100);
    expect(sim.lire('c/a')).toEqual({ n: 101, t: [] });
  });

  it('lecture transactionnelle par batchGet (jamais de GET ?transaction=, qui bloque l’émulateur)', async () => {
    const sim = new Simulateur().installer();
    const fs = new Firestore({ projectId: PROJET, jeton: () => JETON_SERVEUR });
    await fs.ecrireLot([{ type: 'creer', chemin: 'c/a', donnees: { n: 1 } }]);
    const fetchSimule = globalThis.fetch;
    const appels: string[] = [];
    globalThis.fetch = ((entree: RequestInfo | URL, init?: RequestInit) => {
      const url = entree instanceof Request ? entree.url : String(entree);
      appels.push(`${init?.method ?? (entree instanceof Request ? entree.method : 'GET')} ${url}`);
      return fetchSimule(entree, init);
    }) as typeof fetch;
    try {
      const lus = await fs.transaction(async (tx) => [await tx.lire('c/a'), await tx.lire('c/absent')]);
      expect(lus[0]?.donnees).toEqual({ n: 1 });
      expect(lus[0]?.chemin).toBe('c/a');
      expect(lus[1]).toBeNull();
    } finally {
      globalThis.fetch = fetchSimule;
    }
    expect(appels.some((a) => a.includes('transaction='))).toBe(false);
    expect(appels.filter((a) => a.includes(':batchGet'))).toHaveLength(2);
    expect(sim.lire('c/a')).toEqual({ n: 1 });
  });
});
