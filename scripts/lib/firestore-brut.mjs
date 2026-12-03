/**
 * Accès « brut » à Firestore pour la sauvegarde et la restauration : les champs sont conservés dans leur
 * représentation REST (`Value`) d'origine, sans décodage, pour un aller-retour sans perte (entiers et
 * réels distingués, horodatages à la nanoseconde, octets, références, points géographiques).
 *
 * Réutilise apps/api/src/lib/firestore.ts (chemins, `Firestore`) et google.ts (jeton du compte de service)
 * via scripts/lib/charger-ts.mjs, comme les autres scripts d'exploitation.
 */
import { readFileSync } from 'node:fs';

import { cheminModule } from './charger-ts.mjs';

const { Firestore } = await import(cheminModule('apps', 'api', 'src', 'lib', 'firestore.ts'));
const { analyserCompteService, jetonAccesGoogle } = await import(
  cheminModule('apps', 'api', 'src', 'lib', 'google.ts')
);

export class ErreurRest extends Error {
  constructor(http, statut, message) {
    super(message);
    this.http = http;
    this.statut = statut;
  }
}

/**
 * Connexion : émulateur (FIRESTORE_EMULATOR_HOST, `projet` obligatoire) ou compte de service
 * (GOOGLE_APPLICATION_CREDENTIALS ; projet par défaut = project_id du compte).
 */
export function connecter({ projet }) {
  const emu = process.env.FIRESTORE_EMULATOR_HOST;
  let jeton;
  if (emu) {
    if (!projet) throw new Error('--projet est obligatoire avec l’émulateur.');
    jeton = () => 'owner';
  } else {
    const chemin = process.env.GOOGLE_APPLICATION_CREDENTIALS;
    if (!chemin)
      throw new Error('GOOGLE_APPLICATION_CREDENTIALS doit désigner le fichier JSON du compte de service.');
    let compte;
    try {
      compte = analyserCompteService(readFileSync(chemin, 'utf8'));
    } catch (e) {
      throw new Error(`compte de service illisible (${e.message}).`, { cause: e });
    }
    projet ??= compte.project_id;
    if (!projet) throw new Error('--projet est obligatoire (project_id absent du compte de service).');
    jeton = () => jetonAccesGoogle(compte);
  }
  const urlBase = emu ? `http://${emu}/v1` : 'https://firestore.googleapis.com/v1';
  const fs = new Firestore({ projectId: projet, jeton, urlBase });
  return new FirestoreBrut(fs, urlBase, jeton, Boolean(emu));
}

const attendre = (ms) => new Promise((ok) => setTimeout(ok, ms));

export class FirestoreBrut {
  constructor(fs, urlBase, jeton, emulateur) {
    this.fs = fs;
    this.urlBase = urlBase;
    this.jeton = jeton;
    this.emulateur = emulateur;
    this.projet = fs.projectId;
  }

  /** Appel REST avec reprise exponentielle sur 429 / 5xx (quotas, indisponibilité passagère). */
  async appeler(methode, chemin, corps) {
    for (let tentative = 0; ; tentative++) {
      const rep = await fetch(`${this.urlBase}/${chemin}`, {
        method: methode,
        headers: {
          authorization: `Bearer ${await this.jeton()}`,
          ...(corps !== undefined ? { 'content-type': 'application/json' } : {}),
        },
        ...(corps !== undefined ? { body: JSON.stringify(corps) } : {}),
      });
      if (rep.ok) return rep.json();
      let statut = 'UNKNOWN';
      let message = `Firestore HTTP ${rep.status}`;
      try {
        const e = await rep.json();
        const err = Array.isArray(e) ? e[0]?.error : e.error;
        statut = err?.status ?? statut;
        if (err?.message) message += ` ${statut} : ${err.message}`;
      } catch {
        /* corps non JSON */
      }
      if ((rep.status === 429 || rep.status >= 500) && tentative < 6) {
        await attendre(Math.min(30_000, 500 * 2 ** tentative));
        continue;
      }
      throw new ErreurRest(rep.status, statut, message);
    }
  }

