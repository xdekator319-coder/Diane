/**
 * Client REST typé de Cloud Firestore (v1) — firebase-admin ne tourne pas sur Workers.
 *
 * - encodage/décodage complet des valeurs (null, booléens, entiers/doubles, chaînes, horodatages,
 *   octets, références, points géographiques, tableaux, maps) ;
 * - lecture unitaire (`lire`), lecture groupée (`lireLot`, batchGet), requêtes structurées (`requete`,
 *   runQuery, y compris `allDescendants`), écritures groupées atomiques (`ecrireLot`, commit) avec
 *   préconditions et transformations (REQUEST_TIME, incrément, union/retrait de tableau), écritures
 *   non atomiques (`ecrireLotNonAtomique`, batchWrite), transactions (`transaction`) ;
 * - `avecJeton(jetonIdentite)` : même client mais authentifié avec le jeton d'identité de l'appelant,
 *   pour que les règles de sécurité décident (lecture d'un document « au nom de » l'utilisateur).
 *
 * Chaque appel HTTP compte comme une sous-requête (≤ 50 par invocation sur le palier gratuit) :
 * toujours préférer `lireLot`, `requete` et `ecrireLot` aux boucles d'appels unitaires.
 *
 * ⚠ Syntaxe TypeScript « effaçable » uniquement : ce module est aussi chargé par les scripts Node.
 */

// ---------------------------------------------------------------------------
// Valeurs spéciales
// ---------------------------------------------------------------------------

/** Horodatage Firestore décodé (compatible structurellement avec `Horodatage` de @diane/shared). */
export class HorodatageFs {
  readonly seconds: number;
  readonly nanoseconds: number;

  constructor(seconds: number, nanoseconds: number) {
    this.seconds = seconds;
    this.nanoseconds = nanoseconds;
  }

  static depuisMs(ms: number): HorodatageFs {
    const s = Math.floor(ms / 1000);
    return new HorodatageFs(s, Math.round((ms - s * 1000) * 1e6));
  }

  static depuisDate(d: Date): HorodatageFs {
    return HorodatageFs.depuisMs(d.getTime());
  }

  /** Analyse un horodatage RFC 3339 (précision à la nanoseconde). */
  static depuisIso(iso: string): HorodatageFs {
    const m = /^(.*?:\d{2})(?:\.(\d{1,9}))?(Z|[+-]\d{2}:\d{2})$/.exec(iso);
    if (!m) {
      const ms = Date.parse(iso);
      if (Number.isNaN(ms)) throw new Error(`Horodatage invalide : ${iso}`);
      return HorodatageFs.depuisMs(ms);
    }
    const base = Date.parse(`${m[1]}${m[3]}`);
    if (Number.isNaN(base)) throw new Error(`Horodatage invalide : ${iso}`);
    const nanos = m[2] ? Number(m[2].padEnd(9, '0')) : 0;
    return new HorodatageFs(Math.floor(base / 1000), nanos);
  }

  toMillis(): number {
    return this.seconds * 1000 + Math.floor(this.nanoseconds / 1e6);
  }

  toDate(): Date {
    return new Date(this.toMillis());
  }

  /** RFC 3339 avec nanosecondes (format attendu par l'API REST). */
  toISOString(): string {
    const base = new Date(this.seconds * 1000).toISOString().replace(/\.\d{3}Z$/, '');
    return `${base}.${String(this.nanoseconds).padStart(9, '0')}Z`;
  }

  /** Sérialisation JSON : ISO 8601 (exports, réponses). */
  toJSON(): string {
    return new Date(this.toMillis()).toISOString();
  }
}

type GenreSentinelle = 'heure' | 'supprimer' | 'incrementer' | 'union' | 'retrait';

/** Valeur spéciale convertie en transformation (ou suppression de champ) à l'écriture. */
export class Sentinelle {
  readonly genre: GenreSentinelle;
  readonly valeur: unknown;

  constructor(genre: GenreSentinelle, valeur?: unknown) {
    this.genre = genre;
    this.valeur = valeur;
  }
}

