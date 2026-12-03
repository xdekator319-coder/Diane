/**
 * POST /api/portail/fusion — rattachement d'un pré-dossier (doublon d'une personne déjà suivie) à un dossier
 * existant, par un membre du personnel habilité à valider les pré-dossiers ET à piloter le dossier cible
 * (`dossier.piloter` avec `pilotage: 'validation_pre_dossier'` sur le pré-dossier, `pilotage: 'statut'` sur la
 * cible : l'accueil seul ne peut pas fusionner, S-01 c). Cible `clos`, `archive`, `refuse` ou `pre_dossier`
 * refusée (Q-05).
 *
 * Compte du portail (S-01 b, N-01, N-02) : décidé AVANT tout déplacement. Le compte n'est rattaché à la
 * cible que si la cible n'a pas déjà de compte et que l'adresse du compte, VÉRIFIÉE, est celle de la fiche
 * cible (sans casse ni espaces) ; il est alors repris en main dans la même opération (mot de passe aléatoire,
 * sessions révoquées, lien de définition du mot de passe envoyé à l'adresse ; un échec annule la fusion de
 * cet appel). Aucune attestation du personnel ne remplace ce contrôle. Sinon le compte est détaché (plus
 * aucun dossier visible) : l'intervenant passera par « Accès au portail » à l'adresse de la fiche.
 *
 * Ce que la fusion apporte à la cible dépend de cette décision (N-03, N-04, N-05) :
 *
 * | Élément                              | Compte rattaché                     | Compte détaché                         |
 * | ------------------------------------ | ----------------------------------- | -------------------------------------- |
 * | Pièces                               | déplacées, visibilité conservée     | déplacées, `visiblePortail: false`     |
 * | Messages                             | déplacés (création, sans écraser)   | laissés dans le pré-dossier refusé     |
 * | Consentement (pièces et résumé)      | recopiés, résumé le plus restrictif | laissés dans le pré-dossier            |
 * | Rendez-vous réservés en ligne actifs | repris (`rendezVousRepris`)         | annulés, créneau libéré (`…Annules`)   |
 * | Autres rendez-vous                   | rattachés à la cible                | rattachés, masqués au portail          |
 * | Foyer, besoins exprimés              | recopiés (`fusionDepuis`)           | recopiés (`fusionDepuis`)              |
 *
 * 1. Pièces : métadonnées recréées sous la cible (même identifiant, `fusionDepuis`), objets R2 copiés
 *    `dossiers/{pre}/{doc}` → `dossiers/{cible}/{doc}` puis supprimés de la source APRÈS validation du commit.
 *    Au plus `MAX_PIECES_PAR_APPEL` pièces par appel : au-delà, `{ termine: false }` et le client rappelle.
 * 1 bis. Messages (`messages`, Q-07), compte rattaché seulement, par lots de `MAX_MESSAGES_PAR_APPEL`.
 * 2. Une fois tout déplacé : copies, rendez-vous, lien du compte (`beneficiaireUid` de la cible,
 *    `utilisateurs/{uid}.dossierId`, `jetonsValidesApres`) ; pré-dossier passé à `refuse` avec `fusionneVers`
 *    (et sans `beneficiaireUid`) ; journal d'audit sur les deux dossiers.
 *
 * Sous-requêtes (pire cas) : authentification ≤ 3, lecture 1, compte 1, inventaire 1, R2 2 × 8 + 1,
 * commits 2, requêtes finales 5, créneaux 1, reprise du compte 2-3 → ≈ 36.
 */
import {
  cleR2Fichier,
  estPersonnel,
  ID_SUR,
  peut,
  reponseFusionPreDossierSchema,
  requeteFusionPreDossierSchema,
  type ContextePermission,
} from '@diane/shared';
import { Hono } from 'hono';

import type { AppEnv } from '../env';
import { ecritureAudit } from '../lib/audit';
import { authentifier } from '../lib/auth';
import { contexteDossier, dossierDepuisDoc } from '../lib/dossiers';
import { ErreurHttp } from '../lib/erreurs';
import { ErreurFirestore, HEURE_SERVEUR, SUPPRIMER, type DocFs, type Ecriture } from '../lib/firestore';
import { ecritureNotification } from '../lib/notifications';
import { normaliserCourriel, prendrePossessionCompte } from '../lib/rattachement';
import { firestoreServeur, identiteServeur } from '../lib/services';
import { lireJson } from '../lib/validation';

export const routesFusion = new Hono<AppEnv>();

