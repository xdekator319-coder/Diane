/**
 * POST /api/portail/fusion — rattachement d'un pré-dossier (doublon d'une personne déjà suivie) à un dossier
 * existant, par un membre du personnel habilité à valider les pré-dossiers ET à piloter le dossier cible
 * (`dossier.piloter` avec `pilotage: 'validation_pre_dossier'` sur le pré-dossier, `pilotage: 'statut'` sur la
 * cible : l'accueil seul ne peut pas fusionner, S-01 c). Cible `clos`, `archive`, `refuse` ou `pre_dossier`
 * refusée (Q-05).
 *
 * Compte du portail (R-03) : la fusion ne lie JAMAIS de compte à la cible. Le compte du pré-dossier est
 * supprimé à la fin de la fusion (profil dans le commit final, puis compte d'authentification) ; l'équipe
 * ouvre ensuite, si besoin, un compte neuf par « Accès au portail » à l'adresse de la fiche cible.
 *
 * Contenu du pré-dossier : toujours NON VÉRIFIÉ (R-04) — l'auteur de la pré-demande n'est pas établi.
 *
 * | Élément                                  | Traitement                                                  |
 * | ---------------------------------------- | ----------------------------------------------------------- |
 * | Pièces                                   | déplacées, `visiblePortail: false`, `fusionDepuis`, mention |
 * | Messages                                 | laissés dans le pré-dossier refusé                          |
 * | Consentement (pièces et résumé)          | laissés dans le pré-dossier ; résumé de la cible intact     |
 * | Rendez-vous réservés en ligne actifs     | annulés, créneau libéré, intervenants prévenus              |
 * | Autres réservations en ligne (passées)   | rattachées à la cible, détachées du compte, masquées        |
 * | Rendez-vous posés par l'équipe           | rattachés à la cible (compte de la cible, s'il existe)      |
 * | Foyer, besoins exprimés (auto-évaluation)| recopiés (`fusionDepuis`), sans effet d'accès               |
 *
 * 0. R-06 : plus de `PLAFOND_PIECES_FUSION` pièces dans le pré-dossier → 422 (le pré-dossier doit être refusé).
 * 1. Pièces : métadonnées recréées sous la cible (`fusionDepuis`), objets R2 copiés `dossiers/{pre}/{doc}` →
 *    `dossiers/{cible}/{id}` puis supprimés de la source APRÈS validation du commit. R-05 : l'absence de
 *    `documents/{doc}` dans la cible est vérifiée AVANT toute copie ; si l'identifiant y existe déjà, la pièce
 *    est recopiée sous un identifiant neuf (le fichier de la cible n'est jamais écrasé).
 *    Au plus `MAX_PIECES_PAR_APPEL` pièces par appel : au-delà, `{ termine: false }` et le client rappelle.
 * 2. Une fois tout déplacé : copies, rendez-vous, suppression du profil du compte, pré-dossier passé à
 *    `refuse` avec `fusionneVers` (et sans `beneficiaireUid`) ; journal d'audit sur les deux dossiers ; puis
 *    suppression du compte d'authentification.
 *
 * T-05 : les rendez-vous du pré-dossier sont lus par pages jusqu'au bout (`requeteComplete`) ; au-delà de
 * `MAX_PAGES_LECTURE_COMPLETE` pages, 503 et rien n'est écrit.
 *
 * Sous-requêtes (pire cas) : authentification ≤ 3, lecture 1, décompte 1, inventaire 1, existence 1,
 * R2 2 × 8 + 1, commits 2, requêtes finales 4 (+1 par page de rendez-vous au-delà de la première), profil et
 * compte 2, créneaux 1, suppression du compte 1 → ≈ 35.
 */
import {
  cleR2Fichier,
  estPersonnel,
  peut,
  PLAFOND_PIECES_FUSION,
  reponseFusionPreDossierSchema,
  requeteFusionPreDossierSchema,
  ROLES_PERSONNEL,
  type ContextePermission,
} from '@diane/shared';
import { Hono } from 'hono';

import type { AppEnv } from '../env';
import { ecritureAudit } from '../lib/audit';
import { authentifier } from '../lib/auth';
import {
  descriptionAvecMention,
  ecrituresAnnulationReservations,
  estReservationEnLigneActive,
  supprimerCompteAuth,
} from '../lib/comptes-portail';
import { contexteDossier, dossierDepuisDoc } from '../lib/dossiers';
import { ErreurHttp } from '../lib/erreurs';
import {
  ErreurFirestore,
  HEURE_SERVEUR,
  idAleatoire,
  SUPPRIMER,
  type DocFs,
  type Ecriture,
} from '../lib/firestore';
import { requeteComplete } from '../lib/pagination';
import { firestoreServeur, identiteServeur } from '../lib/services';
import { lireJson } from '../lib/validation';

