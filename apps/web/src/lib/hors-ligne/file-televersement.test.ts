// @vitest-environment node
/**
 * File de téléversement : enchaînement des passages, migration du format, reprise périodique,
 * reprise à la visibilité et diffusion entre onglets. IndexedDB, l'API, Firestore, le réseau et
 * BroadcastChannel sont simulés ; le chiffrement utilise le vrai WebCrypto de Node.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const idb = vi.hoisted(() => {
  const magasins = new Map<string, Map<string, unknown>>();
  const magasin = (s: unknown): Map<string, unknown> => {
    const nom = String(s);
    let m = magasins.get(nom);
    if (!m) magasins.set(nom, (m = new Map()));
    return m;
  };
  return { magasins, magasin };
});

vi.mock('idb-keyval', () => ({
  createStore: (base: string, table: string) => `${base}/${table}`,
  get: (cle: string, s: unknown) => Promise.resolve(idb.magasin(s).get(cle)),
  set: (cle: string, valeur: unknown, s: unknown) => {
    idb.magasin(s).set(cle, valeur);
    return Promise.resolve();
  },
  del: (cle: string, s: unknown) => {
    idb.magasin(s).delete(cle);
    return Promise.resolve();
  },
  values: (s: unknown) => Promise.resolve([...idb.magasin(s).values()]),
  clear: (s: unknown) => {
    idb.magasin(s).clear();
    return Promise.resolve();
  },
}));

const api = vi.hoisted(() => {
  class ErreurApi extends Error {
    constructor(
      readonly code: string,
      message?: string,
    ) {
      super(message ?? `Erreur ${code}.`);
    }
  }
  return { ErreurApi, televerserFichier: vi.fn<(...args: unknown[]) => Promise<unknown>>() };
});

vi.mock('@/lib/api', () => api);
vi.mock('@/lib/firebase', () => ({ obtenirFirestore: () => ({}) }));
vi.mock('firebase/firestore', () => ({ waitForPendingWrites: () => Promise.resolve() }));

type Module = typeof import('./file-televersement');
type Stockage = typeof import('./stockage-file');
type Chiffrement = typeof import('./chiffrement');

const FILE = 'diane-televersements/file';

/** BroadcastChannel simulé, partagé par tous les « onglets » du test. */
class CanalSimule {
  static instances: CanalSimule[] = [];
  static envoyes: unknown[] = [];
  onmessage: ((evenement: MessageEvent) => void) | null = null;
  ferme = false;
  constructor(readonly nom: string) {
    CanalSimule.instances.push(this);
  }
  postMessage(message: unknown) {
    CanalSimule.envoyes.push(message);
    for (const autre of CanalSimule.instances) {
      if (autre !== this && !autre.ferme && autre.nom === this.nom)
        autre.onmessage?.({ data: message } as MessageEvent);
    }
  }
  close() {
    this.ferme = true;
  }
}

let mod: Module;
let stockage: Stockage;
let chiffrement: Chiffrement;
let reseau: { onLine: boolean };
let fenetre: EventTarget;
let documentSimule: EventTarget & { visibilityState: string };

beforeEach(async () => {
  idb.magasins.clear();
  api.televerserFichier.mockReset();
  api.televerserFichier.mockResolvedValue(undefined);
  CanalSimule.instances = [];
  CanalSimule.envoyes = [];
  reseau = { onLine: false };
  fenetre = new EventTarget();
  documentSimule = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  vi.stubGlobal('navigator', reseau);
  vi.stubGlobal('window', fenetre);
  vi.stubGlobal('document', documentSimule);
  vi.stubGlobal('BroadcastChannel', CanalSimule);
  vi.resetModules();
  mod = await import('./file-televersement');
  stockage = await import('./stockage-file');
  chiffrement = await import('./chiffrement');
});