/** Pièces déplacées au plus par appel (2 opérations R2 chacune + 1 suppression groupée). */
export const MAX_PIECES_PAR_APPEL = 8;
/** Messages déplacés au plus par appel (création + suppression : 2 écritures chacun). */
export const MAX_MESSAGES_PAR_APPEL = 150;

/** Statuts d'un rendez-vous encore à venir. */
const STATUTS_RDV_ACTIFS = ['planifie', 'confirme'];

const reponse = (
  documentsDeplaces: number,
  termine: boolean,
  o: { compteRattache?: boolean; rendezVousAnnules?: number; rendezVousRepris?: number } = {},
) =>
  reponseFusionPreDossierSchema.parse({
    ok: true,
    documentsDeplaces,
    termine,
    ...(o.compteRattache !== undefined ? { compteRattache: o.compteRattache } : {}),
    rendezVousAnnules: o.rendezVousAnnules ?? 0,
    rendezVousRepris: o.rendezVousRepris ?? 0,
  });

interface ResumeConsentement {
  statut?: unknown;
  partageEquipe?: unknown;
  partagePartenaires?: unknown;
  expireLe?: unknown;
  pieceId?: unknown;
}

const pieceSure = (v: unknown): string | undefined =>
  typeof v === 'string' && v.length <= 128 && ID_SUR.test(v) ? v : undefined;

/**
 * Résumé `consentement` de la cible après fusion (Q-06) : un retrait de la cible est conservé ; sinon, parmi
 * les consentements valides, le plus restrictif l'emporte (ET des partages, échéance la plus proche).
 * `pieceId` (N-09) : la pièce de la cible si elle fonde déjà un statut valide, sinon celle du pré-dossier
 * (recopiée sous le même identifiant), à défaut `pieceRepli` (première pièce recopiée non révoquée).
 */
export function fusionnerResumesConsentement(
  cible: ResumeConsentement | undefined,
  pre: ResumeConsentement | undefined,
  pieceRepli?: string,
): Record<string, unknown> | null {
  if (cible?.statut === 'retire') return null;
  const valides = [cible, pre].filter((r): r is ResumeConsentement => r?.statut === 'valide');
  if (valides.length === 0) return null;
  const echeances = valides
    .map((r) => r.expireLe)
    .filter((e): e is string => typeof e === 'string')
    .sort();
  const pieceCible = cible?.statut === 'valide' ? pieceSure(cible.pieceId) : undefined;
  const piecePre = pre?.statut === 'valide' ? (pieceSure(pre.pieceId) ?? pieceRepli) : undefined;
  const pieceId = pieceCible ?? piecePre;
  return {
    statut: 'valide',
    partageEquipe: valides.every((r) => r.partageEquipe === true),
    partagePartenaires: valides.every((r) => r.partagePartenaires === true),
    ...(echeances[0] ? { expireLe: echeances[0] } : {}),
    ...(pieceId ? { pieceId } : {}),
  };
}

const chaines = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.length > 0) : [];