/** Heure du serveur Firestore (`REQUEST_TIME`). */
export const HEURE_SERVEUR = new Sentinelle('heure');
/** Supprime le champ (écriture `modifier` uniquement). */
export const SUPPRIMER = new Sentinelle('supprimer');
export const incrementer = (n: number): Sentinelle => new Sentinelle('incrementer', n);
/** Ajoute les éléments absents du tableau (`appendMissingElements`, idempotent). */
export const ajouterAuTableau = (...valeurs: unknown[]): Sentinelle => new Sentinelle('union', valeurs);
/** Retire toutes les occurrences des éléments (`removeAllFromArray`). */
export const retirerDuTableau = (...valeurs: unknown[]): Sentinelle => new Sentinelle('retrait', valeurs);

// ---------------------------------------------------------------------------
// Encodage / décodage des valeurs
// ---------------------------------------------------------------------------

/** Valeur REST Firestore (`Value`). */
export type ValeurFs =
  | { nullValue: null }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number | string }
  | { timestampValue: string }
  | { stringValue: string }
  | { bytesValue: string }
  | { referenceValue: string }
  | { geoPointValue: { latitude: number; longitude: number } }
  | { arrayValue: { values?: ValeurFs[] } }
  | { mapValue: { fields?: Record<string, ValeurFs> } };

function base64DepuisOctets(o: Uint8Array): string {
  let s = '';
  for (let i = 0; i < o.length; i++) s += String.fromCharCode(o[i]!);
  return btoa(s);
}

function octetsDepuisBase64(b: string): Uint8Array {
  const s = atob(b);
  const o = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) o[i] = s.charCodeAt(i);
  return o;
}

function estObjetSimple(v: unknown): v is Record<string, unknown> {
  if (typeof v !== 'object' || v === null) return false;
  const proto = Object.getPrototypeOf(v) as unknown;
  return proto === Object.prototype || proto === null;
}

/** Encode une valeur JavaScript en valeur REST Firestore. */
export function encoderValeur(v: unknown): ValeurFs {
  if (v === null || v === undefined) return { nullValue: null };
  if (v instanceof Sentinelle) throw new Error('Valeur spéciale à un emplacement non autorisé.');
  switch (typeof v) {
    case 'boolean':
      return { booleanValue: v };
    case 'number':
      if (Number.isInteger(v) && Number.isSafeInteger(v)) return { integerValue: String(v) };
      if (Number.isNaN(v)) return { doubleValue: 'NaN' };
      if (!Number.isFinite(v)) return { doubleValue: v > 0 ? 'Infinity' : '-Infinity' };
      return { doubleValue: v };
    case 'bigint':
      return { integerValue: v.toString() };
    case 'string':
      return { stringValue: v };
    default:
      break;
  }
  if (v instanceof Date) {
    if (Number.isNaN(v.getTime())) throw new Error('Date invalide.');
    return { timestampValue: HorodatageFs.depuisDate(v).toISOString() };
  }
  if (v instanceof HorodatageFs) return { timestampValue: v.toISOString() };
  if (v instanceof Uint8Array) return { bytesValue: base64DepuisOctets(v) };
  if (Array.isArray(v)) {
    return { arrayValue: { values: v.map((e) => encoderValeur(e)) } };
  }
  if (typeof v === 'object') {
    return { mapValue: { fields: encoderChampsSimples(v as Record<string, unknown>) } };
  }
  throw new Error(`Type de valeur non pris en charge : ${typeof v}`);
}

function encoderChampsSimples(o: Record<string, unknown>): Record<string, ValeurFs> {
  const res: Record<string, ValeurFs> = {};
  for (const [k, val] of Object.entries(o)) {
    if (val === undefined) continue;
    res[k] = encoderValeur(val);
  }
  return res;
}

