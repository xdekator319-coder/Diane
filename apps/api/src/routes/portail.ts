/**
 * Portail bénéficiaire.
 *
 * POST   /api/portail/inscription                 public (module autoInscription) — réponse neutre
 * POST   /api/portail/pre-demande                 bénéficiaire sans dossier, adresse vérifiée — pré-dossier +
 *                                                 détection de doublons
 * POST   /api/portail/acces                       personnel rédacteur de la fiche — crée/lie le compte bénéficiaire
 *                                                 à l'adresse de la fiche (N-15) ; un compte existant est d'abord
 *                                                 repris en main (mot de passe, sessions, lien : N-01)
 * POST   /api/portail/reservations                bénéficiaire d'un dossier `actif` (module priseRdv, N-03) —
 *                                                 transaction créneau → rendez-vous
 * DELETE /api/portail/reservations/:rendezVousId  bénéficiaire — annulation
 */
import {
  cleDoublon,
  DOMAINES_EVALUATION,
  estDoublonPotentiel,
  estPersonnel,
  genererNumeroDossier,
  jetonsRecherche,
  LIBELLES_CATEGORIE_RDV,
  nomComplet,
  normaliser,
  chiffres,
  parametresReservationSchema,
  peut,
  peutTraiterPreDossiers,
  requeteAccesPortailSchema,
  requeteInscriptionSchema,
  requetePreDemandeSchema,
  requeteReservationSchema,
  reponseAccesPortailSchema,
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
import { Hono } from 'hono';
import { z } from 'zod';

import type { AppEnv } from '../env';
import { acteurDepuisDoc } from '../lib/acteur';
import { ecritureAudit } from '../lib/audit';
import { authentifier, exigerRole } from '../lib/auth';
import { lireConfigPubliqueEnCache, lireConfigs } from '../lib/config';
import { contexteDossier, dossierDepuisDoc } from '../lib/dossiers';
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
import { ErreurIdentite } from '../lib/identite';
import { ipClient, LIMITES, limiteMemoire, verifierLimite, verifierLimites } from '../lib/limites';
import { ecritureNotification, lienDossier } from '../lib/notifications';
import { normaliserCourriel, prendrePossessionCompte } from '../lib/rattachement';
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
          courriel: corps.courriel,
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
// Accès au portail pour un dossier existant
// ---------------------------------------------------------------------------

routesPortail.post('/acces', authentifier(), async (c) => {
  const corps = await lireJson(c, requeteAccesPortailSchema);
  const a = c.var.acteur;
  if (!estPersonnel(a.role)) throw new ErreurHttp('acces_refuse');
  const fs = firestoreServeur(c.env);
  await verifierLimite(c.env, fs, LIMITES.accesPortailUid, a.uid);

  const doc = await fs.lire(`dossiers/${corps.dossierId}`);
  if (!doc) throw new ErreurHttp('introuvable', 'Dossier introuvable.');
  const dossier = dossierDepuisDoc(doc);
  const ctx = contexteDossier(dossier, { securite: c.var.configSecurite });
  if (!peut(a, 'dossier.lireBase', ctx)) throw new ErreurHttp('introuvable', 'Dossier introuvable.');
  if (!peut(a, 'dossier.modifierBase', ctx)) throw new ErreurHttp('acces_refuse');

  // N-15 : portail ouvert seulement pour un dossier ouvert, et à l'adresse de la fiche (changer l'adresse
  // reste un acte distinct, journalisé, sur la fiche elle-même).
  if (!STATUTS_ACCES_PORTAIL.includes(dossier.statut)) {
    throw new ErreurHttp(
      'conflit',
      'Le portail ne peut être ouvert que pour un dossier actif ou en attente.',
    );
  }
  const courrielFiche = normaliserCourriel(
    (dossier.donnees.coordonnees as { courriel?: unknown } | undefined)?.courriel,
  );
  if (!courrielFiche || normaliserCourriel(corps.courriel) !== courrielFiche) {
    throw new ErreurHttp(
      'donnees_incoherentes',
      'L’adresse doit être celle de la fiche du dossier. Mettez d’abord à jour le courriel de la fiche.',
    );
  }

  const idt = identiteServeur(c.env);
  const compte = await idt.chercherParCourriel(corps.courriel);

  if (dossier.beneficiaireUid) {
    if (!compte || compte.uid !== dossier.beneficiaireUid) {
      throw new ErreurHttp('conflit', 'Ce dossier est déjà lié à un autre compte.');
    }
    const invitation = await inviterParCourriel(idt, c.env, corps.courriel, corps.envoyerInvitation);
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
        courrielEnvoye: invitation.courrielEnvoye,
        ...(invitation.lien ? { lienMotDePasse: invitation.lien } : {}),
      }),
    );
  }

  const identite = (dossier.donnees.identite ?? {}) as { nom?: string; prenom?: string };
  const ecritures: Ecriture[] = [];
  let uid: string;
  let cree = false;
  let invitation: { courrielEnvoye: boolean; lien?: string } | null = null;
  if (compte) {
    // S-01 : on ne lie à un dossier qu'un compte dont l'adresse a été vérifiée par son titulaire.
    if (!compte.courrielVerifie) {
      throw new ErreurHttp(
        'conflit',
        'Ce compte n’a pas confirmé son adresse courriel : il ne peut pas être lié au dossier.',
      );
    }
    const profil = await fs.lire(`utilisateurs/${compte.uid}`);
    if (
      (profil && profil.donnees.role !== 'beneficiaire') ||
      (ROLES_PERSONNEL as readonly unknown[]).includes(compte.revendications.role)
    ) {
      throw new ErreurHttp('conflit', 'Cette adresse appartient à un compte du personnel.');
    }
    if (profil && typeof profil.donnees.dossierId === 'string' && profil.donnees.dossierId !== dossier.id) {
      throw new ErreurHttp('conflit', 'Ce compte est déjà lié à un autre dossier.');
    }
    uid = compte.uid;
    // N-01 : le compte a pu être créé par un tiers avec l'adresse de la personne. Avant de le lier : mot de
    // passe remplacé, sessions révoquées, lien de définition du mot de passe envoyé à l'adresse. Un échec
    // lève une erreur ici : rien n'est lié.
    invitation = await prendrePossessionCompte(idt, c.env, uid, compte.courriel ?? corps.courriel);
    if (profil) {
      ecritures.push({
        type: 'modifier',
        chemin: `utilisateurs/${uid}`,
        champs: { dossierId: dossier.id, jetonsValidesApres: HEURE_SERVEUR, modifieLe: HEURE_SERVEUR },
        precondition: { majLe: profil.majLe },
      });
    } else {
      ecritures.push(
        profilBeneficiaire(uid, corps.courriel, identite, dossier.id, a.uid, { jetonsValidesApres: true }),
      );
    }
    if (compte.revendications.role !== 'beneficiaire') {
      await idt.definirRevendications(uid, { ...compte.revendications, role: 'beneficiaire' });
    }
  } else {
    uid = await idt.creerCompte({
      courriel: corps.courriel,
      courrielVerifie: true,
      nomAffiche: `${identite.prenom ?? ''} ${identite.nom ?? ''}`.trim(),
    });
    cree = true;
    ecritures.push(profilBeneficiaire(uid, corps.courriel, identite, dossier.id, a.uid));
  }

  ecritures.push({
    type: 'modifier',
    chemin: `dossiers/${dossier.id}`,
    champs: { beneficiaireUid: uid, modifieLe: HEURE_SERVEUR, modifiePar: a.uid },
    precondition: { majLe: dossier.majLe },
  });
  ecritures.push(
    ecritureAudit({
      acteur: a,
      action: 'creation',
      cible: { type: 'utilisateur', id: uid, dossierId: dossier.id },
      details: cree
        ? 'Compte du portail créé et lié au dossier (adresse de la fiche)'
        : 'Compte existant lié au dossier (adresse de la fiche) : mot de passe remplacé, sessions révoquées, lien de définition du mot de passe envoyé',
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
        corps: 'Un compte du portail a été lié à ce dossier, à l’adresse courriel de la fiche.',
        lien: lienDossier(dossier.id),
        dossierId: dossier.id,
      }),
    );
  }
  try {
    if (cree) await idt.definirRevendications(uid, { role: 'beneficiaire' });
    await fs.ecrireLot(ecritures);
  } catch (e) {
    if (cree) await idt.supprimer(uid).catch(() => undefined);
    if (e instanceof ErreurFirestore && e.estConflit) {
      throw new ErreurHttp('conflit', 'Le dossier a été modifié entre-temps. Réessayez.');
    }
    throw e;
  }

  invitation ??= await inviterParCourriel(idt, c.env, corps.courriel, corps.envoyerInvitation);
  return c.json(
    reponseAccesPortailSchema.parse({
      uid,
      existant: !cree,
      courrielEnvoye: invitation.courrielEnvoye,
      ...(invitation.lien ? { lienMotDePasse: invitation.lien } : {}),
    }),
    cree ? 201 : 200,
  );
});

