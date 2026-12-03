import {
  cleR2Fichier,
  DEFAUT_CONFIG_PORTAIL,
  PLAFOND_FICHIERS_JOUR_DOSSIER,
  PLAFOND_FICHIERS_JOUR_PRE_DOSSIER,
  PLAFOND_OCTETS_JOUR_DOSSIER,
  PLAFOND_OCTETS_JOUR_PRE_DOSSIER,
  plafondsDepotFichiers,
  STATUTS_DOSSIER_SANS_DEPOT,
  TAILLE_MAX_FICHIER,
} from '@diane/shared';
import { beforeEach, describe, expect, it } from 'vitest';

import type { Env } from '../src/env';
import { app } from '../src/app';
import { cheminCompteurDepots } from '../src/routes/fichiers';
import { jetonId, Simulateur } from './simulateur';

let sim: Simulateur;
let env: Env;
const URL_DOC = '/api/fichiers/d1/doc1';
const PDF = new TextEncoder().encode('%PDF-1.7\n% document fictif\n1 0 obj\n<<>>\nendobj\n%%EOF\n');

async function jeton(uid: string): Promise<string> {
  return jetonId({ uid, role: sim.lire(`utilisateurs/${uid}`)?.role as string, totp: true });
}

async function televerser(
  uid: string,
  corps: BodyInit,
  type: string,
  entetes: Record<string, string> = {},
): Promise<Response> {
  return app.request(
    URL_DOC,
    {
      method: 'PUT',
      headers: {
        authorization: `Bearer ${await jeton(uid)}`,
        'content-type': type,
        'x-nom-fichier': encodeURIComponent('Bail été 2026.pdf'),
        ...entetes,
      },
      body: corps,
      ...(corps instanceof ReadableStream ? { duplex: 'half' } : {}),
    } as RequestInit,
    env,
  );
}

const codeErreur = async (r: Response): Promise<string> =>
  ((await r.json()) as { erreur: { code: string } }).erreur.code;

beforeEach(async () => {
  sim = new Simulateur().installer();
  env = await sim.env();
  sim.utilisateur('int1', { role: 'intervenant' });
  sim.utilisateur('int2', { role: 'intervenant' });
  sim.poser('dossiers/d1', {
    numero: 'D-2026-FICTIF',
    statut: 'actif',
    referentId: 'int1',
    equipeIds: ['int1'],
    domaines: ['social'],
    consentement: { statut: 'valide', partageEquipe: true, partagePartenaires: false },
  });
  sim.poser('dossiers/d1/documents/doc1', {
    nom: 'Bail',
    sensibilite: 'administratif',
    visiblePortail: false,
    origine: 'equipe',
    statut: 'demande',
  });
  // Règles simulées : seule l'équipe du dossier lit ses documents.
  sim.regleLecture = (uid, chemin) => chemin.startsWith('dossiers/d1/') && uid === 'int1';
});

describe('téléversement', () => {
  it('type MIME interdit → 415, rien n’est stocké', async () => {
    const r = await televerser('int1', '<html></html>', 'text/html');
    expect(r.status).toBe(415);
    expect(await codeErreur(r)).toBe('type_fichier_refuse');
    expect(sim.r2.objets.size).toBe(0);
  });

  it('octets magiques ne correspondant pas au type → 415', async () => {
    const r = await televerser('int1', PDF, 'image/png');
    expect(r.status).toBe(415);
    expect(sim.r2.objets.size).toBe(0);
  });

  it('taille annoncée excessive → 413', async () => {
    const r = await televerser('int1', PDF, 'application/pdf', {
      'content-length': String(TAILLE_MAX_FICHIER + 1),
    });
    expect(r.status).toBe(413);
  });

  it('taille réelle excessive (flux sans Content-Length) → 413 pendant la lecture', async () => {
    const morceau = new Uint8Array(1024 * 1024);
    morceau.set(PDF);
    let envoyes = 0;
    const flux = new ReadableStream<Uint8Array>({
      pull(ctrl) {
        if (envoyes * morceau.byteLength > TAILLE_MAX_FICHIER) ctrl.close();
        else {
          ctrl.enqueue(morceau.slice());
          envoyes++;
        }
      },
    });
    const r = await televerser('int1', flux, 'application/pdf');
    expect(r.status).toBe(413);
    expect(await codeErreur(r)).toBe('fichier_trop_volumineux');
    expect(sim.r2.objets.size).toBe(0);
  });

  it('accès refusé par les règles → 404 (existence non révélée)', async () => {
    const r = await televerser('int2', PDF, 'application/pdf');
    expect(r.status).toBe(404);
    expect(sim.r2.objets.size).toBe(0);
  });

  it('téléversement valide : R2, empreinte SHA-256, métadonnées et audit', async () => {
    const r = await televerser('int1', PDF, 'application/pdf');
    expect(r.status).toBe(200);
    const corps = (await r.json()) as { fichier: { sha256: string; taille: number; nomOriginal: string } };
    const attendu = Buffer.from(await crypto.subtle.digest('SHA-256', PDF)).toString('hex');
    expect(corps.fichier.sha256).toBe(attendu);
    expect(corps.fichier.taille).toBe(PDF.byteLength);
    expect(corps.fichier.nomOriginal).toContain('Bail');
    expect(sim.r2.objets.has(cleR2Fichier('d1', 'doc1'))).toBe(true);
    expect(sim.lire('dossiers/d1/documents/doc1')).toMatchObject({
      statut: 'depose',
      deposePar: 'int1',
      fichier: { sha256: attendu, mime: 'application/pdf' },
    });
  });
});

