/**
 * Portail bénéficiaire.
 *
 * POST   /api/portail/inscription                 public (module autoInscription) — réponse neutre
 * POST   /api/portail/pre-demande                 bénéficiaire sans dossier, adresse vérifiée — pré-dossier +
 *                                                 détection de doublons
 * POST   /api/portail/journal                     compte auto-inscrit seulement (403 sinon) — l'API écrit l'entrée
 *                                                 de journal pour lui (N-07 : il n'écrit rien directement dans
 *                                                 Firestore) ; acteur, dossier et date fixés par l'API ; plafond
 *                                                 quotidien par compte (`LIMITES.journalPortailUid`, 429)
 * POST   /api/portail/acces/adresse               personnel rédacteur de la fiche — confirme, par un acte distinct
 *                                                 et journalisé, l'adresse d'un dossier venu du portail avec la
 *                                                 personne (T-01 ; `interne/controle.adressePortail`)
 * POST   /api/portail/acces                       personnel rédacteur de la fiche — crée et lie un compte bénéficiaire
 *                                                 NEUF à l'adresse de la fiche (N-15) ; un compte existant n'est
 *                                                 jamais réutilisé : il est supprimé puis remplacé (R-03, R-07),
 *                                                 sauf compte lié à un autre dossier ouvert ou à un pré-dossier
 *                                                 en attente (409 qui en donne le numéro, T-07a) ;
 *                                                 dossier venu du portail : 409 tant que l'adresse n'est pas
 *                                                 confirmée (T-01), y compris pour renvoyer l'invitation
 * POST   /api/portail/acces/retrait               même rédacteur, ou validation des pré-dossiers sur un
 *                                                 pré-dossier — supprime le compte lié (R-01, R-08) ; sur un
 *                                                 pré-dossier, neutralise consentement et pièces saisis en ligne
 *                                                 (T-03) ; rendez-vous et pièces lus jusqu'au bout (T-04, T-05)
 * POST   /api/portail/reservations                bénéficiaire d'un dossier `actif` ou d'un pré-dossier (module
 *                                                 priseRdv, N-03) — transaction créneau → rendez-vous ; un seul
 *                                                 rendez-vous à venir par catégorie, plafond total pour un
 *                                                 pré-dossier (T-05)
 * DELETE /api/portail/reservations/:rendezVousId  bénéficiaire — annulation
 */
import {
  adressePortailConfirmee,
  cleDoublon,
  DOMAINES_EVALUATION,
  estDoublonPotentiel,
  estPersonnel,
  genererNumeroDossier,
  jetonsRecherche,
  LIBELLES_CATEGORIE_RDV,
  LIBELLES_MOYEN_CONFIRMATION_ADRESSE,
  nomComplet,
  normaliser,
  chiffres,
  parametresReservationSchema,
  peut,
  peutTraiterPreDossiers,
  requeteAccesPortailSchema,
  requeteConfirmationAdressePortailSchema,
  requeteInscriptionSchema,
  requeteJournalPortailSchema,
  requeteRetraitAccesPortailSchema,
  requetePreDemandeSchema,
  requeteReservationSchema,
  reponseAccesPortailSchema,
  reponseConfirmationAdressePortailSchema,
  reponseJournalPortailSchema,
  reponseRetraitAccesPortailSchema,
  ROLES_PERSONNEL,
  reponsePreDemandeSchema,
  reponseReservationSchema,
  scoreDoublon,
  SEUIL_DOUBLON,
  urgenceGlobale,
  type CategorieRendezVous,
  type DomaineEvaluation,
  type EntreeDoublon,
  type Urgence,
} from '@diane/shared';
import { Hono, type Context } from 'hono';
import { z } from 'zod';

import type { AppEnv } from '../env';
import { acteurDepuisDoc, normaliserCourriel, type ActeurApi } from '../lib/acteur';
import { ecritureAudit } from '../lib/audit';
import { authentifier, exigerRole } from '../lib/auth';
import { lireConfigPubliqueEnCache, lireConfigs } from '../lib/config';
import {
  ecrituresAnnulationReservations,
  estReservationEnLigneActive,
  neutralisationPreDossier,
  STATUTS_LIEN_OUVERT,
  STATUTS_RDV_ACTIFS,
  supprimerCompteAuth,
  supprimerCompteBeneficiaireLibre,
  validerParLots,
} from '../lib/comptes-portail';
import { contexteDossier, dossierDepuisDoc, type DossierServeur } from '../lib/dossiers';
import { ErreurHttp } from '../lib/erreurs';
import {
  enMs,
  ErreurFirestore,
  HEURE_SERVEUR,
  HorodatageFs,
  idAleatoire,
  incrementer,
  SUPPRIMER,
  type DocFs,
  type Ecriture,
  type Firestore,
} from '../lib/firestore';
import { ErreurIdentite, type CompteAuth, type Identite } from '../lib/identite';
import { ipClient, LIMITES, limiteMemoire, verifierLimite, verifierLimites } from '../lib/limites';
import { ecritureNotification, lienDossier } from '../lib/notifications';
import { requeteComplete } from '../lib/pagination';
import { firestoreServeur, identiteServeur } from '../lib/services';
import { dateLocaleFuseau, moisFuseau } from '../lib/temps';
import { lireJson, lireParametres } from '../lib/validation';
import { inviterParCourriel } from './admin-utilisateurs';

export const routesPortail = new Hono<AppEnv>();

/** Délai minimal (heures) avant le début d'un rendez-vous pour l'annuler en ligne. */
export const DELAI_ANNULATION_HEURES = 24;
/** Délai minimal (heures) avant le début d'un créneau pour le réserver en ligne. */
export const DELAI_RESERVATION_HEURES = 2;
/** Nombre maximal de doublons potentiels consignés. */
const MAX_DOUBLONS = 20;
/**
 * Nombre maximal de destinataires de la notification d'une pré-demande (N-16) : chaque pré-demande coûte au
 * plus ce nombre d'écritures de notification (l'accueil et les administrateurs habilités, dans cet ordre).
 */
export const MAX_DESTINATAIRES_PRE_DEMANDE = 10;
/** Statuts de dossier pour lesquels le portail peut être ouvert (N-15). */
export const STATUTS_ACCES_PORTAIL: readonly string[] = ['actif', 'en_attente'];

/** Compteur mensuel des pré-demandes (quota). */
export const cheminQuotaPortail = (mois: string): string => `limites/quota_portail_${mois}`;

function quotaAtteint(quota: number | null, doc: DocFs | null | undefined): boolean {
  if (quota === null) return false;
  const n = Number(doc?.donnees.preDemandes ?? 0);
  return n >= quota;
}

// ---------------------------------------------------------------------------
// Inscription (publique)
// ---------------------------------------------------------------------------