/** Décode une valeur REST Firestore. */
export function decoderValeur(v: ValeurFs | undefined): unknown {
  if (!v) return null;
  if ('nullValue' in v) return null;
  if ('booleanValue' in v) return v.booleanValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return typeof v.doubleValue === 'number' ? v.doubleValue : Number(v.doubleValue);
  if ('timestampValue' in v) return HorodatageFs.depuisIso(v.timestampValue);
  if ('stringValue' in v) return v.stringValue;
  if ('bytesValue' in v) return octetsDepuisBase64(v.bytesValue);
  if ('referenceValue' in v) return v.referenceValue;
  if ('geoPointValue' in v)
    return { latitude: v.geoPointValue.latitude, longitude: v.geoPointValue.longitude };
  if ('arrayValue' in v) return (v.arrayValue.values ?? []).map((e) => decoderValeur(e));
  if ('mapValue' in v) return decoderChamps(v.mapValue.fields);
  return null;
}

export function decoderChamps(fields: Record<string, ValeurFs> | undefined): Record<string, unknown> {
  const res: Record<string, unknown> = {};
  for (const [k, val] of Object.entries(fields ?? {})) res[k] = decoderValeur(val);
  return res;
}

/** Échappe un chemin de champ (`a.b` → segments ; segments non simples entre accents graves). */
export function cheminChamp(segments: readonly string[]): string {
  return segments
    .map((s) => (/^[A-Za-z_][A-Za-z_0-9]*$/.test(s) ? s : `\`${s.replace(/[`\\]/g, (c) => `\\${c}`)}\``))
    .join('.');
}

interface Transformation {
  fieldPath: string;
  setToServerValue?: 'REQUEST_TIME';
  increment?: ValeurFs;
  appendMissingElements?: { values: ValeurFs[] };
  removeAllFromArray?: { values: ValeurFs[] };
}

function transformationDe(chemin: string, s: Sentinelle): Transformation {
  switch (s.genre) {
    case 'heure':
      return { fieldPath: chemin, setToServerValue: 'REQUEST_TIME' };
    case 'incrementer':
      return { fieldPath: chemin, increment: encoderValeur(s.valeur) };
    case 'union':
      return {
        fieldPath: chemin,
        appendMissingElements: { values: (s.valeur as unknown[]).map(encoderValeur) },
      };
    case 'retrait':
      return {
        fieldPath: chemin,
        removeAllFromArray: { values: (s.valeur as unknown[]).map(encoderValeur) },
      };
    default:
      throw new Error('SUPPRIMER n’est autorisé que dans une écriture « modifier ».');
  }
}

/** Encode un objet en extrayant les valeurs spéciales en transformations. */
function encoderAvecTransformations(
  o: Record<string, unknown>,
  prefixe: string[],
  transformations: Transformation[],
): Record<string, ValeurFs> {
  const res: Record<string, ValeurFs> = {};
  for (const [k, v] of Object.entries(o)) {
    if (v === undefined) continue;
    const chemin = [...prefixe, k];
    if (v instanceof Sentinelle) {
      transformations.push(transformationDe(cheminChamp(chemin), v));
    } else if (estObjetSimple(v)) {
      res[k] = { mapValue: { fields: encoderAvecTransformations(v, chemin, transformations) } };
    } else {
      res[k] = encoderValeur(v);
    }
  }
  return res;
}

// ---------------------------------------------------------------------------
// Documents, requêtes, écritures
// ---------------------------------------------------------------------------

export interface DocFs<T = Record<string, unknown>> {
  /** Identifiant (dernier segment du chemin). */
  id: string;
  /** Chemin relatif (`dossiers/abc/notes/n1`). */
  chemin: string;
  donnees: T;
  /** `updateTime` RFC 3339 (précondition d'écriture optimiste). */
  majLe: string;
  creeLe: string;
}

interface DocumentRest {
  name: string;
  fields?: Record<string, ValeurFs>;
  createTime?: string;
  updateTime?: string;
}

export type OperateurFiltre =
  '==' | '!=' | '<' | '<=' | '>' | '>=' | 'array-contains' | 'array-contains-any' | 'in' | 'not-in';

export type Filtre = readonly [champ: string, op: OperateurFiltre, valeur: unknown];

export interface Requete {
  /** Identifiant de collection (relatif au parent). */
  collection: string;
  /** Inclure les collections de même identifiant à toute profondeur (groupe de collections). */
  tousDescendants?: boolean;
  /** Filtres combinés par ET. */
  filtres?: readonly Filtre[];
  tri?: readonly { champ: string; sens?: 'asc' | 'desc' }[];
  limite?: number;
  /** Projection : seuls ces champs sont renvoyés (`__name__` pour aucun). */
  champs?: readonly string[];
  /** Curseur de départ (valeurs des champs de tri), exclusif. */
  apres?: readonly unknown[];
}

