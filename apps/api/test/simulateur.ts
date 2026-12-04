/**
 * Simulateur des services Google utilisés par l'API (tests uniquement, aucun accès réseau) :
 * OAuth 2.0 (jeton du compte de service), JWKS securetoken, Firestore REST v1 en mémoire (GET, batchGet,
 * runQuery, commit avec masques/transformations/préconditions, batchWrite, transactions optimistes),
 * Identity Toolkit (comptes), Resend, ainsi qu'un faux bucket R2 et un faux binding ASSETS.
 *
 * Toutes les données sont fictives.
 */
import { decodeJwt, exportJWK, exportPKCS8, generateKeyPair, SignJWT, type JWK } from 'jose';
import { vi } from 'vitest';

import type { Env } from '../src/env';
import { viderCacheConfigPublique } from '../src/lib/config';
import { viderCacheGoogle } from '../src/lib/google';
import { viderLimitesMemoire } from '../src/lib/limites';
import { decoderValeur, encoderValeur, HorodatageFs, type ValeurFs } from '../src/lib/firestore';

export const PROJET = 'demo-diane';
export const JETON_SERVEUR = 'jeton-acces-serveur-test';
export const RACINE = `projects/${PROJET}/databases/(default)/documents`;
const URL_FIRESTORE = `https://firestore.googleapis.com/v1/`;
const URL_IDENTITE = `https://identitytoolkit.googleapis.com/v1/projects/${PROJET}/accounts`;
const URL_JWKS = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

// ---------------------------------------------------------------------------
// Clés (générées une fois par fichier de test)
// ---------------------------------------------------------------------------

interface Cles {
  pemCompteService: string;
  signature: CryptoKey;
  jwkPublique: JWK;
  /** Clé étrangère (signature invalide). */
  autre: CryptoKey;
}

let clesPromesse: Promise<Cles> | null = null;
export function cles(): Promise<Cles> {
  clesPromesse ??= (async () => {
    const sa = await generateKeyPair('RS256', { extractable: true });
    const id = await generateKeyPair('RS256', { extractable: true });
    const autre = await generateKeyPair('RS256', { extractable: true });
    const jwk = await exportJWK(id.publicKey);
    return {
      pemCompteService: await exportPKCS8(sa.privateKey),
      signature: id.privateKey,
      jwkPublique: { ...jwk, kid: 'cle-test', alg: 'RS256', use: 'sig' },
      autre: autre.privateKey,
    };
  })();
  return clesPromesse;
}

export interface OptionsJeton {
  uid: string;
  role?: string | null;
  totp?: boolean;
  courriel?: string;
  audience?: string;
  emetteur?: string;
  expireDans?: number;
  cleEtrangere?: boolean;
  /** Claim `email_verified` (défaut : vrai ; `null` : claim absent). */
  courrielVerifie?: boolean | null;
  /** Décalage (s) de `auth_time` par rapport à maintenant (défaut −60). */
  authTimeDecalage?: number;
}

/** Jeton d'identité Firebase signé par la clé de test (publiée dans le faux JWKS). */
export async function jetonId(o: OptionsJeton): Promise<string> {
  const k = await cles();
  const maintenant = Math.floor(Date.now() / 1000);
  return new SignJWT({
    ...(o.role === null ? {} : { role: o.role ?? 'beneficiaire' }),
    email: o.courriel ?? `${o.uid}@exemple.test`,
    auth_time: maintenant + (o.authTimeDecalage ?? -60),
    ...(o.courrielVerifie === null ? {} : { email_verified: o.courrielVerifie ?? true }),
    firebase: {
      sign_in_provider: 'password',
      ...(o.totp ? { sign_in_second_factor: 'totp' } : {}),
    },
  })
    .setProtectedHeader({ alg: 'RS256', kid: 'cle-test', typ: 'JWT' })
    .setIssuer(o.emetteur ?? `https://securetoken.google.com/${PROJET}`)
    .setAudience(o.audience ?? PROJET)
    .setSubject(o.uid)
    .setIssuedAt(maintenant - 60)
    .setExpirationTime(maintenant + (o.expireDans ?? 3600))
    .sign(o.cleEtrangere ? k.autre : k.signature);
}

// ---------------------------------------------------------------------------
// Utilitaires Firestore
// ---------------------------------------------------------------------------

type Champs = Record<string, ValeurFs>;