routesPortail.post('/inscription', async (c) => {
  const brut = await lireJson(c, z.unknown());
  const fs = firestoreServeur(c.env);

  // S-04 : filtres gratuits d'abord (aucune écriture Firestore pour une requête anonyme invalide).
  // Champ piège rempli : réponse neutre, rien n'est créé.
  if (brut && typeof brut === 'object' && typeof (brut as { piege?: unknown }).piege === 'string') {
    if ((brut as { piege: string }).piege.length > 0) return c.json({ ok: true as const });
  }
  const corps = requeteInscriptionSchema.parse(brut);
  const ip = ipClient(c);
  limiteMemoire(LIMITES.inscriptionIp, ip);

  // N-07 : configuration lue dans le cache en mémoire (au plus une lecture par minute et par isolat) ;
  // module inactif → refus sans écriture.
  const configs = await lireConfigPubliqueEnCache(fs);
  const ai = configs.portail.modules.autoInscription;
  if (!ai.actif) throw new ErreurHttp('module_inactif');
  // Compteurs persistants (IP + plafond global du jour) en un seul commit.
  await verifierLimites(c.env, fs, [
    { regle: LIMITES.inscriptionIp, identifiant: ip },
    { regle: LIMITES.inscriptionGlobaleJour, identifiant: 'global' },
  ]);
  const mois = moisFuseau(new Date(), configs.organisme.fuseauHoraire);
  if (ai.quotaMensuel !== null) {
    const compteur = await fs.lire(cheminQuotaPortail(mois));
    if (quotaAtteint(ai.quotaMensuel, compteur)) throw new ErreurHttp('quota_depasse');
  }

  const idt = identiteServeur(c.env);
  // Réponse identique que le courriel existe ou non.
  if (await idt.chercherParCourriel(corps.courriel)) return c.json({ ok: true as const });

  let uid: string;
  try {
    uid = await idt.creerCompte({
      courriel: corps.courriel,
      motDePasse: corps.motDePasse,
      courrielVerifie: false,
      nomAffiche: `${corps.prenom} ${corps.nom}`,
    });
  } catch (e) {
    if (e instanceof ErreurIdentite && e.code === 'EMAIL_EXISTS') return c.json({ ok: true as const });
    if (e instanceof ErreurIdentite && e.code.startsWith('WEAK_PASSWORD')) {
      throw new ErreurHttp('requete_invalide', 'Le mot de passe est trop faible.');
    }
    throw e;
  }
  try {
    await idt.definirRevendications(uid, { role: 'beneficiaire' });
    await fs.ecrireLot([
      {
        type: 'creer',
        chemin: `utilisateurs/${uid}`,
        donnees: {
          // R-02 : forme normalisée, comparée à l'adresse du jeton par l'API et les règles.
          courriel: normaliserCourriel(corps.courriel),
          nom: corps.nom,
          prenom: corps.prenom,
          role: 'beneficiaire',
          actif: true,
          origine: 'auto_inscription',
          creeLe: HEURE_SERVEUR,
          creePar: uid,
          modifieLe: HEURE_SERVEUR,
        },
      },
      ecritureAudit({
        acteur: { uid, role: 'beneficiaire', nom: corps.nom, prenom: corps.prenom },
        action: 'creation',
        cible: { type: 'utilisateur', id: uid },
        details: 'Inscription en ligne (portail)',
      }),
    ]);
  } catch (e) {
    await idt.supprimer(uid).catch(() => undefined);
    throw e;
  }
  return c.json({ ok: true as const });
});

// ---------------------------------------------------------------------------
// Pré-demande
// ---------------------------------------------------------------------------

/** Recherche des dossiers candidats (requêtes ciblées) puis score de similarité. Jamais renvoyé au bénéficiaire. */
export async function detecterDoublons(
  fs: Firestore,
  e: EntreeDoublon,
  exclureId?: string,
): Promise<{ dossierId: string; numero: string; score: number; motifs: string[] }[]> {
  const champs = ['numero', 'identite', 'coordonnees.telephones', 'coordonnees.courriel'];
  const cles = [cleDoublon(e), cleDoublon({ nom: e.prenom, prenom: e.nom, dateNaissance: e.dateNaissance })];
  const nom = normaliser(e.nom).replace(/ /g, '');
  const prenom = normaliser(e.prenom).replace(/ /g, '');
  const jetons = new Set<string>();
  if (nom && prenom) {
    jetons.add(prenom + nom);
    jetons.add(nom + prenom);
  }
  for (const t of e.telephones ?? []) {
    const ch = chiffres(t);
    if (ch.length >= 7) jetons.add(ch.length > 10 ? ch.slice(-10) : ch);
  }
  const requetes: Promise<DocFs[]>[] = [
    fs.requete({
      collection: 'dossiers',
      filtres: [['cleDoublon', 'in', [...new Set(cles)]]],
      champs,
      limite: 20,
    }),
  ];
  if (jetons.size > 0) {
    requetes.push(
      fs.requete({
        collection: 'dossiers',
        filtres: [['recherche', 'array-contains-any', [...jetons].slice(0, 10)]],
        champs,
        limite: 30,
      }),
    );
  }
  if (e.courriel) {
    requetes.push(
      fs.requete({
        collection: 'dossiers',
        filtres: [['coordonnees.courriel', '==', e.courriel]],
        champs,
        limite: 10,
      }),
    );
  }
  const candidats = new Map<string, DocFs>();
  for (const liste of await Promise.all(requetes)) for (const d of liste) candidats.set(d.id, d);
  candidats.delete(exclureId ?? '');

  const res: { dossierId: string; numero: string; score: number; motifs: string[] }[] = [];
  for (const d of candidats.values()) {
    const ident = (d.donnees.identite ?? {}) as { nom?: string; prenom?: string; dateNaissance?: string };
    const coord = (d.donnees.coordonnees ?? {}) as { telephones?: { numero?: string }[]; courriel?: string };
    const r = scoreDoublon(e, {
      nom: ident.nom ?? '',
      prenom: ident.prenom ?? '',
      dateNaissance: ident.dateNaissance ?? null,
      telephones: (coord.telephones ?? []).map((t) => t.numero ?? ''),
      courriel: coord.courriel ?? null,
    });
    if (estDoublonPotentiel(r, SEUIL_DOUBLON)) {
      res.push({ dossierId: d.id, numero: String(d.donnees.numero ?? ''), score: r.score, motifs: r.motifs });
    }
  }
  return res.sort((a, b) => b.score - a.score).slice(0, MAX_DOUBLONS);
}

