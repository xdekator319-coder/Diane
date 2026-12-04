/**
 * Comptes du portail : jamais réutilisés pour être liés à un dossier (R-03).
 *
 * Qu'une adresse soit « vérifiée » prouve seulement que quelqu'un a cliqué un lien reçu à cette adresse, pas
 * que le titulaire de la boîte a créé le compte : un tiers peut l'avoir créé avec l'adresse de la personne, y
 * avoir préparé des liens d'action (changement ou récupération d'adresse), un second facteur ou un autre
 * moyen de connexion. Remplacer le mot de passe ne neutralise rien de tout cela. Un compte existant est donc
 * SUPPRIMÉ (profil puis compte d'authentification) et un compte neuf, d'identifiant neuf, est créé à
 * l'adresse de la fiche (« Accès au portail »). La fusion ne lie plus aucun compte ; le retrait de l'accès
 * supprime le compte lié.
 *
 * Ordre des suppressions (R-08) : le profil d'abord (dans le commit Firestore, avec précondition), le compte
 * d'authentification ensuite. Un échec entre les deux laisse un compte d'authentification sans profil, qui
 * n'ouvre plus rien (l'API et les règles exigent le profil) et qu'« Accès au portail » supprime s'il retrouve
 * son adresse ; jamais un profil (ni un pré-dossier) rattaché à un compte disparu.
 *
 * T-03 : quand un compte perd son pré-dossier (retrait, purge), `neutralisationPreDossier` remet le consentement
 * saisi en ligne à `absent` et masque, avec une mention de provenance, les pièces déposées par ce compte.
 * T-02 : `neutraliserCompteSuspect` désactive un compte bénéficiaire dont l'adresse a changé hors de Diane ou
 * n'est pas vérifiée alors qu'un dossier y est lié (à la connexion et par la tâche quotidienne).
 */
import { ID_SUR, ROLES_PERSONNEL } from '@diane/shared';

import { normaliserCourriel } from './acteur';
import { ecritureAudit, type EntreeAuditServeur } from './audit';
import type { DossierServeur } from './dossiers';
import { ErreurHttp } from './erreurs';
import { ErreurIdentite, type CompteAuth, type Identite } from './identite';
import {
  ErreurFirestore,
  HEURE_SERVEUR,
  SUPPRIMER,
  type DocFs,
  type Ecriture,
  type Firestore,
} from './firestore';
import { ecritureNotification, lienDossier } from './notifications';
import { requeteComplete } from './pagination';

/** Acteur des écritures faites par l'API sans appelant humain (tâches, détection). */
export const ACTEUR_SYSTEME = {
  uid: 'systeme',
  role: 'superadmin',
  nom: 'automatique',
  prenom: 'Tâche',
} as const;

/** Longueur maximale de la description d'une pièce (règles Firestore). */
export const LONGUEUR_MAX_DESCRIPTION_PIECE = 2000;

/**
 * Description d'une pièce précédée d'une mention de provenance (R-04, T-03). La mention n'est pas dupliquée
 * si la description la porte déjà en tête.
 */
export function descriptionAvecMention(mention: string, description: unknown): string {
  const texte = typeof description === 'string' ? description : '';
  if (texte.startsWith(mention)) return texte.slice(0, LONGUEUR_MAX_DESCRIPTION_PIECE);
  const suite = texte.trim() ? `\n\n${texte}` : '';
  return `${mention}${suite}`.slice(0, LONGUEUR_MAX_DESCRIPTION_PIECE);
}

/** T-03 : mention apposée sur une pièce déposée en ligne quand le compte qui l'a déposée est retiré. */
export const MENTION_PIECE_COMPTE_RETIRE =
  'Pièce déposée en ligne avec la pré-demande par un compte du portail depuis retiré : provenance non vérifiée.';

/** Résumé de consentement neutralisé (T-03) : aucun partage, aucune pièce de référence. */
export const CONSENTEMENT_NEUTRALISE = {
  statut: 'absent',
  partageEquipe: false,
  partagePartenaires: false,
} as const;