export const routesFusion = new Hono<AppEnv>();

/** Pièces déplacées au plus par appel (2 opérations R2 chacune + 1 suppression groupée). */
export const MAX_PIECES_PAR_APPEL = 8;

const reponse = (
  documentsDeplaces: number,
  termine: boolean,
  o: { rendezVousAnnules?: number; compteSupprime?: boolean } = {},
) =>
  reponseFusionPreDossierSchema.parse({
    ok: true,
    documentsDeplaces,
    termine,
    rendezVousAnnules: o.rendezVousAnnules ?? 0,
    compteSupprime: o.compteSupprime ?? false,
  });

/** Mention de provenance d'une pièce déposée en ligne, reprise lors de la fusion (R-04). */
const mentionFusion = (numeroPre: string): string =>
  `Pièce déposée en ligne dans le pré-dossier ${numeroPre}, reprise lors de la fusion : provenance non vérifiée.`;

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
    // S-01 c : fusionner modifie la cible (pièces, rendez-vous) → pilotage complet requis.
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

  // --- 0. R-06 : pré-dossier encombré de pièces → refus, rien n'est déplacé ---------------------------
  const nbPieces = await fs.compter(
    { collection: 'documents', limite: PLAFOND_PIECES_FUSION + 1 },
    { parent: cheminPre },
  );
  if (nbPieces > PLAFOND_PIECES_FUSION) {
    throw new ErreurHttp(
      'donnees_incoherentes',
      `Ce pré-dossier compte plus de ${PLAFOND_PIECES_FUSION} pièces : il ne peut pas être fusionné. Refusez le pré-dossier, puis demandez à la personne les pièces utiles dans son dossier.`,
    );
  }

  // --- 1. Pièces --------------------------------------------------------------------------------
  const pieces = await fs.requete(
    { collection: 'documents', limite: MAX_PIECES_PAR_APPEL + 1 },
    { parent: cheminPre },
  );
  const lot = pieces.slice(0, MAX_PIECES_PAR_APPEL);
  // R-05 : identifiants déjà présents dans la cible, lus AVANT toute copie de fichier.
  const presents =
    lot.length > 0
      ? await fs.lireLot(lot.map((p) => `${cheminCible}/documents/${p.id}`))
      : new Map<string, DocFs | null>();
  const sourcesR2: string[] = [];
  const deplacements: Ecriture[] = [];
  for (const p of lot) {
    const idCible = presents.get(`${cheminCible}/documents/${p.id}`) ? idAleatoire() : p.id;
    if (p.donnees.fichier) {
      const src = cleR2Fichier(pre.id, p.id);
      const objet = await c.env.DOCUMENTS.get(src);
      if (objet) {
        await c.env.DOCUMENTS.put(cleR2Fichier(cible.id, idCible), await objet.arrayBuffer(), {
          httpMetadata: objet.httpMetadata,
          customMetadata: objet.customMetadata,
        });
        sourcesR2.push(src);
      }
    }
    deplacements.push(
      {
        // Création stricte : une pièce de la cible n'est jamais écrasée.
        type: 'creer',
        chemin: `${cheminCible}/documents/${idCible}`,
        donnees: {
          ...p.donnees,
          // R-04 : provenance non établie → jamais visible au portail de la cible.
          visiblePortail: false,
          ...(p.donnees.origine === 'equipe'
            ? {}
            : { description: descriptionAvecMention(mentionFusion(pre.numero), p.donnees.description) }),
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

  // --- 2. Besoins exprimés, foyer, rendez-vous, compte, clôture du pré-dossier ------------------------
  const uid = pre.beneficiaireUid;
  const idt = identiteServeur(c.env);
  const [evaluations, rdv, foyer, piecesCible, profil, compte] = await Promise.all([
    fs.requete(
      { collection: 'evaluations', filtres: [['autoEvaluation', '==', true]], limite: 5 },
      { parent: cheminPre },
    ),
    // T-05 : tous les rendez-vous du pré-dossier, par pages jusqu'au bout (aucune borne silencieuse).
    requeteComplete(fs, { collection: 'rendezVous', filtres: [['dossierId', '==', pre.id]] }),
    fs.requete({ collection: 'foyer', limite: 30 }, { parent: cheminPre }),
    // Rattrapage : pièces déplacées visibles par une version antérieure de la fusion.
    fs.requete(
      {
        collection: 'documents',
        filtres: [['fusionDepuis', '==', pre.id]],
        champs: ['visiblePortail'],
        limite: 200,
      },
      { parent: cheminCible },
    ),
    uid ? fs.lire(`utilisateurs/${uid}`) : Promise.resolve(null),
    uid ? idt.lire(uid) : Promise.resolve(null),
  ]);

  const ecritures: Ecriture[] = [];
  for (const [col, docs] of [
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

  // N-03, R-04 : réservations en ligne actives annulées (elles restent rattachées au pré-dossier refusé).
  const annules = rdv.filter(estReservationEnLigneActive);
  ecritures.push(
    ...(await ecrituresAnnulationReservations(fs, annules, {
      acteurUid: a.uid,
      titre: `Rendez-vous réservé en ligne annulé (pré-dossier ${pre.numero} fusionné)`,
      corps: 'L’identité de la personne n’a pas pu être établie : le créneau a été libéré.',
    })),
  );
  for (const r of rdv) {
    if (annules.includes(r)) continue;
    const enLigne = r.donnees.reserveEnLigne === true;
    ecritures.push({
      type: 'modifier',
      chemin: r.chemin,
      champs: {
        dossierId: cible.id,
        dossierNumero: cible.numero,
        // Posé par l'équipe : suit la cible et son compte éventuel. Réservé en ligne (passé ou annulé) :
        // détaché du compte et masqué.
        ...(enLigne
          ? { beneficiaireUid: null, visiblePortail: false }
          : { beneficiaireUid: cible.beneficiaireUid ?? null }),
        modifieLe: HEURE_SERVEUR,
        modifiePar: a.uid,
      },
    });
  }

  // Cible : seul l'horodatage change (consentement, compte et messages intacts) ; la précondition détecte
  // une modification concurrente.
  ecritures.push({
    type: 'modifier',
    chemin: cheminCible,
    champs: { modifieLe: HEURE_SERVEUR, modifiePar: a.uid },
    precondition: { majLe: cible.majLe },
  });

  // R-03 : compte du pré-dossier supprimé — jamais un compte du personnel, ni un compte dont le profil désigne
  // un autre dossier (détaché seulement).
  const personnel =
    (!!profil && profil.donnees.role !== 'beneficiaire') ||
    (ROLES_PERSONNEL as readonly unknown[]).includes(compte?.revendications.role);
  const dossierDuProfil = profil?.donnees.dossierId;
  const supprimerCompte =
    !!uid && !personnel && (dossierDuProfil == null || dossierDuProfil === '' || dossierDuProfil === pre.id);
  if (profil && supprimerCompte) {
    ecritures.push({ type: 'supprimer', chemin: profil.chemin, precondition: { majLe: profil.majLe } });
  } else if (profil && dossierDuProfil === pre.id) {
    ecritures.push({
      type: 'modifier',
      chemin: profil.chemin,
      champs: { dossierId: SUPPRIMER, modifieLe: HEURE_SERVEUR },
      precondition: { majLe: profil.majLe },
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
  const details = `Pré-dossier ${pre.numero} fusionné dans le dossier ${cible.numero} — contenu non vérifié : pièces masquées au portail, messages et consentement laissés dans le pré-dossier${
    !uid ? '' : supprimerCompte ? ' ; compte du portail supprimé' : ' ; compte du portail détaché, conservé'
  }${annules.length ? ` ; ${annules.length} rendez-vous réservé(s) en ligne annulé(s)` : ''}`;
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

  try {
    await fs.ecrireLot(ecritures);
  } catch (e) {
    if (e instanceof ErreurFirestore && e.estConflit) {
      throw new ErreurHttp('conflit', 'Un des dossiers a été modifié entre-temps. Réessayez.');
    }
    throw e;
  }
  if (uid && supprimerCompte) {
    // Après le commit (R-08) : le profil n'existe plus ; un échec laisse un compte qui n'ouvre plus rien.
    await supprimerCompteAuth(idt, uid).catch((e: unknown) => {
      console.error(
        JSON.stringify({
          niveau: 'erreur',
          message: `Fusion : compte ${uid} non supprimé (${(e as Error).message})`,
        }),
      );
    });
  }
  return c.json(
    reponse(lot.length, true, { rendezVousAnnules: annules.length, compteSupprime: supprimerCompte }),
  );
});