routesPortail.post('/pre-demande', authentifier(), exigerRole('beneficiaire'), async (c) => {
  const corps = await lireJson(c, requetePreDemandeSchema);
  const a = c.var.acteur;
  const fs = firestoreServeur(c.env);
  const ip = ipClient(c);
  limiteMemoire(LIMITES.preDemandeIp, ip);
  // S-27 : une pré-demande n'est acceptée que d'un compte dont l'adresse a été confirmée (le portail envoie
  // le lien de confirmation dès l'arrivée) ; avant toute lecture ou écriture Firestore.
  if (!c.var.jeton.courrielVerifie) {
    throw new ErreurHttp(
      'acces_refuse',
      'Confirmez d’abord votre adresse courriel (lien reçu par courriel), puis transmettez votre demande.',
    );
  }

  const maintenant = new Date();
  const { configs: cfg0 } = await lireConfigs(fs, ['organisme']);
  const mois = moisFuseau(maintenant, cfg0.organisme.fuseauHoraire);
  const cheminsLus = [cheminQuotaPortail(mois), ...(a.dossierId ? [`dossiers/${a.dossierId}`] : [])];
  const { configs, docs } = await lireConfigs(fs, ['portail'], cheminsLus);
  if (a.dossierId) {
    // Q-29 : une nouvelle demande reste possible si la précédente a été refusée (hors fusion) ou effacée.
    const precedent = docs.get(`dossiers/${a.dossierId}`);
    const refusee = precedent?.donnees.statut === 'refuse' && !precedent.donnees.fusionneVers;
    if (precedent && !refusee) {
      throw new ErreurHttp('conflit', 'Une demande est déjà associée à votre compte.');
    }
  }
  const ai = configs.portail.modules.autoInscription;
  if (!ai.actif) throw new ErreurHttp('module_inactif');
  if (ai.domaines.length > 0 && !corps.besoins.domaines.every((d) => ai.domaines.includes(d))) {
    throw new ErreurHttp('requete_invalide', 'Un des domaines demandés n’est pas proposé en ligne.');
  }
  const quotaDoc = docs.get(cheminQuotaPortail(mois));
  if (quotaAtteint(ai.quotaMensuel, quotaDoc)) throw new ErreurHttp('quota_depasse');
  await verifierLimites(c.env, fs, [
    { regle: LIMITES.preDemandeUid, identifiant: a.uid },
    { regle: LIMITES.preDemandeIp, identifiant: ip },
    { regle: LIMITES.preDemandeGlobaleJour, identifiant: 'global' },
  ]);

  // --- Doublons (résultat consigné dans interne/controle, jamais renvoyé) ---
  const doublons = await detecterDoublons(fs, {
    nom: corps.identite.nom,
    prenom: corps.identite.prenom,
    dateNaissance: corps.identite.dateNaissance,
    telephones: corps.coordonnees.telephones.map((t) => t.numero),
    courriel: corps.coordonnees.courriel ?? null,
  });

  // --- Construction du pré-dossier ---
  const id = idAleatoire();
  const numero = genererNumeroDossier(dateLocaleFuseau(maintenant, cfg0.organisme.fuseauHoraire));
  const base = `dossiers/${id}`;
  const audit = { creeLe: HEURE_SERVEUR, creePar: a.uid, modifieLe: HEURE_SERVEUR, modifiePar: a.uid };
  const ecritures: Ecriture[] = [];
  const consentementId = idAleatoire();

  ecritures.push({
    type: 'creer',
    chemin: base,
    donnees: {
      numero,
      statut: 'pre_dossier',
      canal: 'portail',
      identite: corps.identite,
      coordonnees: corps.coordonnees,
      ...(corps.foyer.situationMatrimoniale
        ? { situationMatrimoniale: corps.foyer.situationMatrimoniale }
        : {}),
      recherche: jetonsRecherche({ numero, identite: corps.identite, coordonnees: corps.coordonnees }),
      cleDoublon: cleDoublon(corps.identite),
      referentId: null,
      equipeIds: [],
      beneficiaireUid: a.uid,
      domaines: [...new Set(corps.besoins.domaines)],
      // L'urgence est évaluée par l'équipe : l'auto-évaluation n'alimente pas la priorisation.
      urgenceGlobale: null,
      urgences: {},
      // N-09 : le statut `valide` référence la pièce de consentement créée dans le même lot.
      consentement: {
        statut: 'valide',
        partageEquipe: corps.consentement.partageEquipe,
        partagePartenaires: corps.consentement.partagePartenaires,
        pieceId: consentementId,
      },
      ...audit,
    },
  });

  for (const m of corps.foyer.membres) {
    ecritures.push({ type: 'creer', chemin: `${base}/foyer/${idAleatoire()}`, donnees: { ...m, ...audit } });
  }

  ecritures.push({
    type: 'creer',
    chemin: `${base}/consentements/${consentementId}`,
    donnees: {
      versionTexte: corps.consentement.versionTexte,
      finalites: cfg0.organisme.mentionsConsentement,
      partageEquipe: corps.consentement.partageEquipe,
      partagePartenaires: corps.consentement.partagePartenaires,
      mode: 'signature_electronique',
      ...(corps.consentement.signatureDataUrl
        ? { signatureDataUrl: corps.consentement.signatureDataUrl }
        : {}),
      signataire: corps.consentement.signataire,
      recueilliPar: a.uid,
      date: HEURE_SERVEUR,
      creeLe: HEURE_SERVEUR,
      creePar: a.uid,
    },
  });

  const parDomaine = Object.entries(corps.besoins.parDomaine) as [
    DomaineEvaluation,
    { niveau?: Urgence; besoins: string[]; precisions?: string },
  ][];
  if (parDomaine.length > 0 || corps.besoins.message) {
    // Le schéma d'évaluation exige les cinq domaines : ceux non exprimés sont « faible », sans besoin.
    const domaines: Record<string, unknown> = Object.fromEntries(
      DOMAINES_EVALUATION.map((d) => [d, { niveau: 'faible', besoins: [] }]),
    );
    const niveaux: Partial<Record<DomaineEvaluation, Urgence>> = {};
    for (const [dom, b] of parDomaine) {
      if (!b) continue;
      if (b.niveau) niveaux[dom] = b.niveau;
      domaines[dom] = {
        niveau: b.niveau ?? 'faible',
        besoins: b.besoins,
        ...(b.precisions ? { commentaire: b.precisions } : {}),
      };
    }
    ecritures.push({
      type: 'creer',
      chemin: `${base}/evaluations/${idAleatoire()}`,
      donnees: {
        type: 'initiale',
        date: HEURE_SERVEUR,
        domaines,
        urgenceGlobale: urgenceGlobale(niveaux) ?? 'faible',
        synthese: `Besoins exprimés par la personne sur le portail (auto-évaluation, à valider par l’équipe).${
          corps.besoins.message ? `\n\n${corps.besoins.message}` : ''
        }`,
        autoEvaluation: true,
        ...audit,
      },
    });
  }

  ecritures.push({
    type: 'creer',
    chemin: `${base}/interne/controle`,
    donnees: { doublonsPotentiels: doublons, verifieLe: HEURE_SERVEUR },
  });

  // Liaison du compte (précondition : profil inchangé depuis l'authentification → pas de double pré-demande).
  ecritures.push({
    type: 'modifier',
    chemin: `utilisateurs/${a.uid}`,
    champs: { dossierId: id, modifieLe: HEURE_SERVEUR },
    precondition: { majLe: a.majProfil },
  });

  ecritures.push({
    type: 'modifier',
    chemin: cheminQuotaPortail(mois),
    precondition: 'aucune',
    champs: { preDemandes: incrementer(1), mois },
  });

  // Notification aux comptes d'accueil et aux administrateurs habilités à valider les pré-dossiers, au plus
  // MAX_DESTINATAIRES_PRE_DEMANDE (N-16) ; l'accueil d'abord, puisque c'est lui qui traite la file.
  const equipe = await fs.requete({
    collection: 'utilisateurs',
    filtres: [['role', 'in', ['accueil', 'admin', 'superadmin']]],
    champs: ['role', 'actif', 'permissions', 'poles'],
    limite: 100,
  });
  const ordre = (r: unknown): number => (r === 'accueil' ? 0 : r === 'admin' ? 1 : 2);
  equipe.sort((x, y) => ordre(x.donnees.role) - ordre(y.donnees.role));
  let n = 0;
  for (const u of equipe) {
    if (n >= MAX_DESTINATAIRES_PRE_DEMANDE) break;
    const membre = acteurDepuisDoc(u.id, u, { role: null, secondFacteur: null });
    // Même condition que la page /pre-dossiers/ et son entrée de navigation.
    if (!membre.actif || !peutTraiterPreDossiers((cap, ctx) => peut(membre, cap, ctx))) continue;
    ecritures.push(
      ecritureNotification({
        destinataireId: u.id,
        type: 'pre_dossier',
        titre: `Nouvelle pré-demande en ligne (${numero})`,
        // La validation, le refus et la fusion se font depuis la file des pré-dossiers.
        lien: '/pre-dossiers/',
        dossierId: id,
      }),
    );
    n++;
  }

  ecritures.push(
    ecritureAudit({
      acteur: a,
      action: 'creation',
      cible: { type: 'dossier', id, dossierId: id },
      details: 'Pré-demande déposée sur le portail',
    }),
    ecritureAudit({
      acteur: a,
      action: 'creation',
      cible: { type: 'consentement', id: consentementId, dossierId: id },
      details: `Consentement donné en ligne lors de la pré-demande (version ${corps.consentement.versionTexte})`,
    }),
  );

  try {
    await fs.ecrireLot(ecritures);
  } catch (e) {
    if (e instanceof ErreurFirestore && e.estConflit) {
      throw new ErreurHttp('conflit', 'Une demande est déjà en cours de traitement pour votre compte.');
    }
    throw e;
  }
  return c.json(reponsePreDemandeSchema.parse({ dossierId: id, numero }), 201);
});