export interface NeutralisationPreDossier {
  /** Champs à ajouter à la mise à jour du dossier (avec sa précondition, par l'appelant). */
  champsDossier: Record<string, unknown>;
  /** Écritures des pièces (masquage et mention), à valider par l'appelant. */
  ecrituresPieces: Ecriture[];
  piecesMasquees: number;
  consentementNeutralise: boolean;
}

/**
 * T-03 : neutralisation de ce qu'un compte du portail a saisi dans un pré-dossier, quand ce compte perd le
 * dossier (retrait de l'accès, purge du compte). L'auteur de la pré-demande n'étant pas établi :
 * - un consentement `valide` repasse à `absent`, sans partage (la pièce de `consentements/` reste comme trace) ;
 * - les pièces déposées par ce compte sont masquées au portail et portent la mention de provenance.
 * Pièces lues par pages jusqu'au bout (`requeteComplete`, filtre `deposePar` : index simple).
 */
export async function neutralisationPreDossier(
  fs: Firestore,
  dossier: DossierServeur,
  uid: string,
  acteurUid: string,
): Promise<NeutralisationPreDossier> {
  const pieces = await requeteComplete(
    fs,
    {
      collection: 'documents',
      filtres: [['deposePar', '==', uid]],
      champs: ['visiblePortail', 'deposePar', 'origine', 'description'],
    },
    { parent: `dossiers/${dossier.id}` },
  );
  const ecrituresPieces: Ecriture[] = [];
  let piecesMasquees = 0;
  for (const p of pieces) {
    if (p.donnees.deposePar !== uid) continue;
    const masquer = p.donnees.visiblePortail !== false;
    const avecMention = p.donnees.origine !== 'equipe';
    const description = avecMention
      ? descriptionAvecMention(MENTION_PIECE_COMPTE_RETIRE, p.donnees.description)
      : null;
    const changeDescription = description !== null && description !== p.donnees.description;
    if (!masquer && !changeDescription) continue;
    if (masquer) piecesMasquees++;
    ecrituresPieces.push({
      type: 'modifier',
      chemin: p.chemin,
      champs: {
        visiblePortail: false,
        ...(changeDescription ? { description } : {}),
        modifieLe: HEURE_SERVEUR,
        modifiePar: acteurUid,
      },
    });
  }
  const consentement = dossier.donnees.consentement as { statut?: unknown } | undefined;
  const consentementNeutralise = consentement?.statut === 'valide';
  return {
    champsDossier: consentementNeutralise ? { consentement: { ...CONSENTEMENT_NEUTRALISE } } : {},
    ecrituresPieces,
    piecesMasquees,
    consentementNeutralise,
  };
}

/** Écritures validées par lots de 500 au plus (la première tranche avec `principales`, atomiquement). */
export async function validerParLots(
  fs: Firestore,
  principales: readonly Ecriture[],
  suite: readonly Ecriture[],
): Promise<void> {
  const place = Math.max(0, 500 - principales.length);
  await fs.ecrireLot([...principales, ...suite.slice(0, place)]);
  for (let i = place; i < suite.length; i += 500) await fs.ecrireLot(suite.slice(i, i + 500));
}

// ---------------------------------------------------------------------------
// T-02 : détection des comptes bénéficiaires suspects
// ---------------------------------------------------------------------------

export type MotifCompteSuspect = 'adresse_discordante' | 'adresse_non_verifiee';

/**
 * Motif de neutralisation d'un compte bénéficiaire, ou `null` : adresse du compte (jeton ou Identity
 * Platform) présente et différente de celle du profil, ou adresse non vérifiée alors qu'un dossier est lié.
 */