export type Precondition = { existe: boolean } | { majLe: string } | 'aucune';

export type Ecriture =
  /** Crée le document (échoue s'il existe). */
  | { type: 'creer'; chemin: string; donnees: Record<string, unknown> }
  /** Crée ou remplace intégralement le document. */
  | { type: 'remplacer'; chemin: string; donnees: Record<string, unknown>; precondition?: Precondition }
  /**
   * Met à jour des champs (clés = chemins pointés `a.b`). Valeurs spéciales acceptées, dont `SUPPRIMER`.
   * Précondition par défaut : le document existe. `'aucune'` → création si absent.
   */
  | { type: 'modifier'; chemin: string; champs: Record<string, unknown>; precondition?: Precondition }
  | { type: 'supprimer'; chemin: string; precondition?: Precondition };

/** Erreur renvoyée par l'API Firestore. */
export class ErreurFirestore extends Error {
  readonly statutHttp: number;
  /** Statut gRPC (`NOT_FOUND`, `ABORTED`, `FAILED_PRECONDITION`, `PERMISSION_DENIED`…). */
  readonly statut: string;

  constructor(statutHttp: number, statut: string, message: string) {
    super(message);
    this.name = 'ErreurFirestore';
    this.statutHttp = statutHttp;
    this.statut = statut;
  }

  /** Conflit d'écriture : transaction abandonnée, précondition non satisfaite, document existant. */
  get estConflit(): boolean {
    return (
      ['ABORTED', 'FAILED_PRECONDITION', 'ALREADY_EXISTS'].includes(this.statut) || this.statutHttp === 409
    );
  }
}

export interface OptionsFirestore {
  projectId: string;
  /** Fournit le jeton Bearer (jeton d'accès du compte de service, jeton d'identité, ou « owner » en émulation). */
  jeton: () => Promise<string> | string;
  /** Défaut : https://firestore.googleapis.com/v1 */
  urlBase?: string;
  database?: string;
}

const OPERATEURS: Record<OperateurFiltre, string> = {
  '==': 'EQUAL',
  '!=': 'NOT_EQUAL',
  '<': 'LESS_THAN',
  '<=': 'LESS_THAN_OR_EQUAL',
  '>': 'GREATER_THAN',
  '>=': 'GREATER_THAN_OR_EQUAL',
  'array-contains': 'ARRAY_CONTAINS',
  'array-contains-any': 'ARRAY_CONTAINS_ANY',
  in: 'IN',
  'not-in': 'NOT_IN',
};

const ALPHABET_ID = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

/** Identifiant de document aléatoire (20 caractères, comme les SDK). */
export function idAleatoire(longueur = 20): string {
  let s = '';
  // 248 = 62 × 4 : rejet des valeurs ≥ 248 pour éviter le biais.
  while (s.length < longueur) {
    for (const b of crypto.getRandomValues(new Uint8Array(longueur * 2))) {
      if (b < 248 && s.length < longueur) s += ALPHABET_ID[b % 62];
    }
  }
  return s;
}

export interface TransactionFs {
  readonly id: string;
  lire<T = Record<string, unknown>>(chemin: string): Promise<DocFs<T> | null>;
  lireLot(chemins: readonly string[]): Promise<Map<string, DocFs | null>>;
  requete(q: Requete, parent?: string): Promise<DocFs[]>;
  /** Ajoute des écritures validées atomiquement à la fin de la transaction. */
  ecrire(...ecritures: Ecriture[]): void;
}

export class Firestore {
  readonly projectId: string;
  readonly database: string;
  private readonly fournisseurJeton: () => Promise<string> | string;
  private readonly urlBase: string;

  constructor(o: OptionsFirestore) {
    this.projectId = o.projectId;
    this.database = o.database ?? '(default)';
    this.fournisseurJeton = o.jeton;
    this.urlBase = (o.urlBase ?? 'https://firestore.googleapis.com/v1').replace(/\/$/, '');
  }