interface DocStocke {
  fields: Champs;
  createTime: string;
  updateTime: string;
}

let compteurHorloge = 0;
/** Horodatage RFC 3339 strictement croissant (nanosecondes = compteur). */
function horodatage(): string {
  compteurHorloge = (compteurHorloge + 1) % 1_000_000;
  return new Date()
    .toISOString()
    .replace(/\.(\d{3})Z$/, (_m, ms: string) => `.${ms}${String(compteurHorloge).padStart(6, '0')}Z`);
}

function segmentsChamp(chemin: string): string[] {
  const res: string[] = [];
  let courant = '';
  let dansAccents = false;
  for (let i = 0; i < chemin.length; i++) {
    const ch = chemin[i]!;
    if (ch === '`') dansAccents = !dansAccents;
    else if (ch === '\\' && dansAccents) courant += chemin[++i] ?? '';
    else if (ch === '.' && !dansAccents) {
      res.push(courant);
      courant = '';
    } else courant += ch;
  }
  res.push(courant);
  return res;
}

function valeurChamp(fields: Champs, segs: string[]): ValeurFs | undefined {
  let cur: ValeurFs | undefined = { mapValue: { fields } };
  for (const s of segs) {
    if (!cur || !('mapValue' in cur)) return undefined;
    cur = cur.mapValue.fields?.[s];
  }
  return cur;
}

function definirChamp(fields: Champs, segs: string[], v: ValeurFs | undefined): void {
  let niveau = fields;
  for (let i = 0; i < segs.length - 1; i++) {
    const s = segs[i]!;
    const e = niveau[s];
    if (!e || !('mapValue' in e)) {
      if (v === undefined) return;
      niveau[s] = { mapValue: { fields: {} } };
    }
    const m = niveau[s] as { mapValue: { fields?: Champs } };
    m.mapValue.fields ??= {};
    niveau = m.mapValue.fields;
  }
  const dernier = segs[segs.length - 1]!;
  if (v === undefined) delete niveau[dernier];
  else niveau[dernier] = v;
}

function normaliser(v: unknown): unknown {
  if (v instanceof HorodatageFs) return v.toMillis() + (v.nanoseconds % 1e6) / 1e6;
  if (Array.isArray(v)) return v.map(normaliser);
  if (v && typeof v === 'object' && !(v instanceof Uint8Array)) {
    return Object.fromEntries(
      Object.entries(v)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, x]) => [k, normaliser(x)]),
    );
  }
  return v;
}

const egal = (a: unknown, b: unknown): boolean =>
  JSON.stringify(normaliser(a)) === JSON.stringify(normaliser(b));

function comparer(a: unknown, b: unknown): number | null {
  const x = normaliser(a);
  const y = normaliser(b);
  if (typeof x !== typeof y || (typeof x !== 'number' && typeof x !== 'string' && typeof x !== 'boolean')) {
    return null;
  }
  return x < (y as typeof x) ? -1 : x > (y as typeof x) ? 1 : 0;
}

interface ErreurRest {
  http: number;
  statut: string;
  message: string;
}
const erreur = (http: number, statut: string, message = statut): ErreurRest => ({ http, statut, message });

function repErreur(e: ErreurRest): Response {
  return Response.json({ error: { code: e.http, status: e.statut, message: e.message } }, { status: e.http });
}

// ---------------------------------------------------------------------------
// R2 et ASSETS
// ---------------------------------------------------------------------------

export class R2Faux {
  readonly objets = new Map<
    string,
    { octets: Uint8Array; httpMetadata?: unknown; customMetadata?: Record<string, string> }
  >();

  async put(
    cle: string,
    valeur: ArrayBuffer | Uint8Array | string,
    o: { httpMetadata?: unknown; customMetadata?: Record<string, string> } = {},
  ): Promise<{ key: string }> {
    const octets =
      typeof valeur === 'string'
        ? new TextEncoder().encode(valeur)
        : valeur instanceof Uint8Array
          ? new Uint8Array(valeur)
          : new Uint8Array(valeur);
    this.objets.set(cle, { octets, httpMetadata: o.httpMetadata, customMetadata: o.customMetadata });
    return { key: cle };
  }