describe('pièce refusée : nouveau fichier', () => {
  const poserRefusee = (): void => {
    sim.poser('dossiers/d1/documents/doc1', {
      nom: 'Bail',
      sensibilite: 'administratif',
      visiblePortail: true,
      origine: 'equipe',
      statut: 'refuse',
      motifRefus: 'Document illisible',
    });
  };

  it('par l’équipe : la pièce repasse à « déposé » et le motif est effacé', async () => {
    poserRefusee();
    const r = await televerser('int1', PDF, 'application/pdf');
    expect(r.status).toBe(200);
    const doc = sim.lire('dossiers/d1/documents/doc1')!;
    expect(doc).toMatchObject({ statut: 'depose', deposePar: 'int1' });
    expect(doc).not.toHaveProperty('motifRefus');
  });

  it('par la personne accompagnée : la pièce repasse à « déposé » et le motif est effacé', async () => {
    sim.utilisateur('ben1', { role: 'beneficiaire', dossierId: 'd1' });
    sim.poser('config/portail', { modules: DEFAUT_CONFIG_PORTAIL.modules });
    sim.poser('dossiers/d1', {
      numero: 'D-2026-FICTIF',
      statut: 'actif',
      referentId: 'int1',
      equipeIds: ['int1'],
      beneficiaireUid: 'ben1',
      domaines: ['social'],
      consentement: { statut: 'valide', partageEquipe: true, partagePartenaires: false },
    });
    poserRefusee();
    sim.regleLecture = (uid, chemin) =>
      chemin.startsWith('dossiers/d1/') && (uid === 'int1' || uid === 'ben1');
    const r = await televerser('ben1', PDF, 'application/pdf');
    expect(r.status).toBe(200);
    const doc = sim.lire('dossiers/d1/documents/doc1')!;
    expect(doc).toMatchObject({ statut: 'depose', deposePar: 'ben1' });
    expect(doc).not.toHaveProperty('motifRefus');
  });
});