  /** `projects/{p}/databases/{db}/documents` */
  get racine(): string {
    return `projects/${this.projectId}/databases/${this.database}/documents`;
  }

  /** Nom complet d'un document à partir de son chemin relatif. */
  nom(chemin: string): string {
    return `${this.racine}/${chemin.replace(/^\/+/, '')}`;
  }

  /**
   * Nom complet à placer dans une URL (S-18) : chaque segment est encodé, un identifiant ne peut donc ni
   * sortir de son chemin (`..`, `/`) ni injecter de paramètres (`?`, `#`).
   */
  nomUrl(chemin: string): string {
    const segments = chemin.replace(/^\/+/, '').split('/');
    return `${this.racine}/${segments.map((x) => encodeURIComponent(x)).join('/')}`;
  }

  /** Chemin relatif d'un nom complet. */
  chemin(nom: string): string {
    const p = `${this.racine}/`;
    return nom.startsWith(p) ? nom.slice(p.length) : nom;
  }

  /** Même client, authentifié avec un autre jeton (p. ex. le jeton d'identité de l'appelant). */
  avecJeton(jeton: string): Firestore {
    return new Firestore({
      projectId: this.projectId,
      database: this.database,
      jeton: () => jeton,
      urlBase: this.urlBase,
    });
  }