routesFusion.post('/', authentifier(), async (c) => {
  const corps = await lireJson(c, requeteFusionPreDossierSchema);
  const a = c.var.acteur;
  if (!estPersonnel(a.role)) throw new ErreurHttp('acces_refuse');
  if (corps.preDossierId === corps.dossierCibleId) {
    throw new ErreurHttp('requete_invalide', 'Le pré-dossier et le dossier cible doivent être différents.');
  }
  const fs = firestoreServeur(c.env);
  const cheminPre = `dossiers/${corps.preDossierId}`;
  const cheminCible = `dossiers/${corps.dossierCibleId}`;
  const lus = await fs.lireLot([cheminPre, cheminCible]);
  const docPre = lus.get(cheminPre);
  const docCible = lus.get(cheminCible);
  if (!docPre || !docCible) throw new ErreurHttp('introuvable', 'Dossier introuvable.');
  const pre = dossierDepuisDoc(docPre);
  const cible = dossierDepuisDoc(docCible);

  const securite = c.var.configSecurite;
  const ctx = (d: typeof pre): ContextePermission => ({
    ...contexteDossier(d, { securite }),
    pilotage: 'validation_pre_dossier',
  });
  if (!peut(a, 'dossier.lireBase', ctx(pre)) || !peut(a, 'dossier.lireBase', ctx(cible))) {
    throw new ErreurHttp('introuvable', 'Dossier introuvable.');
  }
  if (
    !peut(a, 'dossier.piloter', ctx(pre)) ||
    !peut(a, 'dossier.piloter', ctx(cible)) ||
    // S-01 c : fusionner modifie la cible (consentement, compte, rendez-vous) → pilotage complet requis.
    !peut(a, 'dossier.piloter', { ...contexteDossier(cible, { securite }), pilotage: 'statut' })
  ) {
    throw new ErreurHttp(
      'acces_refuse',
      'La fusion est réservée aux personnes qui pilotent le dossier cible.',
    );
  }

  if (pre.statut !== 'pre_dossier') {
    // Rappel après une fusion terminée : réponse idempotente.
    if (pre.statut === 'refuse' && pre.donnees.fusionneVers === cible.id) return c.json(reponse(0, true));
    throw new ErreurHttp('conflit', 'Seul un pré-dossier peut être fusionné.');
  }
  if (['pre_dossier', 'refuse', 'clos', 'archive'].includes(cible.statut)) {
    throw new ErreurHttp('conflit', 'Le dossier cible doit être un dossier validé et ouvert.');
  }
  const uid = pre.beneficiaireUid;
  const idt = identiteServeur(c.env);

  // --- Compte du portail : rattacher ou détacher (N-02), décidé avant tout déplacement --------------------
  let rattacher = false;
  /** Compte lié pour la première fois à la cible : reprise en main obligatoire (N-01). */
  let courrielAReprendre: string | null = null;
  if (uid) {
    if (cible.beneficiaireUid === uid) {
      rattacher = true;
    } else if (!cible.beneficiaireUid) {
      const compte = await idt.lire(uid);
      const courrielCible = normaliserCourriel(
        (cible.donnees.coordonnees as { courriel?: unknown } | undefined)?.courriel,
      );
      rattacher =
        !!compte &&
        compte.courrielVerifie &&
        courrielCible !== '' &&
        normaliserCourriel(compte.courriel) === courrielCible;
      if (rattacher && compte?.courriel) courrielAReprendre = compte.courriel;
      else rattacher = false;
    }
  }

  // --- 1. Pièces --------------------------------------------------------------------------------
  const pieces = await fs.requete(
    { collection: 'documents', limite: MAX_PIECES_PAR_APPEL + 1 },
    { parent: cheminPre },
  );
  const lot = pieces.slice(0, MAX_PIECES_PAR_APPEL);
  const sourcesR2: string[] = [];
  const deplacements: Ecriture[] = [];
  for (const p of lot) {
    if (p.donnees.fichier) {
      const src = cleR2Fichier(pre.id, p.id);
      const objet = await c.env.DOCUMENTS.get(src);
      if (objet) {
        await c.env.DOCUMENTS.put(cleR2Fichier(cible.id, p.id), await objet.arrayBuffer(), {
          httpMetadata: objet.httpMetadata,
          customMetadata: objet.customMetadata,
        });
        sourcesR2.push(src);
      }
    }
    deplacements.push(
      {
        type: 'creer',
        chemin: `${cheminCible}/documents/${p.id}`,
        donnees: {
          ...p.donnees,
          // N-04 : déposée par un compte non rattaché → jamais visible au portail de la cible.
          ...(rattacher ? {} : { visiblePortail: false }),
          fusionDepuis: pre.id,
          modifieLe: HEURE_SERVEUR,
          modifiePar: a.uid,
        },
      },
      { type: 'supprimer', chemin: p.chemin },
    );
  }
  if (deplacements.length > 0) {
    try {
      await fs.ecrireLot(deplacements);
    } catch (e) {
      if (e instanceof ErreurFirestore && e.estConflit) {
        throw new ErreurHttp('conflit', 'Les pièces ont été modifiées entre-temps. Réessayez.');
      }
      throw e;
    }
    // Sources supprimées seulement après le commit : un échec laisse une copie, jamais une perte.
    if (sourcesR2.length > 0) await c.env.DOCUMENTS.delete(sourcesR2);
  }
  if (pieces.length > MAX_PIECES_PAR_APPEL) return c.json(reponse(lot.length, false));

  // --- 1 bis. Messages (Q-07) : compte rattaché seulement (N-04) -------------------------------------
  if (rattacher) {
    const messages = await fs.requete(
      { collection: 'messages', limite: MAX_MESSAGES_PAR_APPEL + 1 },
      { parent: cheminPre },
    );
    if (messages.length > 0) {
      const lotMessages = messages.slice(0, MAX_MESSAGES_PAR_APPEL);
      try {
        await fs.ecrireLot(
          lotMessages.flatMap((m): Ecriture[] => [
            // Création stricte : un message déjà présent dans la cible n'est jamais écrasé.
            {
              type: 'creer',
              chemin: `${cheminCible}/messages/${m.id}`,
              donnees: { ...m.donnees, fusionDepuis: pre.id },
            },
            { type: 'supprimer', chemin: m.chemin },
          ]),
        );
      } catch (e) {
        if (e instanceof ErreurFirestore && e.estConflit) {
          throw new ErreurHttp(
            'conflit',
            'Un message du pré-dossier existe déjà dans le dossier cible : fusion interrompue.',
          );
        }
        throw e;
      }
      if (messages.length > MAX_MESSAGES_PAR_APPEL) return c.json(reponse(lot.length, false));
    }
  }

  // --- 2. Consentement, besoins exprimés, rendez-vous, lien du compte, clôture du pré-dossier ---------
  const [consentements, evaluations, rdv, foyer, piecesCible] = await Promise.all([
    rattacher
      ? fs.requete({ collection: 'consentements', limite: 20 }, { parent: cheminPre })
      : Promise.resolve([] as DocFs[]),
    fs.requete(
      { collection: 'evaluations', filtres: [['autoEvaluation', '==', true]], limite: 5 },
      { parent: cheminPre },
    ),
    fs.requete({ collection: 'rendezVous', filtres: [['dossierId', '==', pre.id]], limite: 100 }),
    fs.requete({ collection: 'foyer', limite: 30 }, { parent: cheminPre }),
    // Pièces déjà déplacées par un appel antérieur alors que le compte était rattachable : rattrapage.
    rattacher
      ? Promise.resolve([] as DocFs[])
      : fs.requete(
          {
            collection: 'documents',
            filtres: [['fusionDepuis', '==', pre.id]],
            champs: ['visiblePortail'],
            limite: 200,
          },
          { parent: cheminCible },
        ),
  ]);

  const ecritures: Ecriture[] = [];
  for (const [col, docs] of [
    ['consentements', consentements],
    ['evaluations', evaluations],
    ['foyer', foyer],
  ] as const) {
    for (const d of docs) {
      ecritures.push({
        type: 'remplacer',
        chemin: `${cheminCible}/${col}/${d.id}`,
        donnees: { ...d.donnees, fusionDepuis: pre.id },
      });
    }
  }
  for (const p of piecesCible) {
    if (p.donnees.visiblePortail === false) continue;
    ecritures.push({
      type: 'modifier',
      chemin: p.chemin,
      champs: { visiblePortail: false, modifieLe: HEURE_SERVEUR, modifiePar: a.uid },
    });
  }

  // N-03 : rendez-vous réservés en ligne depuis le pré-dossier.
  let rendezVousAnnules = 0;
  let rendezVousRepris = 0;
  const reserveActif = (r: DocFs): boolean =>
    r.donnees.reserveEnLigne === true && STATUTS_RDV_ACTIFS.includes(String(r.donnees.statut));
  const annules = rattacher ? [] : rdv.filter(reserveActif);
  const creneaux = await (async () => {
    const chemins = [
      ...new Set(
        annules
          .map((r) => r.donnees.creneauId)
          .filter((x): x is string => typeof x === 'string' && ID_SUR.test(x))
          .map((x) => `creneaux/${x}`),
      ),
    ];
    return chemins.length > 0 ? fs.lireLot(chemins) : new Map<string, DocFs | null>();
  })();
  for (const r of rdv) {
    if (!rattacher && reserveActif(r)) {
      // Compte détaché : la réservation faite par un tiers non vérifié est annulée et le créneau libéré ;
      // elle reste rattachée au pré-dossier refusé (jamais au dossier réel).
      ecritures.push({
        type: 'modifier',
        chemin: r.chemin,
        champs: {
          statut: 'annule',
          beneficiaireUid: null,
          visiblePortail: false,
          modifieLe: HEURE_SERVEUR,
          modifiePar: a.uid,
        },
        precondition: { majLe: r.majLe },
      });
      const creneauId = r.donnees.creneauId;
      const creneau = typeof creneauId === 'string' ? creneaux.get(`creneaux/${creneauId}`) : null;
      if (creneau && creneau.donnees.rendezVousId === r.id) {
        ecritures.push({
          type: 'modifier',
          chemin: creneau.chemin,
          champs: { statut: 'libre', rendezVousId: SUPPRIMER, modifieLe: HEURE_SERVEUR, modifiePar: a.uid },
          precondition: { majLe: creneau.majLe },
        });
      }
      for (const intervenant of chaines(r.donnees.intervenantIds).slice(0, 10)) {
        ecritures.push(
          ecritureNotification({
            destinataireId: intervenant,
            type: 'systeme',
            titre: `Rendez-vous réservé en ligne annulé (pré-dossier ${pre.numero} fusionné)`,
            corps: 'L’identité de la personne n’a pas pu être établie : le créneau a été libéré.',
            lien: '/agenda/',
          }),
        );
      }
      rendezVousAnnules++;
      continue;
    }
    if (rattacher && reserveActif(r)) rendezVousRepris++;
    ecritures.push({
      type: 'modifier',
      chemin: r.chemin,
      champs: {
        dossierId: cible.id,
        dossierNumero: cible.numero,
        // Compte non rattaché : le rendez-vous n'est plus visible au portail (S-01 b).
        ...(uid && rattacher ? { beneficiaireUid: uid } : { beneficiaireUid: null, visiblePortail: false }),
        modifieLe: HEURE_SERVEUR,
        modifiePar: a.uid,
      },
    });
  }

  // N-05 : le consentement du pré-dossier n'est repris que si le compte est rattaché.
  const pieceRepli = consentements.find((d) => !d.donnees.revocation)?.id;
  const resume = rattacher
    ? fusionnerResumesConsentement(
        cible.donnees.consentement as ResumeConsentement | undefined,
        pre.donnees.consentement as ResumeConsentement | undefined,
        pieceRepli,
      )
    : null;
  ecritures.push({
    type: 'modifier',
    chemin: cheminCible,
    champs: {
      ...(uid && rattacher ? { beneficiaireUid: uid } : {}),
      ...(resume ? { consentement: resume } : {}),
      modifieLe: HEURE_SERVEUR,
      modifiePar: a.uid,
    },
    precondition: { majLe: cible.majLe },
  });
  if (uid) {
    ecritures.push({
      type: 'modifier',
      chemin: `utilisateurs/${uid}`,
      // Détaché : le compte ne voit plus aucun dossier (message neutre du portail). Repris en main : les
      // jetons déjà émis sont refusés (N-01).
      champs: {
        dossierId: rattacher ? cible.id : SUPPRIMER,
        ...(courrielAReprendre ? { jetonsValidesApres: HEURE_SERVEUR } : {}),
        modifieLe: HEURE_SERVEUR,
      },
    });
  }
  ecritures.push({
    type: 'modifier',
    chemin: cheminPre,
    champs: {
      statut: 'refuse',
      fusionneVers: cible.id,
      beneficiaireUid: SUPPRIMER,
      modifieLe: HEURE_SERVEUR,
      modifiePar: a.uid,
    },
    precondition: { majLe: pre.majLe },
  });
  const details = `Pré-dossier ${pre.numero} fusionné dans le dossier ${cible.numero}${
    !uid
      ? ''
      : rattacher
        ? courrielAReprendre
          ? ' — compte du portail rattaché (adresse vérifiée identique) : mot de passe remplacé, sessions révoquées, lien envoyé'
          : ' — compte du portail déjà lié à la cible'
        : ' — compte du portail détaché (identité non établie) : messages et consentement laissés dans le pré-dossier'
  }${rendezVousAnnules ? ` ; ${rendezVousAnnules} rendez-vous réservé(s) en ligne annulé(s)` : ''}${
    rendezVousRepris ? ` ; ${rendezVousRepris} rendez-vous réservé(s) en ligne repris` : ''
  }`;
  ecritures.push(
    ecritureAudit({
      acteur: a,
      action: 'modification',
      cible: { type: 'dossier', id: pre.id, dossierId: pre.id },
      details,
    }),
    ecritureAudit({
      acteur: a,
      action: 'modification',
      cible: { type: 'dossier', id: cible.id, dossierId: cible.id },
      details,
    }),
  );

  // N-01 : reprise en main du compte AVANT la liaison ; un échec lève une erreur et rien n'est lié.
  if (uid && courrielAReprendre) await prendrePossessionCompte(idt, c.env, uid, courrielAReprendre);

  try {
    await fs.ecrireLot(ecritures);
  } catch (e) {
    if (e instanceof ErreurFirestore && e.estConflit) {
      throw new ErreurHttp('conflit', 'Un des dossiers a été modifié entre-temps. Réessayez.');
    }
    throw e;
  }
  return c.json(
    reponse(lot.length, true, {
      ...(uid ? { compteRattache: rattacher } : {}),
      rendezVousAnnules,
      rendezVousRepris,
    }),
  );
});