  async get(cle: string): Promise<{
    body: ReadableStream;
    size: number;
    httpMetadata?: unknown;
    customMetadata?: Record<string, string>;
    arrayBuffer(): Promise<ArrayBuffer>;
  } | null> {
    const o = this.objets.get(cle);
    if (!o) return null;
    return {
      body: new Response(o.octets).body!,
      size: o.octets.byteLength,
      httpMetadata: o.httpMetadata,
      customMetadata: o.customMetadata,
      arrayBuffer: async () => o.octets.slice().buffer,
    };
  }

  async delete(cles: string | string[]): Promise<void> {
    for (const c of Array.isArray(cles) ? cles : [cles]) this.objets.delete(c);
  }

  async list(o: { prefix?: string; limit?: number } = {}): Promise<{
    objects: { key: string; size: number }[];
    truncated: boolean;
    delimitedPrefixes: string[];
  }> {
    const objets = [...this.objets.entries()]
      .filter(([k]) => k.startsWith(o.prefix ?? ''))
      .slice(0, o.limit ?? 1000)
      .map(([key, v]) => ({ key, size: v.octets.byteLength }));
    return { objects: objets, truncated: false, delimitedPrefixes: [] };
  }
}

// ---------------------------------------------------------------------------
// Simulateur
// ---------------------------------------------------------------------------

export interface CompteFaux {
  localId: string;
  email: string;
  emailVerified: boolean;
  disabled: boolean;
  customAttributes?: string;
  mfaInfo: unknown[];
  displayName?: string;
  validSince?: string;
  /** Nombre de changements de mot de passe par l'API d'administration (la valeur n'est pas conservée). */
  motsDePasseModifies?: number;
}

export interface Appel {
  url: string;
  methode: string;
  corps: unknown;
}

export class Simulateur {
  readonly docs = new Map<string, DocStocke>();
  readonly comptes = new Map<string, CompteFaux>();
  readonly transactions = new Map<string, Map<string, string | null>>();
  readonly appels: Appel[] = [];
  readonly courriels: Record<string, unknown>[] = [];
  readonly r2 = new R2Faux();
  /** Règles de lecture simulées pour les requêtes portant un jeton d'identité (GET de document). */
  regleLecture: (uid: string, chemin: string) => boolean = () => false;
  /** Pages statiques servies par ASSETS (chemin → [type, contenu]). */
  readonly pages = new Map<string, [string, string]>();
  private nTx = 0;
  /** Clés `Idempotency-Key` déjà reçues par le faux Resend. */
  readonly clesIdempotence = new Set<string>();
  /** Le faux Resend répond en erreur (tests de reprise). */
  courrielEnEchec = false;
  /** Le changement de mot de passe (accounts:update) échoue (tests N-01). */
  motDePasseEnEchec = false;
  /** L'envoi du lien de (ré)initialisation (accounts:sendOobCode) échoue (tests N-01). */
  lienEnEchec = false;
  /** La suppression d'un compte (accounts:delete) échoue (tests R-03, R-08). */
  suppressionEnEchec = false;
  /** Courriels de (ré)initialisation du mot de passe « envoyés » par Firebase (adresses). */
  readonly liensEnvoyes: string[] = [];
  /** Nombre de runAggregationQuery reçues (Q-01). */
  agregations = 0;
  private nUid = 0;

  /** Installe le faux `fetch` global. */
  installer(): this {
    viderCacheGoogle();
    viderLimitesMemoire();
    viderCacheConfigPublique();
    vi.stubGlobal('fetch', (entree: RequestInfo | URL, init?: RequestInit) =>
      this.traiter(new Request(entree, init)),
    );
    return this;
  }

  env(supplement: Partial<Env> = {}): Promise<Env> {
    return cles().then(
      (k) =>
        ({
          FIREBASE_PROJECT_ID: PROJET,
          ENVIRONMENT: 'production',
          FIREBASE_SERVICE_ACCOUNT: JSON.stringify({
            type: 'service_account',
            client_email: 'compte-de-test@exemple.invalid',
            private_key: k.pemCompteService,
          }),
          DOCUMENTS: this.r2 as unknown as R2Bucket,
          ASSETS: {
            fetch: async (r: Request) => {
              const p = this.pages.get(new URL(r.url).pathname);
              if (!p)
                return new Response('introuvable', {
                  status: 404,
                  headers: { 'content-type': 'text/plain' },
                });
              return new Response(p[1], { headers: { 'content-type': p[0], etag: '"v1"' } });
            },
          } as unknown as Fetcher,
          AI: {} as Ai,
          ...supplement,
        }) as Env,
    );
  }