// ---------------------------------------------------------------------------
// Journal d'un compte auto-inscrit (N-07)
// ---------------------------------------------------------------------------

routesPortail.post('/journal', authentifier(), exigerRole('beneficiaire'), async (c) => {
  const a = c.var.acteur;
  // Les autres bénéficiaires écrivent leurs entrées directement (règles Firestore) ; un compte auto-inscrit
  // ne le peut pas : l'API écrit pour lui, plafonnée.
  if (!a.autoInscrit) throw new ErreurHttp('acces_refuse');
  const corps = await lireJson(c, requeteJournalPortailSchema);
  const cible =
    corps.cibleType === 'utilisateur'
      ? { type: 'utilisateur', id: a.uid }
      : a.dossierId
        ? { type: corps.cibleType, ...(corps.cibleId ? { id: corps.cibleId } : {}), dossierId: a.dossierId }
        : null;
  if (!cible) throw new ErreurHttp('conflit', 'Aucun dossier n’est associé à votre compte.');
  const fs = firestoreServeur(c.env);
  await verifierLimite(c.env, fs, LIMITES.journalPortailUid, a.uid);
  // Acteur, dossier et date fixés par l'API (`ecritureAudit` : heure du serveur, `source: 'serveur'`).
  await fs.ecrireLot([
    ecritureAudit({
      acteur: a,
      action: corps.action,
      cible,
      ...(corps.details ? { details: corps.details } : {}),
    }),
  ]);
  return c.json(reponseJournalPortailSchema.parse({ ok: true }));
});

// ---------------------------------------------------------------------------
// Accès au portail pour un dossier existant
// ---------------------------------------------------------------------------

/**
 * R-03, R-07 : supprime le compte existant à l'adresse de la fiche (profil puis compte d'authentification)
 * pour qu'un compte neuf soit créé (`supprimerCompteBeneficiaireLibre`). Refus (409, rien de modifié) : compte
 * du personnel, compte lié à un pré-dossier en attente ou à un autre dossier actif ou en attente (T-07a : le
 * message nomme le numéro du dossier en cause). Les dossiers refusés, clos ou archivés qui le référencent encore
 * sont détachés (`beneficiaireUid: null`) dans le même commit que la suppression du profil.
 */
async function supprimerCompteExistant(
  fs: Firestore,
  idt: Identite,
  compte: CompteAuth,
  dossier: DossierServeur,
  a: ActeurApi,
): Promise<void> {
  await supprimerCompteBeneficiaireLibre(fs, idt, compte, {
    acteur: a,
    refus: {
      personnel: 'Cette adresse appartient à un compte du personnel.',
      preDossier: (numero) =>
        `Un pré-dossier en attente (${numero}) est lié au compte existant à cette adresse : traitez-le d’abord (validation, fusion ou refus).`,
      dossierOuvert: (numero) => `Le compte existant à cette adresse est lié à un autre dossier (${numero}).`,
    },
    audit: (detaches) => ({
      dossierId: dossier.id,
      details: `Compte du portail existant à l’adresse de la fiche supprimé (${
        compte.courrielVerifie ? 'adresse vérifiée' : 'adresse non vérifiée'
      }) avant l’ouverture d’un compte neuf${detaches > 0 ? ` ; ${detaches} dossier(s) fermé(s) détaché(s)` : ''}`,
    }),
  });
}

/** Chemin du document de contrôle d'un dossier (écrit par l'API seulement). */
const cheminControle = (dossierId: string): string => `dossiers/${dossierId}/interne/controle`;

/** Confirmation d'adresse portée par `interne/controle` (T-01), ou `null`. */
function controleAdresse(controle: DocFs | null | undefined): { courriel?: unknown } | null {
  const v = controle?.donnees.adressePortail;
  return v && typeof v === 'object' ? (v as { courriel?: unknown }) : null;
}

/**
 * Dossier et `interne/controle` lus ensemble (une sous-requête), puis droits de l'appelant : lecture de la
 * base sinon 404, modification de la base sinon 403 (« Accès au portail » et confirmation de l'adresse).
 */
async function lireDossierPourAcces(
  c: Context<AppEnv>,
  fs: Firestore,
  dossierId: string,
): Promise<{ dossier: DossierServeur; controle: DocFs | null }> {
  const a = c.var.acteur;
  const lus = await fs.lireLot([`dossiers/${dossierId}`, cheminControle(dossierId)]);
  const doc = lus.get(`dossiers/${dossierId}`);
  if (!doc) throw new ErreurHttp('introuvable', 'Dossier introuvable.');
  const dossier = dossierDepuisDoc(doc);
  const ctx = contexteDossier(dossier, { securite: c.var.configSecurite });
  if (!peut(a, 'dossier.lireBase', ctx)) throw new ErreurHttp('introuvable', 'Dossier introuvable.');
  if (!peut(a, 'dossier.modifierBase', ctx)) throw new ErreurHttp('acces_refuse');
  return { dossier, controle: lus.get(cheminControle(dossierId)) ?? null };
}

/**
 * N-15 : dossier ouvert (`actif` ou `en_attente`, 409 sinon) et adresse demandée égale à celle de la fiche
 * (422 sinon ; changer l'adresse reste un acte distinct, journalisé, sur la fiche elle-même). Renvoie
 * l'adresse normalisée de la fiche.
 */
function verifierDossierPourAcces(dossier: DossierServeur, courriel: string): string {
  if (!STATUTS_ACCES_PORTAIL.includes(dossier.statut)) {
    throw new ErreurHttp(
      'conflit',
      'Le portail ne peut être ouvert que pour un dossier actif ou en attente.',
    );
  }
  const courrielFiche = normaliserCourriel(
    (dossier.donnees.coordonnees as { courriel?: unknown } | undefined)?.courriel,
  );
  if (!courrielFiche || normaliserCourriel(courriel) !== courrielFiche) {
    throw new ErreurHttp(
      'donnees_incoherentes',
      'L’adresse doit être celle de la fiche du dossier. Mettez d’abord à jour le courriel de la fiche.',
    );
  }
  return courrielFiche;
}

// ---------------------------------------------------------------------------
// Confirmation de l'adresse d'un dossier venu du portail (T-01)
// ---------------------------------------------------------------------------