afterEach(() => {
  mod.arreterFileTeleversement();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const stockes = () => [...idb.magasin(FILE).values()] as import('./stockage-file').ElementStocke[];
const nomsEnvoyes = () => api.televerserFichier.mock.calls.map((c) => c[3]);
const fichier = (texte: string) => new Blob([texte], { type: 'application/pdf' });

/** Laisse se terminer les opérations asynchrones en cours (WebCrypto, promesses), en temps réel. */
async function laisserFiler() {
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
  await vi.waitFor(() => expect(mod.etatFileTeleversement().enCours).toBe(false));
}

function differe() {
  let resoudre!: () => void;
  const promesse = new Promise<void>((r) => (resoudre = r));
  return { promesse, resoudre };
}

describe('format de stockage', () => {
  it('stocke le nom chiffré et l’envoie déchiffré', async () => {
    await mod.mettreEnFileTeleversement({
      dossierId: 'd1',
      documentId: 'a',
      blob: fichier('A'),
      nom: 'Bulletin de paie.pdf',
    });
    const [element] = stockes();
    expect(element).toMatchObject({ v: 2, id: 'd1/a', type: 'application/pdf', taille: 1 });
    expect(element).not.toHaveProperty('nom');
    expect(mod.etatFileTeleversement().elements.map((e) => e.nom)).toEqual(['Bulletin de paie.pdf']);

    reseau.onLine = true;
    await mod.viderFileTeleversement();
    expect(nomsEnvoyes()).toEqual(['Bulletin de paie.pdf']);
    expect(stockes()).toEqual([]);
  });

  it('migre au démarrage les éléments en clair sans perte, et les envoie', async () => {
    const cle = await chiffrement.obtenirCle();
    const contenu = await chiffrement.chiffrer(cle, new TextEncoder().encode('ancien').buffer, 'd1/x');
    idb.magasin(FILE).set('d1/x', {
      id: 'd1/x',
      dossierId: 'd1',
      documentId: 'x',
      nom: 'Avis d’imposition.pdf',
      type: 'application/pdf',
      taille: 6,
      ajouteLe: 1,
      tentatives: 1,
      erreur: 'Service indisponible.',
      bloque: false,
      ...contenu,
    });

    await mod.demarrerFileTeleversement(); // hors-ligne : lecture et migration seulement
    await vi.waitFor(() => expect(stockes()[0]).toHaveProperty('v', 2));
    const [migre] = stockes();
    expect(migre).not.toHaveProperty('nom');
    expect(migre).not.toHaveProperty('erreur');
    expect(migre).toMatchObject({ tentatives: 1, bloque: false, ajouteLe: 1 });
    expect(await stockage.lireLibelles(cle, migre!)).toEqual({
      nom: 'Avis d’imposition.pdf',
      erreur: 'Service indisponible.',
    });
    expect(mod.etatFileTeleversement().elements[0]).toMatchObject({
      nom: 'Avis d’imposition.pdf',
      erreur: 'Service indisponible.',
    });

    reseau.onLine = true;
    await mod.viderFileTeleversement();
    expect(nomsEnvoyes()).toEqual(['Avis d’imposition.pdf']);
    const envoye = api.televerserFichier.mock.calls[0]?.[2] as Blob;
    expect(await envoye.text()).toBe('ancien');
  });

  it('chiffre aussi le message d’erreur et le garde déchiffrable', async () => {
    await mod.mettreEnFileTeleversement({
      dossierId: 'd1',
      documentId: 'a',
      blob: fichier('A'),
      nom: 'a.pdf',
    });
    reseau.onLine = true;
    api.televerserFichier.mockRejectedValue(new api.ErreurApi('acces_refuse', 'Accès refusé à a.pdf.'));
    await mod.viderFileTeleversement();
    const [element] = stockes();
    expect(element).toMatchObject({ v: 2, bloque: true, tentatives: 1 });
    expect(JSON.stringify(element)).not.toContain('a.pdf');
    expect(mod.etatFileTeleversement().elements[0]).toMatchObject({
      nom: 'a.pdf',
      erreur: 'Accès refusé à a.pdf.',
    });
  });
});

describe('erreurs définitives N-11', () => {
  it.each([
    ['conflit', 'Ce dossier est clos.', 'Ce dossier est clos. Retirez ce fichier de la file'],
    ['quota_depasse', 'Plafond atteint.', 'Plafond atteint. Relancez l’envoi demain.'],
  ])('%s : bloqué dès le premier échec, sans reprise automatique', (code, message, attendu) => {
    const r = mod.classerErreurTeleversement(new api.ErreurApi(code, message), 1);
    expect(r.bloque).toBe(true);
    expect(r.interrompre).toBe(false);
    expect(r.message.startsWith(attendu)).toBe(true);
  });

  it('un échec transitoire reste repris automatiquement', () => {
    expect(mod.classerErreurTeleversement(new api.ErreurApi('service_indisponible'), 3).bloque).toBe(false);
  });

  it('un élément refusé pour dossier clos n’est plus renvoyé par les vidages automatiques', async () => {
    await mod.mettreEnFileTeleversement({
      dossierId: 'd1',
      documentId: 'a',
      blob: fichier('A'),
      nom: 'a.pdf',
    });
    reseau.onLine = true;
    api.televerserFichier.mockRejectedValue(new api.ErreurApi('conflit', 'Ce dossier est clos.'));
    await mod.viderFileTeleversement();
    await mod.viderFileTeleversement();
    expect(api.televerserFichier).toHaveBeenCalledTimes(1);
    expect(stockes()[0]).toMatchObject({ bloque: true, tentatives: 1 });
  });
});

describe('relance pendant un vidage', () => {
  it('enchaîne une repasse incluant l’élément relancé dès la fin du vidage courant', async () => {
    await mod.mettreEnFileTeleversement({
      dossierId: 'd1',
      documentId: 'a',
      blob: fichier('A'),
      nom: 'a.pdf',
    });
    await mod.mettreEnFileTeleversement({
      dossierId: 'd1',
      documentId: 'b',
      blob: fichier('B'),
      nom: 'b.pdf',
    });
    reseau.onLine = true;

    const envoiB = differe();
    let refuserA = true;
    api.televerserFichier.mockImplementation((_d, documentId) => {
      if (documentId === 'a')
        return refuserA ? Promise.reject(new api.ErreurApi('acces_refuse')) : Promise.resolve();
      return envoiB.promesse;
    });

    const vidage = mod.viderFileTeleversement();
    await vi.waitFor(() => expect(nomsEnvoyes()).toEqual(['a.pdf', 'b.pdf']));
    expect(stockes().find((e) => e.documentId === 'a')?.bloque).toBe(true);

    // L'utilisateur relance « a » alors que « b » est encore en cours d'envoi.
    refuserA = false;
    const relance = mod.relancerTeleversement('d1/a');
    await vi.waitFor(() => expect(stockes().find((e) => e.documentId === 'a')?.bloque).toBe(false));
    expect(mod.etatFileTeleversement().enCours).toBe(true);
    envoiB.resoudre();

    await relance;
    await vidage;
    expect(nomsEnvoyes()).toEqual(['a.pdf', 'b.pdf', 'a.pdf']);
    expect(stockes()).toEqual([]);
    expect(mod.etatFileTeleversement()).toEqual({ elements: [], enCours: false });
  });

  it('une mise en file pendant un vidage est envoyée dans la foulée', async () => {
    await mod.mettreEnFileTeleversement({
      dossierId: 'd1',
      documentId: 'a',
      blob: fichier('A'),
      nom: 'a.pdf',
    });
    reseau.onLine = true;
    const envoiA = differe();
    api.televerserFichier.mockImplementation((_d, documentId) =>
      documentId === 'a' ? envoiA.promesse : Promise.resolve(),
    );
    const vidage = mod.viderFileTeleversement();
    await vi.waitFor(() => expect(nomsEnvoyes()).toEqual(['a.pdf']));
    await mod.mettreEnFileTeleversement({
      dossierId: 'd1',
      documentId: 'c',
      blob: fichier('C'),
      nom: 'c.pdf',
    });
    envoiA.resoudre();
    await vidage;
    expect(nomsEnvoyes()).toEqual(['a.pdf', 'c.pdf']);
    expect(stockes()).toEqual([]);
  });

  it('ne recrée pas un élément abandonné pendant son envoi', async () => {
    await mod.mettreEnFileTeleversement({
      dossierId: 'd1',
      documentId: 'a',
      blob: fichier('A'),
      nom: 'a.pdf',
    });
    reseau.onLine = true;
    let rejeter!: (e: unknown) => void;
    api.televerserFichier.mockImplementation(() => new Promise((_r, j) => (rejeter = j)));
    const vidage = mod.viderFileTeleversement();
    await vi.waitFor(() => expect(nomsEnvoyes()).toEqual(['a.pdf']));
    await mod.retirerDeLaFile('d1/a');
    rejeter(new api.ErreurApi('service_indisponible'));
    await vidage;
    expect(stockes()).toEqual([]);
  });
});

describe('reprise automatique', () => {
  it('reprend les échecs transitoires après 60 s, 2 min, 4 min… puis s’arrête après le succès', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    await mod.mettreEnFileTeleversement({
      dossierId: 'd1',
      documentId: 'a',
      blob: fichier('A'),
      nom: 'a.pdf',
    });
    api.televerserFichier.mockRejectedValue(new api.ErreurApi('service_indisponible'));
    reseau.onLine = true;
    mod.demarrerFileTeleversement();
    await vi.waitFor(() => expect(api.televerserFichier).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(mod.etatFileTeleversement().enCours).toBe(false));

    // Le déclenchement lance un vidage asynchrone (WebCrypto) : on attend sa fin avant de poursuivre.
    const appelsApres = async (n: number) => {
      await vi.waitFor(() => expect(api.televerserFichier).toHaveBeenCalledTimes(n));
      await vi.waitFor(() => expect(mod.etatFileTeleversement().enCours).toBe(false));
    };

    await vi.advanceTimersByTimeAsync(59_999);
    expect(api.televerserFichier).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await appelsApres(2);

    await vi.advanceTimersByTimeAsync(119_999);
    expect(api.televerserFichier).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    await appelsApres(3);

    api.televerserFichier.mockResolvedValue(undefined);
    await vi.advanceTimersByTimeAsync(239_999);
    expect(api.televerserFichier).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(1);
    await appelsApres(4);
    await vi.waitFor(() => expect(mod.etatFileTeleversement().elements).toEqual([]));
    expect(stockes()).toEqual([]);

    await vi.advanceTimersByTimeAsync(60 * 60_000);
    await laisserFiler();
    expect(api.televerserFichier).toHaveBeenCalledTimes(4);
  });

  it('n’arme pas de reprise hors-ligne et reprend au retour du réseau', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    await mod.mettreEnFileTeleversement({
      dossierId: 'd1',
      documentId: 'a',
      blob: fichier('A'),
      nom: 'a.pdf',
    });
    api.televerserFichier.mockRejectedValue(new api.ErreurApi('service_indisponible'));
    reseau.onLine = true;
    mod.demarrerFileTeleversement();
    await vi.waitFor(() => expect(api.televerserFichier).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(mod.etatFileTeleversement().enCours).toBe(false));

    reseau.onLine = false;
    fenetre.dispatchEvent(new Event('offline'));
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    await laisserFiler();
    expect(api.televerserFichier).toHaveBeenCalledTimes(1);

    reseau.onLine = true;
    api.televerserFichier.mockResolvedValue(undefined);
    fenetre.dispatchEvent(new Event('online'));
    await vi.waitFor(() => expect(api.televerserFichier).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(stockes()).toEqual([]));
  });

  it('reprend quand la page redevient visible, plus après l’arrêt', async () => {
    await mod.mettreEnFileTeleversement({
      dossierId: 'd1',
      documentId: 'a',
      blob: fichier('A'),
      nom: 'a.pdf',
    });
    // Attendre le premier passage : sinon il peut se terminer APRÈS le retour du réseau simulé ci-dessous
    // et envoyer le fichier (WebCrypto s'exécute hors du fil principal — Q-31).
    await mod.demarrerFileTeleversement(); // hors-ligne : le vidage initial ne fait rien
    await laisserFiler();
    // Réseau revenu sans événement `online` (appareil en veille, onglet en arrière-plan…).
    reseau.onLine = true;
    documentSimule.visibilityState = 'hidden';
    documentSimule.dispatchEvent(new Event('visibilitychange'));
    await laisserFiler();
    expect(api.televerserFichier).not.toHaveBeenCalled();

    mod.arreterFileTeleversement();
    documentSimule.visibilityState = 'visible';
    documentSimule.dispatchEvent(new Event('visibilitychange'));
    await laisserFiler();
    expect(api.televerserFichier).not.toHaveBeenCalled();

    mod.demarrerFileTeleversement();
    await vi.waitFor(() => expect(api.televerserFichier).toHaveBeenCalledTimes(1)); // vidage au démarrage
    await vi.waitFor(() => expect(stockes()).toEqual([]));
  });

  it('vide la file au retour visible de la page', async () => {
    await mod.mettreEnFileTeleversement({
      dossierId: 'd1',
      documentId: 'a',
      blob: fichier('A'),
      nom: 'a.pdf',
    });
    await mod.demarrerFileTeleversement(); // hors-ligne : le vidage initial ne fait rien
    await laisserFiler();
    reseau.onLine = true;
    documentSimule.dispatchEvent(new Event('visibilitychange'));
    await vi.waitFor(() => expect(api.televerserFichier).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(stockes()).toEqual([]));
  });
});