  private async appeler<R>(methode: 'GET' | 'POST', chemin: string, corps?: unknown): Promise<R> {
    const jeton = await this.fournisseurJeton();
    const rep = await fetch(`${this.urlBase}/${chemin}`, {
      method: methode,
      headers: {
        authorization: `Bearer ${jeton}`,
        ...(corps !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      ...(corps !== undefined ? { body: JSON.stringify(corps) } : {}),
    });
    if (!rep.ok) {
      let statut = 'UNKNOWN';
      let message = `Firestore HTTP ${rep.status}`;
      try {
        const e = (await rep.json()) as
          | { error?: { status?: string; message?: string } }
          | { error?: { status?: string; message?: string } }[];
        const err = Array.isArray(e) ? e[0]?.error : e.error;
        if (err?.status) statut = err.status;
        if (err?.message) message = `${message} ${statut}: ${err.message}`;
      } catch {
        /* corps non JSON */
      }
      throw new ErreurFirestore(rep.status, statut, message);
    }
    return (await rep.json()) as R;
  }

  private versDoc<T>(d: DocumentRest): DocFs<T> {
    const chemin = this.chemin(d.name);
    return {
      id: chemin.slice(chemin.lastIndexOf('/') + 1),
      chemin,
      donnees: decoderChamps(d.fields) as T,
      majLe: d.updateTime ?? '',
      creeLe: d.createTime ?? '',
    };
  }

  /** Lit un document ; `null` s'il n'existe pas. */
  async lire<T = Record<string, unknown>>(
    chemin: string,
    o: { transaction?: string } = {},
  ): Promise<DocFs<T> | null> {
    // En transaction : batchGet (corps JSON) plutôt que GET `?transaction=` — l'émulateur Firestore ne répond
    // jamais à un GET transactionnel (requête bloquée indéfiniment), alors que batchGet est servi partout.
    if (o.transaction) {
      const lot = await this.lireLot([chemin], o);
      return (lot.get(chemin) ?? null) as DocFs<T> | null;
    }
    try {
      const d = await this.appeler<DocumentRest>('GET', this.nomUrl(chemin));
      return this.versDoc<T>(d);
    } catch (e) {
      if (e instanceof ErreurFirestore && e.statutHttp === 404) return null;
      throw e;
    }
  }

  /** Lit plusieurs documents en une seule sous-requête (batchGet). Clé = chemin relatif. */
  async lireLot(
    chemins: readonly string[],
    o: { transaction?: string } = {},
  ): Promise<Map<string, DocFs | null>> {
    const res = new Map<string, DocFs | null>();
    const uniques = [...new Set(chemins)];
    if (uniques.length === 0) return res;
    const r = await this.appeler<{ found?: DocumentRest; missing?: string }[]>(
      'POST',
      `${this.racine}:batchGet`,
      {
        documents: uniques.map((c) => this.nom(c)),
        ...(o.transaction ? { transaction: o.transaction } : {}),
      },
    );
    for (const c of uniques) res.set(c, null);
    for (const e of r) {
      if (e.found) {
        const doc = this.versDoc<Record<string, unknown>>(e.found);
        res.set(doc.chemin, doc);
      }
    }
    return res;
  }

  private filtreRest(f: Filtre): unknown {
    const [champ, op, valeur] = f;
    const field = { fieldPath: champ === '__name__' ? '__name__' : cheminChamp(champ.split('.')) };
    if (valeur === null && (op === '==' || op === '!=')) {
      return { unaryFilter: { field, op: op === '==' ? 'IS_NULL' : 'IS_NOT_NULL' } };
    }
    if (typeof valeur === 'number' && Number.isNaN(valeur) && (op === '==' || op === '!=')) {
      return { unaryFilter: { field, op: op === '==' ? 'IS_NAN' : 'IS_NOT_NAN' } };
    }
    let v: ValeurFs;
    if (champ === '__name__') {
      const ref = (x: unknown): ValeurFs => ({ referenceValue: this.nom(String(x)) });
      v = Array.isArray(valeur) ? { arrayValue: { values: valeur.map(ref) } } : ref(valeur);
    } else {
      v = encoderValeur(valeur);
    }
    return { fieldFilter: { field, op: OPERATEURS[op], value: v } };
  }

  private requeteStructuree(q: Requete): Record<string, unknown> {
    const filtres = q.filtres ?? [];
    const structuredQuery: Record<string, unknown> = {
      from: [{ collectionId: q.collection, ...(q.tousDescendants ? { allDescendants: true } : {}) }],
    };
    if (filtres.length === 1) structuredQuery.where = this.filtreRest(filtres[0]!);
    else if (filtres.length > 1) {
      structuredQuery.where = {
        compositeFilter: { op: 'AND', filters: filtres.map((f) => this.filtreRest(f)) },
      };
    }
    if (q.tri?.length) {
      structuredQuery.orderBy = q.tri.map((t) => ({
        field: { fieldPath: t.champ === '__name__' ? '__name__' : cheminChamp(t.champ.split('.')) },
        direction: t.sens === 'desc' ? 'DESCENDING' : 'ASCENDING',
      }));
    }
    if (q.champs) {
      structuredQuery.select = {
        fields: q.champs.map((c) => ({
          fieldPath: c === '__name__' ? '__name__' : cheminChamp(c.split('.')),
        })),
      };
    }
    if (q.limite !== undefined) structuredQuery.limit = q.limite;
    if (q.apres) {
      // Curseur sur `__name__` : valeur de référence (nom complet), pas une chaîne.
      const valeurs = q.apres.map((v, i) =>
        q.tri?.[i]?.champ === '__name__' ? { referenceValue: this.nom(String(v)) } : encoderValeur(v),
      );
      structuredQuery.startAt = { values: valeurs, before: false };
    }
    return structuredQuery;
  }

  /** Requête structurée (runQuery). `parent` : chemin d'un document parent (défaut : racine). */
  async requete(q: Requete, o: { parent?: string; transaction?: string } = {}): Promise<DocFs[]> {
    const structuredQuery = this.requeteStructuree(q);
    const parent = o.parent ? this.nomUrl(o.parent) : this.racine;
    const r = await this.appeler<{ document?: DocumentRest }[]>('POST', `${parent}:runQuery`, {
      structuredQuery,
      ...(o.transaction ? { transaction: o.transaction } : {}),
    });
    return r.filter((e) => e.document).map((e) => this.versDoc<Record<string, unknown>>(e.document!));
  }

  /**
   * Nombre de documents correspondant à la requête (runAggregationQuery `count`, Q-01) : une seule
   * sous-requête, facturée 1 lecture par tranche de 1 000 entrées d'index, sans rapatrier les documents.
   * `limite` borne le décompte (`upTo`).
   */
  async compter(q: Omit<Requete, 'champs' | 'apres'>, o: { parent?: string } = {}): Promise<number> {
    const { limit, ...structuredQuery } = this.requeteStructuree(q) as { limit?: number };
    const parent = o.parent ? this.nomUrl(o.parent) : this.racine;
    const r = await this.appeler<
      { result?: { aggregateFields?: Record<string, { integerValue?: string }> } }[]
    >('POST', `${parent}:runAggregationQuery`, {
      structuredAggregationQuery: {
        structuredQuery,
        aggregations: [{ alias: 'n', count: limit !== undefined ? { upTo: limit } : {} }],
      },
    });
    const v = r.find((e) => e.result)?.result?.aggregateFields?.n?.integerValue;
    return v === undefined ? 0 : Number(v);
  }

  /** Convertit une écriture en écriture REST. */
  ecritureRest(e: Ecriture): Record<string, unknown> {
    const precondition = (p: Precondition | undefined): Record<string, unknown> | undefined => {
      if (!p || p === 'aucune') return undefined;
      return 'existe' in p ? { exists: p.existe } : { updateTime: p.majLe };
    };
    if (e.type === 'supprimer') {
      const pc = precondition(e.precondition);
      return { delete: this.nom(e.chemin), ...(pc ? { currentDocument: pc } : {}) };
    }
    const transformations: Transformation[] = [];
    if (e.type === 'creer' || e.type === 'remplacer') {
      const fields = encoderAvecTransformations(e.donnees, [], transformations);
      const pc = e.type === 'creer' ? { exists: false } : precondition(e.precondition);
      return {
        update: { name: this.nom(e.chemin), fields },
        ...(transformations.length ? { updateTransforms: transformations } : {}),
        ...(pc ? { currentDocument: pc } : {}),
      };
    }
    // modifier
    const fields: Record<string, ValeurFs> = {};
    const masque: string[] = [];
    for (const [cle, valeur] of Object.entries(e.champs)) {
      if (valeur === undefined) continue;
      const segments = cle.split('.');
      const chemin = cheminChamp(segments);
      if (valeur instanceof Sentinelle) {
        if (valeur.genre === 'supprimer') masque.push(chemin);
        else transformations.push(transformationDe(chemin, valeur));
        continue;
      }
      masque.push(chemin);
      // Place la valeur à son emplacement imbriqué.
      let niveau = fields;
      for (let i = 0; i < segments.length - 1; i++) {
        const s = segments[i]!;
        const existant = niveau[s];
        if (!existant || !('mapValue' in existant)) niveau[s] = { mapValue: { fields: {} } };
        const m = niveau[s] as { mapValue: { fields?: Record<string, ValeurFs> } };
        m.mapValue.fields ??= {};
        niveau = m.mapValue.fields;
      }
      const dernier = segments[segments.length - 1]!;
      niveau[dernier] = estObjetSimple(valeur)
        ? { mapValue: { fields: encoderAvecTransformations(valeur, segments, transformations) } }
        : encoderValeur(valeur);
    }
    const pc = e.precondition === undefined ? { exists: true } : precondition(e.precondition);
    return {
      update: { name: this.nom(e.chemin), fields },
      updateMask: { fieldPaths: masque },
      ...(transformations.length ? { updateTransforms: transformations } : {}),
      ...(pc ? { currentDocument: pc } : {}),
    };
  }

  /** Écritures atomiques (commit, ≤ 500). Renvoie l'heure de validation (RFC 3339). */
  async ecrireLot(
    ecritures: readonly Ecriture[],
    o: { transaction?: string } = {},
  ): Promise<{ heureCommit: string; transformations: unknown[][] }> {
    if (ecritures.length === 0 && !o.transaction) {
      return { heureCommit: new Date().toISOString(), transformations: [] };
    }
    if (ecritures.length > 500) throw new Error('Un commit Firestore est limité à 500 écritures.');
    const r = await this.appeler<{ commitTime?: string; writeResults?: { transformResults?: ValeurFs[] }[] }>(
      'POST',
      `${this.racine}:commit`,
      {
        writes: ecritures.map((e) => this.ecritureRest(e)),
        ...(o.transaction ? { transaction: o.transaction } : {}),
      },
    );
    return {
      heureCommit: r.commitTime ?? new Date().toISOString(),
      // Valeurs résultant des transformations (p. ex. compteur après incrément), par écriture.
      transformations: (r.writeResults ?? []).map((w) => (w.transformResults ?? []).map(decoderValeur)),
    };
  }

  /**
   * Écritures non atomiques (batchWrite, ≤ 500) : chaque écriture réussit ou échoue indépendamment.
   * Renvoie le nombre d'écritures réussies.
   */
  async ecrireLotNonAtomique(ecritures: readonly Ecriture[]): Promise<{ reussies: number; echecs: number }> {
    if (ecritures.length === 0) return { reussies: 0, echecs: 0 };
    if (ecritures.length > 500) throw new Error('batchWrite est limité à 500 écritures.');
    const r = await this.appeler<{ status?: { code?: number }[] }>('POST', `${this.racine}:batchWrite`, {
      writes: ecritures.map((e) => this.ecritureRest(e)),
    });
    const statuts = r.status ?? [];
    const echecs = statuts.filter((s) => (s.code ?? 0) !== 0).length;
    return { reussies: ecritures.length - echecs, echecs };
  }

  async debuterTransaction(lectureSeule = false): Promise<string> {
    const r = await this.appeler<{ transaction: string }>('POST', `${this.racine}:beginTransaction`, {
      options: lectureSeule ? { readOnly: {} } : { readWrite: {} },
    });
    return r.transaction;
  }

  async annulerTransaction(transaction: string): Promise<void> {
    await this.appeler('POST', `${this.racine}:rollback`, { transaction });
  }

  /**
   * Exécute `fn` dans une transaction en lecture-écriture puis valide les écritures collectées.
   * Réessaie (jusqu'à `tentatives`) si la transaction est abandonnée pour cause de contention.
   * Coût : 2 sous-requêtes + lectures, par tentative.
   */
  async transaction<R>(fn: (tx: TransactionFs) => Promise<R>, o: { tentatives?: number } = {}): Promise<R> {
    const tentatives = o.tentatives ?? 2;
    let derniere: unknown;
    for (let i = 0; i < tentatives; i++) {
      const id = await this.debuterTransaction();
      const ecritures: Ecriture[] = [];
      const tx: TransactionFs = {
        id,
        lire: (chemin) => this.lire(chemin, { transaction: id }),
        lireLot: (chemins) => this.lireLot(chemins, { transaction: id }),
        requete: (q, parent) => this.requete(q, { parent, transaction: id }),
        ecrire: (...e) => {
          ecritures.push(...e);
        },
      };
      let resultat: R;
      try {
        resultat = await fn(tx);
      } catch (e) {
        await this.annulerTransaction(id).catch(() => undefined);
        throw e;
      }
      try {
        await this.ecrireLot(ecritures, { transaction: id });
        return resultat;
      } catch (e) {
        derniere = e;
        if (e instanceof ErreurFirestore && e.statut === 'ABORTED' && i + 1 < tentatives) continue;
        throw e;
      }
    }
    throw derniere;
  }
}

/** Convertit récursivement une valeur décodée en JSON sérialisable (horodatages → ISO, octets → base64). */
export function versJson(v: unknown): unknown {
  if (v instanceof HorodatageFs) return v.toJSON();
  if (v instanceof Uint8Array) return base64DepuisOctets(v);
  if (Array.isArray(v)) return v.map(versJson);
  if (v && typeof v === 'object') {
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, versJson(x)]));
  }
  return v;
}

/** Millisecondes d'un instant décodé (HorodatageFs, Date, nombre, ISO) ou `null`. */
export function enMs(v: unknown): number | null {
  if (v instanceof HorodatageFs) return v.toMillis();
  if (v instanceof Date) return v.getTime();
  if (typeof v === 'number') return v;
  if (typeof v === 'string') {
    const t = Date.parse(v);
    return Number.isNaN(t) ? null : t;
  }
  if (v && typeof v === 'object' && typeof (v as { seconds?: unknown }).seconds === 'number') {
    const h = v as { seconds: number; nanoseconds?: number };
    return h.seconds * 1000 + Math.floor((h.nanoseconds ?? 0) / 1e6);
  }
  return null;
}