export function motifCompteSuspect(
  profil: { courriel: unknown; dossierId: unknown },
  compte: { courriel: string | null; courrielVerifie: boolean },
): MotifCompteSuspect | null {
  const duCompte = normaliserCourriel(compte.courriel);
  const duProfil = normaliserCourriel(profil.courriel);
  if (duCompte && duProfil && duCompte !== duProfil) return 'adresse_discordante';
  const dossierLie = typeof profil.dossierId === 'string' && profil.dossierId !== '';
  if (dossierLie && !compte.courrielVerifie) return 'adresse_non_verifiee';
  return null;
}

const LIBELLES_MOTIF_SUSPECT: Record<MotifCompteSuspect, string> = {
  adresse_discordante:
    'l’adresse courriel du compte ne correspond plus à celle du profil (changement d’adresse hors de Diane)',
  adresse_non_verifiee: 'l’adresse courriel du compte n’est pas vérifiée alors qu’un dossier y est lié',
};

/**
 * T-02 : neutralise un compte bénéficiaire suspect (au mieux) : profil `actif: false` (avec précondition :
 * une seule fois), journal d'audit (jamais les adresses), notification au référent du dossier lié (à défaut
 * le premier membre de l'équipe), puis compte d'authentification désactivé (jetons révoqués).
 * Renvoie `false` si le profil a changé entre-temps ou était déjà inactif (rien n'est fait).
 * Coût : lecture du dossier lié (≤ 1), un commit, une désactivation.
 */
export async function neutraliserCompteSuspect(
  fs: Firestore,
  idt: Identite,
  profil: DocFs,
  motif: MotifCompteSuspect,
  source: 'connexion' | 'tache',
): Promise<boolean> {
  if (profil.donnees.actif !== true) return false;
  const dossierId =
    typeof profil.donnees.dossierId === 'string' && profil.donnees.dossierId
      ? profil.donnees.dossierId
      : null;
  const dossier = dossierId ? await fs.lire(`dossiers/${dossierId}`) : null;
  const ecritures: Ecriture[] = [
    {
      type: 'modifier',
      chemin: profil.chemin,
      champs: { actif: false, modifieLe: HEURE_SERVEUR },
      precondition: { majLe: profil.majLe },
    },
    ecritureAudit({
      acteur: ACTEUR_SYSTEME,
      action: 'modification',
      cible: { type: 'utilisateur', id: profil.id, ...(dossierId ? { dossierId } : {}) },
      details: `Compte du portail désactivé automatiquement (${
        source === 'connexion' ? 'à la connexion' : 'contrôle quotidien'
      }) : ${LIBELLES_MOTIF_SUSPECT[motif]}`,
    }),
  ];
  if (dossier) {
    const ref = dossier.donnees.referentId;
    const equipe = Array.isArray(dossier.donnees.equipeIds) ? dossier.donnees.equipeIds : [];
    const dest = typeof ref === 'string' && ref ? ref : typeof equipe[0] === 'string' ? equipe[0] : null;
    if (dest) {
      ecritures.push(
        ecritureNotification({
          destinataireId: dest,
          type: 'systeme',
          titre: `Compte du portail désactivé${
            typeof dossier.donnees.numero === 'string' ? ` (${dossier.donnees.numero})` : ''
          }`,
          corps:
            'Le compte du portail lié à ce dossier a été désactivé : son adresse courriel a changé ou n’est pas vérifiée. Vérifiez la situation avec la personne avant de rouvrir l’accès.',
          lien: lienDossier(dossier.id),
          dossierId: dossier.id,
        }),
      );
    }
  }
  try {
    await fs.ecrireLot(ecritures);
  } catch (e) {
    if (e instanceof ErreurFirestore && e.estConflit) return false;
    throw e;
  }
  try {
    await idt.desactiver(profil.id, true);
  } catch (e) {
    // Compte déjà supprimé : le profil inactif suffit.
    if (!(e instanceof ErreurIdentite && e.code === 'USER_NOT_FOUND')) throw e;
  }
  return true;
}
/** Statuts d'un rendez-vous encore à venir. */
export const STATUTS_RDV_ACTIFS: readonly string[] = ['planifie', 'confirme'];