routesPortail.post('/acces/adresse', authentifier(), async (c) => {
  const corps = await lireJson(c, requeteConfirmationAdressePortailSchema);
  const a = c.var.acteur;
  if (!estPersonnel(a.role)) throw new ErreurHttp('acces_refuse');
  const fs = firestoreServeur(c.env);
  await verifierLimite(c.env, fs, LIMITES.accesPortailUid, a.uid);

  const { dossier, controle } = await lireDossierPourAcces(c, fs, corps.dossierId);
  const courrielFiche = verifierDossierPourAcces(dossier, corps.courriel);
  // Autres canaux : adresse saisie par le personnel, rien à confirmer ni à écrire.
  if (dossier.donnees.canal !== 'portail') {
    return c.json(reponseConfirmationAdressePortailSchema.parse({ ok: true }));
  }

  const confirmation = {
    courriel: courrielFiche,
    confirmeLe: HEURE_SERVEUR,
    confirmePar: a.uid,
    moyen: corps.moyen,
  };
  const ecritures: Ecriture[] = [
    controle
      ? // Les doublons consignés à la pré-demande sont conservés.
        { type: 'modifier', chemin: controle.chemin, champs: { adressePortail: confirmation } }
      : {
          type: 'creer',
          chemin: cheminControle(dossier.id),
          donnees: { doublonsPotentiels: [], verifieLe: HEURE_SERVEUR, adressePortail: confirmation },
        },
    // Jamais l'adresse elle-même dans le journal.
    ecritureAudit({
      acteur: a,
      action: 'modification',
      cible: { type: 'dossier', id: dossier.id, dossierId: dossier.id },
      details: `Adresse courriel de la fiche confirmée avec la personne (${
        LIBELLES_MOYEN_CONFIRMATION_ADRESSE[corps.moyen]
      }${corps.precision ? ` : ${corps.precision}` : ''})`,
    }),
  ];
  const responsable = dossier.referentId ?? dossier.equipeIds[0] ?? null;
  if (responsable && responsable !== a.uid) {
    ecritures.push(
      ecritureNotification({
        destinataireId: responsable,
        type: 'systeme',
        titre: `Adresse courriel confirmée (${dossier.numero})`,
        corps:
          'L’adresse courriel de la fiche, saisie en ligne avec la pré-demande, a été confirmée avec la personne : l’accès au portail peut être ouvert.',
        lien: lienDossier(dossier.id),
        dossierId: dossier.id,
      }),
    );
  }
  try {
    await fs.ecrireLot(ecritures);
  } catch (e) {
    if (e instanceof ErreurFirestore && e.estConflit) {
      throw new ErreurHttp('conflit', 'Le dossier a été modifié entre-temps. Réessayez.');
    }
    throw e;
  }
  return c.json(reponseConfirmationAdressePortailSchema.parse({ ok: true }));
});

// ---------------------------------------------------------------------------
// Ouverture de l'accès au portail
// ---------------------------------------------------------------------------

routesPortail.post('/acces', authentifier(), async (c) => {
  const corps = await lireJson(c, requeteAccesPortailSchema);
  const a = c.var.acteur;
  if (!estPersonnel(a.role)) throw new ErreurHttp('acces_refuse');
  const fs = firestoreServeur(c.env);
  await verifierLimite(c.env, fs, LIMITES.accesPortailUid, a.uid);

  const { dossier, controle } = await lireDossierPourAcces(c, fs, corps.dossierId);
  const courrielFiche = verifierDossierPourAcces(dossier, corps.courriel);

  // T-01 : l'adresse d'un dossier venu du portail a été saisie par l'auteur de la pré-demande ; aucun compte
  // n'y est ouvert (ni invitation renvoyée) tant qu'un membre du personnel ne l'a pas confirmée avec la
  // personne (`POST /api/portail/acces/adresse`).
  if (!adressePortailConfirmee(dossier.donnees.canal, courrielFiche, controleAdresse(controle))) {
    throw new ErreurHttp(
      'conflit',
      'L’adresse courriel de ce dossier a été saisie en ligne par l’auteur de la pré-demande, qui n’est pas forcément la personne. Confirmez-la d’abord avec la personne (en personne ou à un numéro connu par une autre voie), puis ouvrez l’accès au portail.',
    );
  }

  const idt = identiteServeur(c.env);
  const compte = await idt.chercherParCourriel(courrielFiche);

  if (dossier.beneficiaireUid) {
    if (!compte || compte.uid !== dossier.beneficiaireUid) {
      throw new ErreurHttp(
        'conflit',
        'Ce dossier est déjà lié à un autre compte du portail. Retirez d’abord l’accès au portail, puis rouvrez-le.',
      );
    }
    const invitation = await inviterParCourriel(idt, c.env, courrielFiche, corps.envoyerInvitation);
    await fs.ecrireLot([
      ecritureAudit({
        acteur: a,
        action: 'modification',
        cible: { type: 'utilisateur', id: compte.uid, dossierId: dossier.id },
        details: 'Invitation au portail renvoyée',
      }),
    ]);
    return c.json(
      reponseAccesPortailSchema.parse({
        uid: compte.uid,
        existant: true,
        compteRemplace: false,
        courrielEnvoye: invitation.courrielEnvoye,
        ...(invitation.lien ? { lienMotDePasse: invitation.lien } : {}),
      }),
    );
  }

  // R-03 : un compte existant n'est jamais lié ; il est supprimé, puis un compte neuf est créé.
  if (compte) await supprimerCompteExistant(fs, idt, compte, dossier, a);

  const identite = (dossier.donnees.identite ?? {}) as { nom?: string; prenom?: string };
  // T-05 : tous les rendez-vous du dossier, par pages jusqu'au bout (aucune borne silencieuse).
  const rendezVous = await requeteComplete(fs, {
    collection: 'rendezVous',
    filtres: [['dossierId', '==', dossier.id]],
    champs: ['beneficiaireUid', 'reserveEnLigne'],
  });
  let uid: string;
  try {
    uid = await idt.creerCompte({
      courriel: courrielFiche,
      courrielVerifie: true,
      nomAffiche: `${identite.prenom ?? ''} ${identite.nom ?? ''}`.trim(),
    });
  } catch (e) {
    // Compte recréé à cette adresse entre-temps (inscription en ligne) : rien n'est lié.
    if (e instanceof ErreurIdentite && e.code === 'EMAIL_EXISTS') {
      throw new ErreurHttp('conflit', 'Un compte vient d’être créé à cette adresse. Réessayez.');
    }
    throw e;
  }
  const ecritures: Ecriture[] = [
    profilBeneficiaire(uid, courrielFiche, identite, dossier.id, a.uid),
    {
      type: 'modifier',
      chemin: `dossiers/${dossier.id}`,
      champs: { beneficiaireUid: uid, modifieLe: HEURE_SERVEUR, modifiePar: a.uid },
      precondition: { majLe: dossier.majLe },
    },
  ];
  // Rendez-vous du dossier posés par l'équipe sans compte lié (ou détachés par un retrait d'accès) : ils
  // suivent le compte neuf, puisque le portail les lit par `beneficiaireUid` (leur `visiblePortail` décide
  // toujours). Les réservations en ligne d'un compte retiré restent détachées.
  const rattachements: Ecriture[] = [];
  for (const r of rendezVous) {
    if (r.donnees.reserveEnLigne === true || typeof r.donnees.beneficiaireUid === 'string') continue;
    rattachements.push({
      type: 'modifier',
      chemin: r.chemin,
      champs: { beneficiaireUid: uid, modifieLe: HEURE_SERVEUR, modifiePar: a.uid },
    });
  }
  ecritures.push(
    ecritureAudit({
      acteur: a,
      action: 'creation',
      cible: { type: 'utilisateur', id: uid, dossierId: dossier.id },
      details: compte
        ? 'Compte du portail neuf créé et lié au dossier (adresse de la fiche), en remplacement du compte existant supprimé'
        : 'Compte du portail créé et lié au dossier (adresse de la fiche)',
    }),
  );
  // N-15 : le référent (à défaut, le premier membre de l'équipe) est prévenu de l'ouverture du portail.
  const responsable = dossier.referentId ?? dossier.equipeIds[0] ?? null;
  if (responsable && responsable !== a.uid) {
    ecritures.push(
      ecritureNotification({
        destinataireId: responsable,
        type: 'systeme',
        titre: `Accès au portail ouvert (${dossier.numero})`,
        corps: 'Un compte du portail a été créé et lié à ce dossier, à l’adresse courriel de la fiche.',
        lien: lienDossier(dossier.id),
        dossierId: dossier.id,
      }),
    );
  }
  // Liaison et premiers rattachements dans un même commit (≤ 500 écritures) ; le reste ensuite, par lots.
  const place = Math.max(0, 500 - ecritures.length);
  try {
    await idt.definirRevendications(uid, { role: 'beneficiaire' });
    await fs.ecrireLot([...ecritures, ...rattachements.slice(0, place)]);
  } catch (e) {
    await idt.supprimer(uid).catch(() => undefined);
    if (e instanceof ErreurFirestore && e.estConflit) {
      throw new ErreurHttp('conflit', 'Le dossier a été modifié entre-temps. Réessayez.');
    }
    throw e;
  }
  for (let i = place; i < rattachements.length; i += 500) {
    await fs.ecrireLot(rattachements.slice(i, i + 500)).catch((e: unknown) => {
      console.error(
        JSON.stringify({
          niveau: 'erreur',
          message: `Accès au portail : rendez-vous non rattachés au compte ${uid} (${(e as Error).message})`,
        }),
      );
    });
  }

  // Compte remplacé : le lien part toujours (seule la boîte de la fiche fait foi), quel que soit le choix.
  const invitation = await inviterParCourriel(idt, c.env, courrielFiche, corps.envoyerInvitation || !!compte);
  return c.json(
    reponseAccesPortailSchema.parse({
      uid,
      existant: false,
      compteRemplace: !!compte,
      courrielEnvoye: invitation.courrielEnvoye,
      ...(invitation.lien ? { lienMotDePasse: invitation.lien } : {}),
    }),
    201,
  );
});