  // --- Données ---------------------------------------------------------------

  poser(chemin: string, donnees: Record<string, unknown>): void {
    const v = encoderValeur(donnees) as { mapValue: { fields?: Champs } };
    const t = horodatage();
    this.docs.set(chemin, {
      fields: v.mapValue.fields ?? {},
      createTime: this.docs.get(chemin)?.createTime ?? t,
      updateTime: t,
    });
  }

  lire(chemin: string): Record<string, unknown> | null {
    const d = this.docs.get(chemin);
    return d ? (decoderValeur({ mapValue: { fields: d.fields } }) as Record<string, unknown>) : null;
  }

  /** Chemins des documents d'une collection (enfants directs de `prefixe`). */
  collection(prefixe: string): string[] {
    const n = prefixe.split('/').length + 1;
    return [...this.docs.keys()].filter((c) => c.startsWith(`${prefixe}/`) && c.split('/').length === n);
  }

  /** Crée un compte d'authentification et un profil `utilisateurs/{uid}`. */
  utilisateur(uid: string, profil: Record<string, unknown>, compte: Partial<CompteFaux> = {}): void {
    const courriel = (profil.courriel as string | undefined) ?? `${uid}@exemple.test`;
    this.poser(`utilisateurs/${uid}`, { courriel, nom: 'Test', prenom: 'Fictif', actif: true, ...profil });
    this.comptes.set(uid, {
      localId: uid,
      email: courriel,
      emailVerified: true,
      disabled: false,
      customAttributes: JSON.stringify({ role: profil.role }),
      mfaInfo: [],
      ...compte,
    });
  }

  appelsVers(fragment: string): Appel[] {
    return this.appels.filter((a) => a.url.includes(fragment));
  }

  // --- Routage ----------------------------------------------------------------

  async traiter(req: Request): Promise<Response> {
    const url = req.url;
    const texte = req.method === 'GET' ? '' : await req.text();
    let corps: unknown = texte;
    try {
      corps = texte ? JSON.parse(texte) : undefined;
    } catch {
      /* formulaire */
    }
    this.appels.push({ url, methode: req.method, corps });

    if (url === 'https://oauth2.googleapis.com/token') {
      return Response.json({ access_token: JETON_SERVEUR, expires_in: 3600, token_type: 'Bearer' });
    }
    if (url === URL_JWKS) return Response.json({ keys: [(await cles()).jwkPublique] });
    if (url === 'https://api.resend.com/emails') {
      // Idempotence Resend simulée : même clé ⇒ envoi non répété.
      if (this.courrielEnEchec) return Response.json({ name: 'application_error' }, { status: 500 });
      const cle = req.headers.get('idempotency-key');
      if (cle && this.clesIdempotence.has(cle)) return Response.json({ id: 'courriel-deja-envoye' });
      if (cle) this.clesIdempotence.add(cle);
      this.courriels.push({ ...(corps as Record<string, unknown>), ...(cle ? { cleIdempotence: cle } : {}) });
      return Response.json({ id: `courriel-${this.courriels.length}` });
    }
    if (url.startsWith(URL_IDENTITE)) {
      if (req.headers.get('authorization') !== `Bearer ${JETON_SERVEUR}`) {
        return Response.json({ error: { message: 'PERMISSION_DENIED' } }, { status: 403 });
      }
      return this.identite(url.slice(URL_IDENTITE.length), (corps ?? {}) as Record<string, unknown>);
    }
    if (url.startsWith(URL_FIRESTORE)) {
      return this.firestore(req, url.slice(URL_FIRESTORE.length), corps as Record<string, unknown>);
    }
    throw new Error(`Appel réseau inattendu dans un test : ${req.method} ${url}`);
  }

  // --- Identity Toolkit ---------------------------------------------------------