/** Rendez-vous réservé en ligne (par un compte du portail) et encore actif. */
export const estReservationEnLigneActive = (r: DocFs): boolean =>
  r.donnees.reserveEnLigne === true && STATUTS_RDV_ACTIFS.includes(String(r.donnees.statut));

/** Statuts d'un dossier dont le compte lié ne peut pas être supprimé (pré-dossier en attente, dossier ouvert). */
export const STATUTS_LIEN_OUVERT: readonly string[] = ['actif', 'en_attente', 'pre_dossier'];

/** Messages des refus (409) de `supprimerCompteBeneficiaireLibre`, propres à chaque appelant. */
export interface RefusSuppressionCompte {
  /** Compte du personnel (profil non bénéficiaire, ou rôle du personnel dans les revendications). */
  personnel: string;
  /** Compte lié à un pré-dossier en attente (numéro du pré-dossier). */
  preDossier: (numero: string) => string;
  /** Compte lié à un dossier actif ou en attente (numéro du dossier). */
  dossierOuvert: (numero: string) => string;
}

/**
 * R-03, R-07, T-07b : supprime un compte existant à une adresse (profil puis compte d'authentification) pour
 * qu'un compte neuf y soit créé (« Accès au portail », création d'un compte du personnel). Seul un compte
 * bénéficiaire libre est supprimé ; refus (409, rien de modifié) : compte du personnel, compte lié à un
 * pré-dossier en attente ou à un dossier actif ou en attente (messages de l'appelant, avec le numéro). Un compte
 * d'authentification sans profil ni rôle du personnel (orphelin, R-08) est supprimé aussi. Les dossiers
 * refusés, clos ou archivés qui le référencent encore sont détachés (`beneficiaireUid: null`) dans le même
 * commit que la suppression du profil et l'entrée de journal (`audit(detaches)`).
 * Coût : 2 lectures (profil, dossiers liés) groupées en parallèle, un commit, une suppression du compte.
 */
export async function supprimerCompteBeneficiaireLibre(
  fs: Firestore,
  idt: Identite,
  compte: CompteAuth,
  o: {
    acteur: EntreeAuditServeur['acteur'];
    refus: RefusSuppressionCompte;
    /** Entrée de journal (sans adresse) ; `detaches` : dossiers fermés détachés. */
    audit: (detaches: number) => { details: string; dossierId?: string };
  },
): Promise<void> {
  const [profil, lies] = await Promise.all([
    fs.lire(`utilisateurs/${compte.uid}`),
    fs.requete({
      collection: 'dossiers',
      filtres: [['beneficiaireUid', '==', compte.uid]],
      champs: ['statut', 'beneficiaireUid', 'numero'],
      limite: 20,
    }),
  ]);
  if (
    (profil && profil.donnees.role !== 'beneficiaire') ||
    (ROLES_PERSONNEL as readonly unknown[]).includes(compte.revendications.role)
  ) {
    throw new ErreurHttp('conflit', o.refus.personnel);
  }
  const numero = (d: DocFs): string =>
    typeof d.donnees.numero === 'string' && d.donnees.numero ? d.donnees.numero : d.id;
  const preDossier = lies.find((d) => d.donnees.statut === 'pre_dossier');
  if (preDossier) throw new ErreurHttp('conflit', o.refus.preDossier(numero(preDossier)));
  const ouvert = lies.find((d) => STATUTS_LIEN_OUVERT.includes(String(d.donnees.statut)));
  if (ouvert) throw new ErreurHttp('conflit', o.refus.dossierOuvert(numero(ouvert)));

  const ecritures: Ecriture[] = [];
  // Précondition : un profil modifié entre-temps (pré-demande en cours) n'est pas supprimé.
  if (profil) {
    ecritures.push({ type: 'supprimer', chemin: profil.chemin, precondition: { majLe: profil.majLe } });
  }
  for (const d of lies) {
    ecritures.push({
      type: 'modifier',
      chemin: d.chemin,
      champs: { beneficiaireUid: null, modifieLe: HEURE_SERVEUR, modifiePar: o.acteur.uid },
      precondition: { majLe: d.majLe },
    });
  }
  const audit = o.audit(lies.length);
  ecritures.push(
    ecritureAudit({
      acteur: o.acteur,
      action: 'suppression',
      cible: {
        type: 'utilisateur',
        id: compte.uid,
        ...(audit.dossierId ? { dossierId: audit.dossierId } : {}),
      },
      details: audit.details,
    }),
  );
  try {
    await fs.ecrireLot(ecritures);
  } catch (e) {
    if (e instanceof ErreurFirestore && e.estConflit) {
      throw new ErreurHttp('conflit', 'Le compte existant a été modifié entre-temps. Réessayez.');
    }
    throw e;
  }
  try {
    await supprimerCompteAuth(idt, compte.uid);
  } catch {
    // Profil déjà supprimé : le compte n'ouvre plus rien ; un nouvel essai le retrouvera et le supprimera.
    throw new ErreurHttp(
      'service_indisponible',
      'Le compte existant n’a pas pu être supprimé : aucun compte n’a été ouvert. Réessayez.',
    );
  }
}