/** Profil d'un compte bénéficiaire neuf ; courriel normalisé (R-02 : comparé à celui du jeton). */
function profilBeneficiaire(
  uid: string,
  courriel: string,
  identite: { nom?: string; prenom?: string },
  dossierId: string,
  par: string,
): Ecriture {
  return {
    type: 'creer',
    chemin: `utilisateurs/${uid}`,
    donnees: {
      courriel: normaliserCourriel(courriel),
      nom: identite.nom || '—',
      prenom: identite.prenom || '—',
      role: 'beneficiaire',
      actif: true,
      dossierId,
      creeLe: HEURE_SERVEUR,
      creePar: par,
      modifieLe: HEURE_SERVEUR,
    },
  };
}

// ---------------------------------------------------------------------------
// Retrait de l'accès au portail (R-01, R-08)
// ---------------------------------------------------------------------------

routesPortail.post('/acces/retrait', authentifier(), async (c) => {
  const corps = await lireJson(c, requeteRetraitAccesPortailSchema);
  const a = c.var.acteur;
  if (!estPersonnel(a.role)) throw new ErreurHttp('acces_refuse');
  const fs = firestoreServeur(c.env);
  await verifierLimite(c.env, fs, LIMITES.accesPortailUid, a.uid);

  const doc = await fs.lire(`dossiers/${corps.dossierId}`);
  if (!doc) throw new ErreurHttp('introuvable', 'Dossier introuvable.');
  const dossier = dossierDepuisDoc(doc);
  const ctx = contexteDossier(dossier, { securite: c.var.configSecurite });
  if (!peut(a, 'dossier.lireBase', ctx)) throw new ErreurHttp('introuvable', 'Dossier introuvable.');
  // Mêmes droits que « Accès au portail » ; sur un pré-dossier, ceux de sa validation (accueil compris).
  const autorise =
    peut(a, 'dossier.modifierBase', ctx) ||
    (dossier.statut === 'pre_dossier' &&
      peut(a, 'dossier.piloter', { ...ctx, pilotage: 'validation_pre_dossier' }));
  if (!autorise) throw new ErreurHttp('acces_refuse');

  const uid = dossier.beneficiaireUid;
  if (!uid) return c.json(reponseRetraitAccesPortailSchema.parse({ ok: true, retire: false }));

  const idt = identiteServeur(c.env);
  const preDossier = dossier.statut === 'pre_dossier';
  const [profil, compte, rendezVousDuCompte, lies, neutralisation] = await Promise.all([
    fs.lire(`utilisateurs/${uid}`),
    idt.lire(uid),
    // T-05 : rendez-vous du compte, par pages jusqu'au bout (égalité + tri `__name__` : index simple).
    requeteComplete(fs, { collection: 'rendezVous', filtres: [['beneficiaireUid', '==', uid]] }),
    fs.requete({
      collection: 'dossiers',
      filtres: [['beneficiaireUid', '==', uid]],
      champs: ['statut', 'beneficiaireUid'],
      limite: 20,
    }),
    // R-04, T-03 : sur un pré-dossier, contenus saisis en ligne par ce compte neutralisés.
    preDossier ? neutralisationPreDossier(fs, dossier, uid, a.uid) : Promise.resolve(null),
  ]);
  // Jamais un compte du personnel ; jamais un compte encore lié à un autre dossier ouvert : détaché seulement.
  const personnel =
    (!!profil && profil.donnees.role !== 'beneficiaire') ||
    (ROLES_PERSONNEL as readonly unknown[]).includes(compte?.revendications.role);
  const autreLien = lies.some(
    (d) => d.id !== dossier.id && STATUTS_LIEN_OUVERT.includes(String(d.donnees.statut)),
  );
  const supprimer = !personnel && !autreLien;

  const principales: Ecriture[] = [];
  if (profil && supprimer) {
    principales.push({ type: 'supprimer', chemin: profil.chemin, precondition: { majLe: profil.majLe } });
  } else if (profil && profil.donnees.dossierId === dossier.id) {
    principales.push({
      type: 'modifier',
      chemin: profil.chemin,
      champs: { dossierId: SUPPRIMER, modifieLe: HEURE_SERVEUR },
      precondition: { majLe: profil.majLe },
    });
  }
  principales.push({
    type: 'modifier',
    chemin: `dossiers/${dossier.id}`,
    champs: {
      beneficiaireUid: null,
      // T-03 : consentement saisi en ligne remis à `absent` (la pièce signée reste comme trace).
      ...(neutralisation?.champsDossier ?? {}),
      modifieLe: HEURE_SERVEUR,
      modifiePar: a.uid,
    },
    precondition: { majLe: dossier.majLe },
  });

  // Rendez-vous de ce dossier : réservations en ligne d'un pré-dossier annulées (identité non établie : N-03,
  // R-04) ; les autres sont détachés du compte (« Accès au portail » les rattachera au compte neuf).
  const suite: Ecriture[] = [];
  const duCompte = rendezVousDuCompte.filter(
    (r) => r.donnees.dossierId === dossier.id && r.donnees.beneficiaireUid === uid,
  );
  const annules = preDossier ? duCompte.filter((r) => estReservationEnLigneActive(r)) : [];
  suite.push(
    ...(await ecrituresAnnulationReservations(fs, annules, {
      acteurUid: a.uid,
      titre: `Rendez-vous réservé en ligne annulé (accès au portail retiré, ${dossier.numero})`,
      corps: 'L’identité de la personne n’a pas pu être établie : le créneau a été libéré.',
    })),
  );
  for (const r of duCompte) {
    if (annules.includes(r)) continue;
    suite.push({
      type: 'modifier',
      chemin: r.chemin,
      champs: { beneficiaireUid: null, modifieLe: HEURE_SERVEUR, modifiePar: a.uid },
    });
  }

  // R-04, T-03 : sur un pré-dossier, les pièces déposées par ce compte ne sont plus visibles au portail (le
  // compte neuf ne les voit pas comme les siennes) et portent une mention de provenance ; l'équipe les relit et
  // les rend visibles au besoin.
  suite.push(...(neutralisation?.ecrituresPieces ?? []));
  const piecesMasquees = neutralisation?.piecesMasquees ?? 0;
  const consentementNeutralise = neutralisation?.consentementNeutralise ?? false;

  principales.push(
    ecritureAudit({
      acteur: a,
      action: supprimer ? 'suppression' : 'modification',
      cible: { type: 'utilisateur', id: uid, dossierId: dossier.id },
      details: `Accès au portail retiré : ${
        supprimer
          ? 'compte du portail supprimé (compte et profil)'
          : personnel
            ? 'compte du personnel détaché, conservé'
            : 'compte détaché, conservé (lié à un autre dossier ouvert)'
      }${annules.length ? ` ; ${annules.length} rendez-vous réservé(s) en ligne annulé(s)` : ''}${
        piecesMasquees
          ? ` ; ${piecesMasquees} pièce(s) déposée(s) par ce compte masquée(s) au portail, provenance signalée`
          : ''
      }${
        consentementNeutralise
          ? ' ; consentement saisi en ligne neutralisé (statut « absent », sans partage), à recueillir auprès de la personne'
          : ''
      }`,
    }),
  );
  const responsable = dossier.referentId ?? dossier.equipeIds[0] ?? null;
  if (responsable && responsable !== a.uid) {
    principales.push(
      ecritureNotification({
        destinataireId: responsable,
        type: 'systeme',
        titre: `Accès au portail retiré (${dossier.numero})`,
        corps:
          'Le compte du portail lié à ce dossier a été retiré. « Accès au portail » ouvre un compte neuf.',
        lien: lienDossier(dossier.id),
        dossierId: dossier.id,
      }),
    );
  }
  try {
    // Dossier, profil, journal et premières écritures dans un même commit ; le reste par lots de 500.
    await validerParLots(fs, principales, suite);
  } catch (e) {
    if (e instanceof ErreurFirestore && e.estConflit) {
      throw new ErreurHttp('conflit', 'Le dossier a été modifié entre-temps. Réessayez.');
    }
    throw e;
  }
  if (supprimer) {
    // Après le commit (R-08) : un échec laisse un compte sans profil, qui n'ouvre plus rien.
    await supprimerCompteAuth(idt, uid).catch((e: unknown) => {
      console.error(
        JSON.stringify({
          niveau: 'erreur',
          message: `Retrait de l’accès au portail : compte ${uid} non supprimé (${(e as Error).message})`,
        }),
      );
    });
  }
  return c.json(
    reponseRetraitAccesPortailSchema.parse({
      ok: true,
      retire: true,
      rendezVousAnnules: annules.length,
      piecesMasquees,
      consentementNeutralise,
    }),
  );
});