  private identite(op: string, c: Record<string, unknown>): Response {
    const ko = (message: string): Response =>
      Response.json({ error: { code: 400, message } }, { status: 400 });
    const parCourriel = (e: unknown): CompteFaux | undefined =>
      [...this.comptes.values()].find((x) => x.email === String(e).toLowerCase());
    switch (op) {
      case '': {
        if (parCourriel(c.email)) return ko('EMAIL_EXISTS');
        if (typeof c.password !== 'string' || c.password.length < 6) {
          return ko('WEAK_PASSWORD : Password should be at least 6 characters');
        }
        const uid = (c.localId as string | undefined) ?? `uid-auto-${++this.nUid}`;
        this.comptes.set(uid, {
          localId: uid,
          email: String(c.email).toLowerCase(),
          emailVerified: c.emailVerified === true,
          disabled: false,
          mfaInfo: [],
          ...(typeof c.displayName === 'string' ? { displayName: c.displayName } : {}),
        });
        return Response.json({ localId: uid, email: c.email });
      }
      case ':update': {
        const u = this.comptes.get(String(c.localId));
        if (!u) return ko('USER_NOT_FOUND');
        if (typeof c.customAttributes === 'string') u.customAttributes = c.customAttributes;
        if (typeof c.disableUser === 'boolean') u.disabled = c.disableUser;
        if (typeof c.validSince === 'string') u.validSince = c.validSince;
        if (c.mfa && typeof c.mfa === 'object') u.mfaInfo = [];
        if (typeof c.emailVerified === 'boolean') u.emailVerified = c.emailVerified;
        if (typeof c.displayName === 'string') u.displayName = c.displayName;
        if (typeof c.password === 'string') {
          if (this.motDePasseEnEchec) return ko('INTERNAL_ERROR');
          u.motsDePasseModifies = (u.motsDePasseModifies ?? 0) + 1;
        }
        return Response.json({ localId: u.localId });
      }
      case ':lookup': {
        const users = Array.isArray(c.email)
          ? c.email.map(parCourriel)
          : Array.isArray(c.localId)
            ? c.localId.map((id) => this.comptes.get(String(id)))
            : [];
        const trouves = users.filter((u): u is CompteFaux => !!u);
        return Response.json(trouves.length ? { users: trouves } : {});
      }
      case ':delete':
        if (this.suppressionEnEchec) return ko('INTERNAL_ERROR');
        if (!this.comptes.delete(String(c.localId))) return ko('USER_NOT_FOUND');
        return Response.json({});
      case ':sendOobCode': {
        if (!parCourriel(c.email)) return ko('EMAIL_NOT_FOUND');
        if (this.lienEnEchec) return ko('INTERNAL_ERROR');
        if (c.returnOobLink !== true) this.liensEnvoyes.push(String(c.email).toLowerCase());
        return Response.json(
          c.returnOobLink === true
            ? {
                email: c.email,
                oobLink: 'https://exemple.test/__/auth/action?mode=resetPassword&oobCode=fictif',
              }
            : { email: c.email },
        );
      }
      default:
        return ko(`OPERATION_INCONNUE ${op}`);
    }
  }

  // --- Firestore ------------------------------------------------------------------