describe('diffusion entre onglets', () => {
  it('signale les changements par un message sans donnée', async () => {
    await mod.demarrerFileTeleversement();
    await mod.mettreEnFileTeleversement({
      dossierId: 'd1',
      documentId: 'a',
      blob: fichier('A'),
      nom: 'Secret.pdf',
    });
    await mod.retirerDeLaFile('d1/a');
    expect(CanalSimule.envoyes.length).toBeGreaterThanOrEqual(2);
    for (const m of CanalSimule.envoyes) expect(m).toEqual({ type: 'file-modifiee' });
    expect(JSON.stringify(CanalSimule.envoyes)).not.toContain('Secret');
  });

  it('relit IndexedDB et notifie ses abonnés quand un autre onglet signale un changement', async () => {
    await mod.demarrerFileTeleversement();
    await vi.waitFor(() => expect(CanalSimule.instances).toHaveLength(1));
    const autreOnglet = new CanalSimule('diane-file-televersement');

    // Un autre onglet écrit dans IndexedDB (même origine, même clé) puis prévient.
    const cle = await chiffrement.obtenirCle();
    const contenu = await chiffrement.chiffrer(cle, new TextEncoder().encode('X').buffer, 'd1/x');
    const element = await stockage.construireElementV2(
      cle,
      {
        id: 'd1/x',
        dossierId: 'd1',
        documentId: 'x',
        type: 'application/pdf',
        taille: 1,
        ajouteLe: 1,
        tentatives: 0,
        bloque: false,
      },
      { nom: 'x.pdf', erreur: null },
      contenu,
    );
    idb.magasin(FILE).set('d1/x', element);
    expect(mod.etatFileTeleversement().elements).toEqual([]);

    const avant = mod.etatFileTeleversement();
    autreOnglet.postMessage({ type: 'file-modifiee' });
    await vi.waitFor(() => expect(mod.etatFileTeleversement().elements.map((e) => e.nom)).toEqual(['x.pdf']));
    expect(mod.etatFileTeleversement()).not.toBe(avant); // nouvel instantané publié aux abonnés

    // Après l'arrêt, le canal est fermé.
    mod.arreterFileTeleversement();
    expect(CanalSimule.instances[0]?.ferme).toBe(true);
  });

  it('fonctionne sans BroadcastChannel (repli silencieux)', async () => {
    vi.stubGlobal('BroadcastChannel', undefined);
    await mod.demarrerFileTeleversement();
    await mod.mettreEnFileTeleversement({
      dossierId: 'd1',
      documentId: 'a',
      blob: fichier('A'),
      nom: 'a.pdf',
    });
    expect(mod.etatFileTeleversement().elements).toHaveLength(1);
    expect(CanalSimule.envoyes).toEqual([]);
  });
});