// ---------------------------------------------------------------------------
// Réservations
// ---------------------------------------------------------------------------

/**
 * T-05 : réservations en ligne au plus pour le compte d'un pré-dossier (annulées comprises) ; au-delà, 429
 * `quota_depasse` jusqu'à l'examen de la demande.
 */
export const PLAFOND_RESERVATIONS_PRE_DOSSIER = 5;
/** Rendez-vous du compte d'un pré-dossier lus au plus pour ce décompte (page pleine : refus, échec fermé). */
const LECTURE_RESERVATIONS_PRE_DOSSIER = 50;
/** Rendez-vous à venir d'un compte lus au plus par le contrôle « un par catégorie » (page pleine : refus). */
export const MAX_RENDEZ_VOUS_A_VENIR = 100;

/** Statuts de dossier ouvrant la réservation en ligne (N-03 ; pré-dossier : adresse vérifiée exigée). */
const STATUTS_RESERVATION_EN_LIGNE = ['actif', 'pre_dossier'] as const;

routesPortail.post('/reservations', authentifier(), exigerRole('beneficiaire'), async (c) => {
  const corps = await lireJson(c, requeteReservationSchema);
  const a = c.var.acteur;
  if (!a.dossierId) throw new ErreurHttp('acces_refuse', 'Aucun dossier n’est associé à votre compte.');
  const fs = firestoreServeur(c.env);
  await verifierLimite(c.env, fs, LIMITES.reservationUid, a.uid);
  const { configs } = await lireConfigs(fs, ['portail']);
  if (!configs.portail.modules.priseRdv.actif) throw new ErreurHttp('module_inactif');
  const dossierId = a.dossierId;

  let rendezVousId: string;
  try {
    rendezVousId = await fs.transaction(async (tx) => {
      const docs = await tx.lireLot([`creneaux/${corps.creneauId}`, `dossiers/${dossierId}`]);
      const creneau = docs.get(`creneaux/${corps.creneauId}`);
      const docDossier = docs.get(`dossiers/${dossierId}`);
      if (!creneau || creneau.donnees.statut !== 'libre') throw new ErreurHttp('creneau_indisponible');
      if (!docDossier || docDossier.donnees.beneficiaireUid !== a.uid) throw new ErreurHttp('acces_refuse');
      // N-03 : réservation en ligne sur un dossier actif, ou sur un pré-dossier (premier créneau dès la
      // pré-demande) si l'adresse du compte est vérifiée ; jamais en attente, refusé, clos ou archivé. Une
      // réservation faite depuis le pré-dossier est annulée à la fusion et au retrait de l'accès (R-04).
      const statutDossier = docDossier.donnees.statut;
      if (statutDossier === 'pre_dossier' && !c.var.jeton.courrielVerifie) {
        throw new ErreurHttp(
          'acces_refuse',
          'Confirmez d’abord votre adresse courriel (lien reçu par courriel) pour réserver un rendez-vous.',
        );
      }
      if (!(STATUTS_RESERVATION_EN_LIGNE as readonly unknown[]).includes(statutDossier)) {
        throw new ErreurHttp(
          'acces_refuse',
          'La réservation en ligne n’est pas possible pour ce dossier : contactez l’équipe.',
        );
      }
      const debut = enMs(creneau.donnees.debut);
      const fin = enMs(creneau.donnees.fin);
      if (debut === null || fin === null || debut < Date.now() + DELAI_RESERVATION_HEURES * 3600_000) {
        throw new ErreurHttp('creneau_indisponible');
      }
      const categorie = String(creneau.donnees.categorie ?? 'accueil') as CategorieRendezVous;

      // Un seul rendez-vous futur réservé en ligne par bénéficiaire et par catégorie (T-05) : seuls les
      // rendez-vous à venir du compte sont lus (index composite `beneficiaireUid` + `debut`), quel que soit le
      // nombre de rendez-vous passés ou annulés accumulés ; une page pleine refuse (échec fermé).
      const maintenant = Date.now();
      const aVenir = await tx.requete({
        collection: 'rendezVous',
        filtres: [
          ['beneficiaireUid', '==', a.uid],
          ['debut', '>', HorodatageFs.depuisMs(maintenant)],
        ],
        tri: [{ champ: 'debut' }],
        champs: ['categorie', 'debut', 'statut', 'reserveEnLigne'],
        limite: MAX_RENDEZ_VOUS_A_VENIR,
      });
      if (aVenir.length >= MAX_RENDEZ_VOUS_A_VENIR) {
        throw new ErreurHttp(
          'quota_depasse',
          'Trop de rendez-vous à venir sont associés à votre compte : contactez l’organisme pour en prendre un autre.',
        );
      }
      // T-05 : nombre total de réservations en ligne d'un compte de pré-dossier plafonné (annulées comprises).
      // Égalité + tri `__name__` : index simple ; une page pleine refuse (échec fermé).
      if (statutDossier === 'pre_dossier') {
        const tous = await tx.requete({
          collection: 'rendezVous',
          filtres: [['beneficiaireUid', '==', a.uid]],
          tri: [{ champ: '__name__' }],
          champs: ['reserveEnLigne'],
          limite: LECTURE_RESERVATIONS_PRE_DOSSIER,
        });
        const reservees = tous.filter((r) => r.donnees.reserveEnLigne === true).length;
        if (
          tous.length >= LECTURE_RESERVATIONS_PRE_DOSSIER ||
          reservees >= PLAFOND_RESERVATIONS_PRE_DOSSIER
        ) {
          throw new ErreurHttp(
            'quota_depasse',
            `Vous avez atteint le nombre maximal de réservations en ligne (${PLAFOND_RESERVATIONS_PRE_DOSSIER}) avant l’examen de votre demande. L’équipe vous recontactera.`,
          );
        }
      }
      if (
        aVenir.some(
          (r) =>
            r.donnees.reserveEnLigne === true &&
            r.donnees.categorie === categorie &&
            STATUTS_RDV_ACTIFS.includes(String(r.donnees.statut)) &&
            (enMs(r.donnees.debut) ?? 0) > maintenant,
        )
      ) {
        throw new ErreurHttp(
          'conflit',
          'Vous avez déjà un rendez-vous à venir de ce type. Annulez-le avant d’en réserver un autre.',
        );
      }

      const d = dossierDepuisDoc(docDossier);
      const identite = (d.donnees.identite ?? {}) as { nom?: string; prenom?: string; nomUsage?: string };
      const id = idAleatoire();
      const intervenantId = String(creneau.donnees.intervenantId ?? '');
      tx.ecrire(
        {
          type: 'modifier',
          chemin: `creneaux/${corps.creneauId}`,
          champs: { statut: 'reserve', rendezVousId: id, modifieLe: HEURE_SERVEUR, modifiePar: a.uid },
          precondition: { majLe: creneau.majLe },
        },
        {
          type: 'creer',
          chemin: `rendezVous/${id}`,
          donnees: {
            titre: `Rendez-vous — ${LIBELLES_CATEGORIE_RDV[categorie] ?? 'Accueil'}`,
            type: 'individuel',
            categorie,
            debut:
              creneau.donnees.debut instanceof HorodatageFs
                ? creneau.donnees.debut
                : HorodatageFs.depuisMs(debut),
            fin:
              creneau.donnees.fin instanceof HorodatageFs ? creneau.donnees.fin : HorodatageFs.depuisMs(fin),
            dossierId,
            dossierNumero: d.numero,
            beneficiaireNom: nomComplet({ nom: identite.nom ?? '', prenom: identite.prenom ?? '' }),
            beneficiaireUid: a.uid,
            intervenantIds: intervenantId ? [intervenantId] : [],
            lieu: creneau.donnees.lieu ?? { type: 'salle' },
            statut: 'planifie',
            visiblePortail: true,
            rappels: { envoyes: [] },
            creneauId: corps.creneauId,
            reserveEnLigne: true,
            ...(corps.motif ? { motifPortail: corps.motif } : {}),
            creeLe: HEURE_SERVEUR,
            creePar: a.uid,
            modifieLe: HEURE_SERVEUR,
            modifiePar: a.uid,
          },
        },
        ecritureAudit({
          acteur: a,
          action: 'creation',
          cible: { type: 'rendezVous', id, dossierId },
          details: 'Réservation en ligne d’un créneau',
        }),
      );
      if (intervenantId) {
        tx.ecrire(
          ecritureNotification({
            destinataireId: intervenantId,
            type: 'systeme',
            titre: `Rendez-vous réservé en ligne (${d.numero})`,
            lien: lienDossier(dossierId, 'rendez-vous'),
            dossierId,
          }),
        );
      }
      return id;
    });
  } catch (e) {
    if (e instanceof ErreurFirestore && e.estConflit) throw new ErreurHttp('creneau_indisponible');
    throw e;
  }
  return c.json(reponseReservationSchema.parse({ rendezVousId }), 201);
});