  private firestore(req: Request, chemin: string, corps: Record<string, unknown>): Response {
    const auth = req.headers.get('authorization') ?? '';
    const serveur = auth === `Bearer ${JETON_SERVEUR}`;
    const u = new URL(req.url);
    const nom = decodeURIComponent(u.pathname.replace(/^\/v1\//, ''));
    try {
      if (req.method === 'GET') {
        const rel = this.relatif(nom);
        if (!serveur) {
          const uid = this.uidDuJeton(auth);
          if (!uid || !this.regleLecture(uid, rel)) throw erreur(403, 'PERMISSION_DENIED');
        }
        const tx = u.searchParams.get('transaction');
        const d = this.docs.get(rel);
        if (tx) this.noterLecture(tx, rel);
        if (!d) throw erreur(404, 'NOT_FOUND');
        return Response.json(this.versRest(rel, d));
      }
      if (!serveur) throw erreur(403, 'PERMISSION_DENIED');
      const [ressource, op] = [nom.slice(0, nom.lastIndexOf(':')), nom.slice(nom.lastIndexOf(':') + 1)];
      switch (op) {
        case 'batchGet': {
          const tx = corps.transaction as string | undefined;
          const res = (corps.documents as string[]).map((n) => {
            const rel = this.relatif(n);
            if (tx) this.noterLecture(tx, rel);
            const d = this.docs.get(rel);
            return d ? { found: this.versRest(rel, d) } : { missing: n };
          });
          return Response.json(res);
        }
        case 'runQuery':
          return Response.json(this.executerRequete(ressource, corps));
        case 'runAggregationQuery': {
          this.agregations++;
          const a = corps.structuredAggregationQuery as {
            structuredQuery: Record<string, unknown>;
            aggregations: { alias: string; count?: { upTo?: number } }[];
          };
          const docs = (
            this.executerRequete(ressource, { structuredQuery: a.structuredQuery }) as {
              document?: unknown;
            }[]
          ).filter((e) => e.document);
          const aggregateFields: Record<string, { integerValue: string }> = {};
          for (const ag of a.aggregations) {
            const n = ag.count?.upTo !== undefined ? Math.min(docs.length, ag.count.upTo) : docs.length;
            aggregateFields[ag.alias] = { integerValue: String(n) };
          }
          return Response.json([{ result: { aggregateFields }, readTime: new Date().toISOString() }]);
        }
        case 'commit':
          return Response.json(this.commit(corps));
        case 'batchWrite':
          return Response.json(this.batchWrite(corps));
        case 'beginTransaction': {
          const id = `tx-${++this.nTx}`;
          this.transactions.set(id, new Map());
          return Response.json({ transaction: id });
        }
        case 'rollback':
          this.transactions.delete(String(corps.transaction));
          return Response.json({});
        default:
          throw erreur(400, 'INVALID_ARGUMENT', `opération inconnue ${op}`);
      }
    } catch (e) {
      if (e && typeof e === 'object' && 'http' in e) return repErreur(e as ErreurRest);
      throw e;
    }
  }

  private uidDuJeton(auth: string): string | null {
    try {
      return decodeJwt(auth.replace(/^Bearer\s+/, '')).sub ?? null;
    } catch {
      return null;
    }
  }

  private relatif(nom: string): string {
    return nom.startsWith(`${RACINE}/`) ? nom.slice(RACINE.length + 1) : nom;
  }

  private versRest(rel: string, d: DocStocke): Record<string, unknown> {
    return {
      name: `${RACINE}/${rel}`,
      fields: structuredClone(d.fields),
      createTime: d.createTime,
      updateTime: d.updateTime,
    };
  }

  private noterLecture(tx: string, rel: string): void {
    const lectures = this.transactions.get(tx);
    if (!lectures) throw erreur(400, 'INVALID_ARGUMENT', 'transaction inconnue');
    if (!lectures.has(rel)) lectures.set(rel, this.docs.get(rel)?.updateTime ?? null);
  }

  private evaluerFiltre(f: Record<string, unknown>, rel: string, fields: Champs): boolean {
    if (f.compositeFilter) {
      const cf = f.compositeFilter as { op: string; filters: Record<string, unknown>[] };
      return cf.op === 'OR'
        ? cf.filters.some((x) => this.evaluerFiltre(x, rel, fields))
        : cf.filters.every((x) => this.evaluerFiltre(x, rel, fields));
    }
    if (f.unaryFilter) {
      const uf = f.unaryFilter as { op: string; field: { fieldPath: string } };
      const v = valeurChamp(fields, segmentsChamp(uf.field.fieldPath));
      if (uf.op === 'IS_NULL') return !!v && 'nullValue' in v;
      if (uf.op === 'IS_NOT_NULL') return !!v && !('nullValue' in v);
      return false;
    }
    const ff = f.fieldFilter as { field: { fieldPath: string }; op: string; value: ValeurFs };
    const brut =
      ff.field.fieldPath === '__name__'
        ? ({ referenceValue: `${RACINE}/${rel}` } as ValeurFs)
        : valeurChamp(fields, segmentsChamp(ff.field.fieldPath));
    if (brut === undefined) return false;
    const a = decoderValeur(brut);
    const b = decoderValeur(ff.value);
    switch (ff.op) {
      case 'EQUAL':
        return egal(a, b);
      case 'NOT_EQUAL':
        return !egal(a, b);
      case 'LESS_THAN':
        return comparer(a, b) === -1;
      case 'LESS_THAN_OR_EQUAL':
        return [-1, 0].includes(comparer(a, b) ?? 9);
      case 'GREATER_THAN':
        return comparer(a, b) === 1;
      case 'GREATER_THAN_OR_EQUAL':
        return [1, 0].includes(comparer(a, b) ?? 9);
      case 'ARRAY_CONTAINS':
        return Array.isArray(a) && a.some((x) => egal(x, b));
      case 'ARRAY_CONTAINS_ANY':
        return Array.isArray(a) && Array.isArray(b) && a.some((x) => b.some((y) => egal(x, y)));
      case 'IN':
        return Array.isArray(b) && b.some((y) => egal(a, y));
      case 'NOT_IN':
        return Array.isArray(b) && !b.some((y) => egal(a, y));
      default:
        throw erreur(400, 'INVALID_ARGUMENT', `opérateur ${ff.op}`);
    }
  }

  private executerRequete(parentNom: string, corps: Record<string, unknown>): unknown[] {
    const q = corps.structuredQuery as {
      from: { collectionId: string; allDescendants?: boolean }[];
      where?: Record<string, unknown>;
      orderBy?: { field: { fieldPath: string }; direction?: string }[];
      select?: { fields: { fieldPath: string }[] };
      limit?: number;
      startAt?: { values: ValeurFs[]; before?: boolean };
    };
    const parent = this.relatif(parentNom);
    const prefixe = parent === RACINE ? '' : `${parent}/`;
    const { collectionId, allDescendants } = q.from[0]!;
    const tx = corps.transaction as string | undefined;

    let res = [...this.docs.entries()].filter(([rel, d]) => {
      if (!rel.startsWith(prefixe)) return false;
      const segs = rel.slice(prefixe.length).split('/');
      const ok = allDescendants
        ? segs.length % 2 === 0 && segs[segs.length - 2] === collectionId
        : segs.length === 2 && segs[0] === collectionId;
      return ok && (!q.where || this.evaluerFiltre(q.where, rel, d.fields));
    });
    const tris = q.orderBy ?? [];
    const valeurTri = (rel: string, d: DocStocke, fieldPath: string): unknown =>
      fieldPath === '__name__'
        ? `${RACINE}/${rel}`
        : decoderValeur(valeurChamp(d.fields, segmentsChamp(fieldPath)));
    res.sort(([ra, a], [rb, b]) => {
      for (const t of tris) {
        const c = comparer(valeurTri(ra, a, t.field.fieldPath), valeurTri(rb, b, t.field.fieldPath)) ?? 0;
        if (c !== 0) return t.direction === 'DESCENDING' ? -c : c;
      }
      return ra < rb ? -1 : ra > rb ? 1 : 0;
    });
    if (q.startAt) {
      const curseur = q.startAt.values.map((v) =>
        'referenceValue' in v ? (v as { referenceValue: string }).referenceValue : decoderValeur(v),
      );
      res = res.filter(([rel, d]) => {
        for (let i = 0; i < curseur.length; i++) {
          const t = tris[i]!;
          const c = comparer(valeurTri(rel, d, t.field.fieldPath), curseur[i]) ?? 0;
          if (c !== 0) return t.direction === 'DESCENDING' ? c < 0 : c > 0;
        }
        return q.startAt!.before === true;
      });
    }
    if (q.limit !== undefined) res = res.slice(0, q.limit);
    const lu = new Date().toISOString();
    if (res.length === 0) return [{ readTime: lu }];
    return res.map(([rel, d]) => {
      if (tx) this.noterLecture(tx, rel);
      const rest = this.versRest(rel, d);
      if (q.select) {
        const proj: Champs = {};
        for (const f of q.select.fields) {
          if (f.fieldPath === '__name__') continue;
          const segs = segmentsChamp(f.fieldPath);
          const v = valeurChamp(d.fields, segs);
          if (v !== undefined) definirChamp(proj, segs, structuredClone(v));
        }
        rest.fields = proj;
      }
      return { document: rest, readTime: lu };
    });
  }

  /** Applique une écriture REST à `cible` (copie de travail). Lève une ErreurRest en cas d'échec. */
  private appliquer(
    cible: Map<string, DocStocke>,
    w: Record<string, unknown>,
    t: string,
  ): { updateTime: string; transformResults: ValeurFs[] } {
    const nomDoc = (w.delete as string | undefined) ?? (w.update as { name: string }).name;
    const rel = this.relatif(nomDoc);
    const existant = cible.get(rel);
    const pc = w.currentDocument as { exists?: boolean; updateTime?: string } | undefined;
    if (pc?.exists === true && !existant) throw erreur(404, 'NOT_FOUND', `No document to update: ${rel}`);
    if (pc?.exists === false && existant)
      throw erreur(409, 'ALREADY_EXISTS', `Document already exists: ${rel}`);
    if (pc?.updateTime && existant?.updateTime !== pc.updateTime) {
      throw erreur(400, 'FAILED_PRECONDITION', `updateTime mismatch: ${rel}`);
    }
    if (w.delete) {
      cible.delete(rel);
      return { updateTime: t, transformResults: [] };
    }
    const maj = w.update as { fields?: Champs };
    let fields: Champs;
    const masque = (w.updateMask as { fieldPaths?: string[] } | undefined)?.fieldPaths;
    if (masque) {
      fields = structuredClone(existant?.fields ?? {});
      for (const p of masque) {
        const segs = segmentsChamp(p);
        const v = valeurChamp(maj.fields ?? {}, segs);
        definirChamp(fields, segs, v === undefined ? undefined : structuredClone(v));
      }
    } else {
      fields = structuredClone(maj.fields ?? {});
    }
    const transformResults: ValeurFs[] = [];
    for (const tr of (w.updateTransforms ?? []) as Record<string, unknown>[]) {
      const segs = segmentsChamp(tr.fieldPath as string);
      const actuel = valeurChamp(fields, segs);
      let v: ValeurFs;
      if (tr.setToServerValue === 'REQUEST_TIME') v = { timestampValue: t };
      else if (tr.increment) {
        const n = Number(decoderValeur(actuel) ?? 0) || 0;
        v = encoderValeur(n + Number(decoderValeur(tr.increment as ValeurFs)));
      } else if (tr.appendMissingElements) {
        const tab = actuel && 'arrayValue' in actuel ? [...(actuel.arrayValue.values ?? [])] : [];
        for (const x of (tr.appendMissingElements as { values?: ValeurFs[] }).values ?? []) {
          if (!tab.some((y) => egal(decoderValeur(y), decoderValeur(x)))) tab.push(x);
        }
        v = { arrayValue: { values: tab } };
      } else if (tr.removeAllFromArray) {
        const retirer = (tr.removeAllFromArray as { values?: ValeurFs[] }).values ?? [];
        const tab = actuel && 'arrayValue' in actuel ? (actuel.arrayValue.values ?? []) : [];
        v = {
          arrayValue: {
            values: tab.filter((y) => !retirer.some((x) => egal(decoderValeur(x), decoderValeur(y)))),
          },
        };
      } else throw erreur(400, 'INVALID_ARGUMENT', 'transformation inconnue');
      definirChamp(fields, segs, v);
      transformResults.push(v);
    }
    cible.set(rel, { fields, createTime: existant?.createTime ?? t, updateTime: t });
    return { updateTime: t, transformResults };
  }

  private commit(corps: Record<string, unknown>): unknown {
    const tx = corps.transaction as string | undefined;
    if (tx) {
      const lectures = this.transactions.get(tx);
      if (!lectures) throw erreur(400, 'INVALID_ARGUMENT', 'transaction inconnue');
      this.transactions.delete(tx);
      for (const [rel, version] of lectures) {
        if ((this.docs.get(rel)?.updateTime ?? null) !== version) {
          throw erreur(409, 'ABORTED', 'Transaction lock timeout / contention');
        }
      }
    }
    const t = horodatage();
    const copie = new Map(this.docs);
    const writeResults = ((corps.writes ?? []) as Record<string, unknown>[]).map((w) =>
      this.appliquer(copie, w, t),
    );
    this.docs.clear();
    for (const [k, v] of copie) this.docs.set(k, v);
    return { commitTime: t, writeResults };
  }

  private batchWrite(corps: Record<string, unknown>): unknown {
    const t = horodatage();
    const status: { code: number; message?: string }[] = [];
    const writeResults: unknown[] = [];
    for (const w of (corps.writes ?? []) as Record<string, unknown>[]) {
      try {
        writeResults.push(this.appliquer(this.docs, w, t));
        status.push({ code: 0 });
      } catch (e) {
        writeResults.push({});
        status.push({ code: (e as ErreurRest).http === 404 ? 5 : 9, message: (e as ErreurRest).message });
      }
    }
    return { writeResults, status };
  }
}

/** Requête JSON vers l'API. */
export function requeteJson(
  methode: string,
  jeton: string | null,
  corps?: unknown,
  entetes: Record<string, string> = {},
): RequestInit {
  return {
    method: methode,
    headers: {
      ...(jeton ? { authorization: `Bearer ${jeton}` } : {}),
      ...(corps !== undefined ? { 'content-type': 'application/json' } : {}),
      ...entetes,
    },
    ...(corps !== undefined ? { body: JSON.stringify(corps) } : {}),
  };
}