  /**
   * Parcourt TOUS les documents de la base (collections racines et sous-collections, à toute profondeur),
   * par pages triées par nom. Produit `{ chemin, champs, creeLe, majLe }`.
   *
   * Méthode principale : requête « sans genre » sur tous les descendants de la racine (celle qu'emploie
   * la suppression récursive des SDK d'administration). Repli (`parcours: 'recursif'`, ou automatique si
   * la requête est refusée) : listCollectionIds + liste des documents, y compris les documents « absents »
   * qui ne portent que des sous-collections.
   */
  async *documents({ taillePage = 500, parcours = 'requete' } = {}) {
    if (parcours === 'requete') {
      try {
        yield* this.parRequete(taillePage);
        return;
      } catch (e) {
        if (!(e instanceof ErreurRest) || e.http !== 400 || e.premierePage !== true) throw e;
        console.warn('Requête sur tous les descendants refusée : parcours récursif (plus lent).');
      }
    }
    yield* this.parListe(this.fs.racine, taillePage);
  }

  async *parRequete(taillePage) {
    let dernier = null;
    for (;;) {
      const structuredQuery = {
        from: [{ allDescendants: true }],
        orderBy: [{ field: { fieldPath: '__name__' }, direction: 'ASCENDING' }],
        limit: taillePage,
        ...(dernier ? { startAt: { values: [{ referenceValue: dernier }], before: false } } : {}),
      };
      let r;
      try {
        r = await this.appeler('POST', `${this.fs.racine}:runQuery`, { structuredQuery });
      } catch (e) {
        if (e instanceof ErreurRest && dernier === null) e.premierePage = true;
        throw e;
      }
      const docs = r.filter((x) => x.document).map((x) => x.document);
      for (const d of docs) yield this.versEntree(d);
      if (docs.length < taillePage) return;
      dernier = docs[docs.length - 1].name;
    }
  }

  async *parListe(parentNom, taillePage) {
    for (const id of await this.idsCollections(parentNom)) {
      let jeton = '';
      do {
        const q = new URLSearchParams({ pageSize: String(Math.min(taillePage, 300)), showMissing: 'true' });
        if (jeton) q.set('pageToken', jeton);
        const r = await this.appeler('GET', `${parentNom}/${encodeURIComponent(id)}?${q}`);
        for (const d of r.documents ?? []) {
          if (d.createTime) yield this.versEntree(d);
          yield* this.parListe(d.name, taillePage);
        }
        jeton = r.nextPageToken ?? '';
      } while (jeton);
    }
  }

  async idsCollections(parentNom) {
    const ids = [];
    let pageToken = '';
    do {
      const r = await this.appeler('POST', `${parentNom}:listCollectionIds`, {
        pageSize: 300,
        ...(pageToken ? { pageToken } : {}),
      });
      ids.push(...(r.collectionIds ?? []));
      pageToken = r.nextPageToken ?? '';
    } while (pageToken);
    return ids;
  }

  versEntree(d) {
    return {
      chemin: this.fs.chemin(d.name),
      champs: d.fields ?? {},
      creeLe: d.createTime,
      majLe: d.updateTime,
    };
  }

  /** Vrai si la base contient au moins un document (toutes profondeurs). */
  async estVide() {
    for await (const _ of this.documents({ taillePage: 1 })) return false;
    return true;
  }

  /**
   * Écrit des documents bruts par lots atomiques (≤ 200 écritures et ≤ 8 Mo par lot).
   * `ecraser` : faux → précondition « n'existe pas » (échec si le document existe) ; vrai → remplacement.
   */
  async ecrire(entrees, { ecraser = false, surLot } = {}) {
    let lot = [];
    let taille = 0;
    let total = 0;
    const valider = async () => {
      if (!lot.length) return;
      await this.appeler('POST', `${this.fs.racine}:commit`, { writes: lot });
      total += lot.length;
      surLot?.(total);
      lot = [];
      taille = 0;
    };
    for await (const e of entrees) {
      const w = {
        update: { name: this.fs.nom(e.chemin), fields: e.champs },
        ...(ecraser ? {} : { currentDocument: { exists: false } }),
      };
      const t = JSON.stringify(w).length;
      if (lot.length >= 200 || (lot.length && taille + t > 8_000_000)) await valider();
      lot.push(w);
      taille += t;
    }
    await valider();
    return total;
  }
}