routesPortail.delete('/reservations/:rendezVousId', authentifier(), exigerRole('beneficiaire'), async (c) => {
  const { rendezVousId } = lireParametres(c, parametresReservationSchema);
  const a = c.var.acteur;
  const fs = firestoreServeur(c.env);
  await verifierLimite(c.env, fs, LIMITES.reservationUid, a.uid);

  try {
    await fs.transaction(async (tx) => {
      const rdv = await tx.lire(`rendezVous/${rendezVousId}`);
      // Rendez-vous d'un autre bénéficiaire : même réponse qu'un rendez-vous inexistant.
      if (!rdv || rdv.donnees.beneficiaireUid !== a.uid) throw new ErreurHttp('introuvable');
      if (!STATUTS_RDV_ACTIFS.includes(String(rdv.donnees.statut))) {
        throw new ErreurHttp('conflit', 'Ce rendez-vous ne peut plus être annulé.');
      }
      const debut = enMs(rdv.donnees.debut) ?? 0;
      if (debut - Date.now() < DELAI_ANNULATION_HEURES * 3600_000) {
        throw new ErreurHttp(
          'conflit',
          `L’annulation en ligne n’est possible que jusqu’à ${DELAI_ANNULATION_HEURES} h avant le rendez-vous. Contactez l’organisme.`,
        );
      }
      tx.ecrire({
        type: 'modifier',
        chemin: rdv.chemin,
        champs: { statut: 'annule', modifieLe: HEURE_SERVEUR, modifiePar: a.uid },
        precondition: { majLe: rdv.majLe },
      });
      const creneauId = rdv.donnees.creneauId;
      if (typeof creneauId === 'string' && creneauId) {
        const creneau = await tx.lire(`creneaux/${creneauId}`);
        if (creneau && creneau.donnees.rendezVousId === rendezVousId) {
          tx.ecrire({
            type: 'modifier',
            chemin: creneau.chemin,
            champs: { statut: 'libre', rendezVousId: SUPPRIMER, modifieLe: HEURE_SERVEUR, modifiePar: a.uid },
            precondition: { majLe: creneau.majLe },
          });
        }
      }
      const dossierId = typeof rdv.donnees.dossierId === 'string' ? rdv.donnees.dossierId : undefined;
      for (const uid of (Array.isArray(rdv.donnees.intervenantIds) ? rdv.donnees.intervenantIds : []).slice(
        0,
        10,
      )) {
        if (typeof uid !== 'string') continue;
        tx.ecrire(
          ecritureNotification({
            destinataireId: uid,
            type: 'systeme',
            titre: `Rendez-vous annulé en ligne${rdv.donnees.dossierNumero ? ` (${String(rdv.donnees.dossierNumero)})` : ''}`,
            lien: dossierId ? lienDossier(dossierId, 'rendez-vous') : '/agenda/',
            ...(dossierId ? { dossierId } : {}),
          }),
        );
      }
      tx.ecrire(
        ecritureAudit({
          acteur: a,
          action: 'modification',
          cible: { type: 'rendezVous', id: rendezVousId, ...(dossierId ? { dossierId } : {}) },
          details: 'Annulation en ligne',
        }),
      );
    });
  } catch (e) {
    if (e instanceof ErreurFirestore && e.estConflit) {
      throw new ErreurHttp('conflit', 'Le rendez-vous a été modifié entre-temps. Réessayez.');
    }
    throw e;
  }
  return c.json({ ok: true as const });
});