function profilBeneficiaire(
  uid: string,
  courriel: string,
  identite: { nom?: string; prenom?: string },
  dossierId: string,
  par: string,
  o: { jetonsValidesApres?: boolean } = {},
): Ecriture {
  return {
    type: 'creer',
    chemin: `utilisateurs/${uid}`,
    donnees: {
      courriel,
      nom: identite.nom || '—',
      prenom: identite.prenom || '—',
      role: 'beneficiaire',
      actif: true,
      dossierId,
      ...(o.jetonsValidesApres ? { jetonsValidesApres: HEURE_SERVEUR } : {}),
      creeLe: HEURE_SERVEUR,
      creePar: par,
      modifieLe: HEURE_SERVEUR,
    },
  };
}

// ---------------------------------------------------------------------------
// Réservations
// ---------------------------------------------------------------------------

const STATUTS_RDV_ACTIFS = ['planifie', 'confirme'];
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
      // pré-demande) si l'adresse du compte est vérifiée ; jamais en attente, refusé, clos ou archivé. À la
      // fusion, une réservation faite depuis le pré-dossier est annulée si le compte n'est pas rattaché.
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

      // Un seul rendez-vous futur réservé en ligne par bénéficiaire et par catégorie.
      const existants = await tx.requete({
        collection: 'rendezVous',
        filtres: [['beneficiaireUid', '==', a.uid]],
        champs: ['categorie', 'debut', 'statut', 'reserveEnLigne'],
        limite: 200,
      });
      const maintenant = Date.now();
      if (
        existants.some(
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