describe('téléchargement', () => {
  beforeEach(async () => {
    expect((await televerser('int1', PDF, 'application/pdf')).status).toBe(200);
  });

  const telecharger = async (uid: string, requete = ''): Promise<Response> =>
    app.request(`${URL_DOC}${requete}`, { headers: { authorization: `Bearer ${await jeton(uid)}` } }, env);

  it('en-têtes sûrs ; pièce jointe par défaut ; audit du téléchargement', async () => {
    const r = await telecharger('int1');
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toBe('application/pdf');
    expect(r.headers.get('content-disposition')).toMatch(/^attachment; filename="Bail/);
    expect(r.headers.get('content-disposition')).toContain("filename*=UTF-8''");
    expect(r.headers.get('x-content-type-options')).toBe('nosniff');
    expect(r.headers.get('content-security-policy')).toBe("sandbox; default-src 'none'");
    expect(r.headers.get('cache-control')).toBe('private, no-store');
    expect(new Uint8Array(await r.arrayBuffer())).toEqual(PDF);
    const audits = sim.collection('audit').map((c) => sim.lire(c)!);
    const t = audits.find((a) => a.action === 'telechargement');
    expect(t).toMatchObject({ source: 'serveur', acteurId: 'int1' });
  });

  it('?apercu=1 → inline pour un PDF', async () => {
    const r = await telecharger('int1', '?apercu=1');
    expect(r.headers.get('content-disposition')).toMatch(/^inline;/);
    expect(r.headers.get('content-security-policy')).toBe("sandbox; default-src 'none'");
  });

  it('accès refusé → 404, aucun contenu', async () => {
    const r = await telecharger('int2');
    expect(r.status).toBe(404);
    expect(await r.text()).not.toContain('%PDF');
  });
});

describe('S-19 : objet R2 écrit seulement après validation des métadonnées', () => {
  it('échec R2 → métadonnées remises dans leur état antérieur, erreur renvoyée', async () => {
    const put = sim.r2.put.bind(sim.r2);
    sim.r2.put = () => Promise.reject(new Error('R2 indisponible'));
    const r = await televerser('int1', PDF, 'application/pdf');
    expect(r.status).toBeGreaterThanOrEqual(500);
    const meta = sim.lire('dossiers/d1/documents/doc1')!;
    expect(meta.fichier).toBeUndefined();
    expect(meta.statut).toBe('demande');
    sim.r2.put = put;
    expect((await televerser('int1', PDF, 'application/pdf')).status).toBe(200);
    expect(sim.r2.objets.has(cleR2Fichier('d1', 'doc1'))).toBe(true);
  });
});

describe('N-11 : dossier fermé et plafonds quotidiens de dépôt', () => {
  const compteur = () => cheminCompteurDepots('d1', Math.floor(Date.now() / 86_400_000));

  it('dossier clos, refusé ou archivé → 409, rien n’est stocké', async () => {
    for (const statut of STATUTS_DOSSIER_SANS_DEPOT) {
      sim.poser('dossiers/d1', { ...sim.lire('dossiers/d1')!, statut });
      const r = await televerser('int1', PDF, 'application/pdf');
      expect(r.status).toBe(409);
    }
    expect(sim.r2.objets.size).toBe(0);
    expect(sim.lire('dossiers/d1/documents/doc1')?.fichier).toBeUndefined();
  });

  it('dépôt accepté : compteur du jour incrémenté dans le même commit', async () => {
    expect((await televerser('int1', PDF, 'application/pdf')).status).toBe(200);
    expect(sim.lire(compteur())).toMatchObject({ fichiers: 1, octets: PDF.byteLength });
    expect(sim.lire(compteur())?.expireLe).toBeDefined();
    expect((await televerser('int1', PDF, 'application/pdf')).status).toBe(200);
    expect(sim.lire(compteur())).toMatchObject({ fichiers: 2, octets: 2 * PDF.byteLength });
  });

  it('nombre de fichiers du jour atteint → 429 quota_depasse, rien n’est stocké', async () => {
    sim.poser(compteur(), { fichiers: PLAFOND_FICHIERS_JOUR_DOSSIER, octets: 0 });
    const r = await televerser('int1', PDF, 'application/pdf');
    expect(r.status).toBe(429);
    expect(await codeErreur(r)).toBe('quota_depasse');
    expect(sim.r2.objets.size).toBe(0);
  });

  it('volume du jour dépassé → 429, rien n’est stocké', async () => {
    sim.poser(compteur(), { fichiers: 1, octets: PLAFOND_OCTETS_JOUR_DOSSIER - 10 });
    const r = await televerser('int1', PDF, 'application/pdf');
    expect(r.status).toBe(429);
    expect(sim.r2.objets.size).toBe(0);
  });

  it('plafond plus strict pour la personne accompagnée sur un pré-dossier', async () => {
    expect(plafondsDepotFichiers({ parBeneficiaire: true, statutDossier: 'pre_dossier' })).toEqual({
      fichiers: PLAFOND_FICHIERS_JOUR_PRE_DOSSIER,
      octets: PLAFOND_OCTETS_JOUR_PRE_DOSSIER,
    });
    expect(plafondsDepotFichiers({ parBeneficiaire: false, statutDossier: 'pre_dossier' }).fichiers).toBe(
      PLAFOND_FICHIERS_JOUR_DOSSIER,
    );
    sim.utilisateur('ben1', { role: 'beneficiaire', dossierId: 'd1' });
    sim.poser('config/portail', { modules: DEFAUT_CONFIG_PORTAIL.modules });
    sim.poser('dossiers/d1', {
      ...sim.lire('dossiers/d1')!,
      statut: 'pre_dossier',
      canal: 'portail',
      beneficiaireUid: 'ben1',
    });
    sim.poser('dossiers/d1/documents/doc1', {
      nom: 'Bail',
      sensibilite: 'administratif',
      visiblePortail: true,
      origine: 'portail',
      statut: 'demande',
    });
    sim.regleLecture = (uid, chemin) =>
      chemin.startsWith('dossiers/d1/') && (uid === 'int1' || uid === 'ben1');
    sim.poser(compteur(), { fichiers: PLAFOND_FICHIERS_JOUR_PRE_DOSSIER, octets: 0 });
    const r = await televerser('ben1', PDF, 'application/pdf');
    expect(r.status).toBe(429);
    // L'équipe, elle, dispose du plafond ordinaire.
    expect((await televerser('int1', PDF, 'application/pdf')).status).toBe(200);
  });
});