/**
 * Supprime un compte d'authentification. Compte déjà absent toléré (renvoie `false`).
 * @throws ErreurIdentite pour toute autre erreur.
 */
export async function supprimerCompteAuth(idt: Identite, uid: string): Promise<boolean> {
  try {
    await idt.supprimer(uid);
    return true;
  } catch (e) {
    if (e instanceof ErreurIdentite && e.code === 'USER_NOT_FOUND') return false;
    throw e;
  }
}

const chaines = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.length > 0) : [];

/**
 * Écritures annulant des réservations en ligne faites par un compte dont l'identité n'est pas établie
 * (N-03, R-04) : rendez-vous annulé, détaché du compte et masqué au portail ; créneau libéré s'il lui est
 * encore attribué ; intervenants prévenus. Une lecture groupée des créneaux (aucune si rien à annuler).
 */
export async function ecrituresAnnulationReservations(
  fs: Firestore,
  rendezVous: readonly DocFs[],
  o: { acteurUid: string; titre: string; corps: string },
): Promise<Ecriture[]> {
  if (rendezVous.length === 0) return [];
  const chemins = [
    ...new Set(
      rendezVous
        .map((r) => r.donnees.creneauId)
        .filter((x): x is string => typeof x === 'string' && ID_SUR.test(x))
        .map((x) => `creneaux/${x}`),
    ),
  ];
  const creneaux = chemins.length > 0 ? await fs.lireLot(chemins) : new Map<string, DocFs | null>();
  const ecritures: Ecriture[] = [];
  for (const r of rendezVous) {
    ecritures.push({
      type: 'modifier',
      chemin: r.chemin,
      champs: {
        statut: 'annule',
        beneficiaireUid: null,
        visiblePortail: false,
        modifieLe: HEURE_SERVEUR,
        modifiePar: o.acteurUid,
      },
      precondition: { majLe: r.majLe },
    });
    const creneauId = r.donnees.creneauId;
    const creneau = typeof creneauId === 'string' ? creneaux.get(`creneaux/${creneauId}`) : null;
    if (creneau && creneau.donnees.rendezVousId === r.id) {
      ecritures.push({
        type: 'modifier',
        chemin: creneau.chemin,
        champs: {
          statut: 'libre',
          rendezVousId: SUPPRIMER,
          modifieLe: HEURE_SERVEUR,
          modifiePar: o.acteurUid,
        },
        precondition: { majLe: creneau.majLe },
      });
    }
    for (const intervenant of chaines(r.donnees.intervenantIds).slice(0, 10)) {
      ecritures.push(
        ecritureNotification({
          destinataireId: intervenant,
          type: 'systeme',
          titre: o.titre,
          corps: o.corps,
          lien: '/agenda/',
        }),
      );
    }
  }
  return ecritures;
}
