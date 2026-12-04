/**
 * Administration des comptes (superadmin uniquement — non délégable).
 *
 * POST  /api/admin/utilisateurs                   compte bénéficiaire libre ou orphelin à l'adresse : supprimé
 *                                                 puis remplacé (T-07b) ; sinon 409
 * PATCH /api/admin/utilisateurs/:uid
 * POST  /api/admin/utilisateurs/:uid/reinitialiser-mfa
 * POST  /api/admin/utilisateurs/:uid/lien-mot-de-passe
 */
import {
  estPersonnel,
  parametresUtilisateurSchema,
  PERMISSIONS_AUCUNES,
  requeteCreerUtilisateurSchema,
  requeteLienMotDePasseSchema,
  requeteModifierUtilisateurSchema,
  reponseCreerUtilisateurSchema,
  reponseLienMotDePasseSchema,
  type Domaine,
  type Permissions,
  type Role,
} from '@diane/shared';
import { Hono } from 'hono';

import type { AppEnv, Env } from '../env';
import { ecritureAudit } from '../lib/audit';
import { authentifier, exigerRole } from '../lib/auth';
import { supprimerCompteBeneficiaireLibre } from '../lib/comptes-portail';
import { ErreurHttp } from '../lib/erreurs';
import { HEURE_SERVEUR, SUPPRIMER, type Ecriture } from '../lib/firestore';
import { ErreurIdentite, type Identite, type ModificationCompte } from '../lib/identite';
import { LIMITES, verifierLimite } from '../lib/limites';
import {
  estDev,
  firestoreServeur,
  hoteEmulateurAuth,
  identiteServeur,
  urlApplication,
} from '../lib/services';
import { lireJson, lireParametres } from '../lib/validation';

export const routesAdminUtilisateurs = new Hono<AppEnv>();

routesAdminUtilisateurs.use('*', authentifier(), exigerRole('superadmin'));

/** URL de retour après définition du mot de passe. */
export function urlRetourConnexion(env: Env): string | undefined {
  const base = urlApplication(env);
  return base ? `${base}/connexion/` : undefined;
}

/**
 * Le lien brut de (re)définition du mot de passe ne sort de l'API qu'en développement avec l'émulateur
 * Auth (S-09) : en production, seul Firebase l'envoie, à l'adresse du compte (`accounts:sendOobCode`).
 */
export function lienRenvoyable(env: Env): boolean {
  return estDev(env) && !!hoteEmulateurAuth(env);
}

/**
 * Envoie le courriel de définition du mot de passe (Firebase Authentication). Le lien n'est jamais
 * renvoyé au personnel, sauf en développement avec l'émulateur (S-09).
 */
export async function inviterParCourriel(
  idt: Identite,
  env: Env,
  courriel: string,
  envoyer: boolean,
): Promise<{ courrielEnvoye: boolean; lien?: string }> {
  const continueUrl = urlRetourConnexion(env);
  let courrielEnvoye = false;
  if (envoyer) {
    try {
      await idt.lienMotDePasse(courriel, { envoyer: true, continueUrl });
      courrielEnvoye = true;
    } catch {
      courrielEnvoye = false;
    }
  }
  if (!lienRenvoyable(env)) return { courrielEnvoye };
  try {
    const { lien } = await idt.lienMotDePasse(courriel, { envoyer: false, continueUrl });
    return { courrielEnvoye, ...(lien ? { lien } : {}) };
  } catch {
    return { courrielEnvoye };
  }
}

// ---------------------------------------------------------------------------
// Création d'un compte du personnel
// ---------------------------------------------------------------------------

routesAdminUtilisateurs.post('/', async (c) => {
  const corps = await lireJson(c, requeteCreerUtilisateurSchema);
  const acteur = c.var.acteur;
  const fs = firestoreServeur(c.env);
  const idt = identiteServeur(c.env);

  // T-07b : n'importe qui peut créer en ligne un compte (non vérifié) à l'adresse d'un futur membre du
  // personnel. Un compte bénéficiaire libre (aucun dossier ouvert, aucun pré-dossier en attente) ou un compte
  // d'authentification orphelin est supprimé puis remplacé ; sinon 409, avec ce qu'il faut faire d'abord.
  const existant = await idt.chercherParCourriel(corps.courriel);
  if (existant) {
    await supprimerCompteBeneficiaireLibre(fs, idt, existant, {
      acteur,
      refus: {
        personnel:
          'Un compte du personnel existe déjà avec cette adresse courriel : modifiez-le (ou réactivez-le) depuis la liste des comptes au lieu d’en créer un autre.',
        preDossier: (numero) =>
          `Un compte du portail à cette adresse est lié au pré-dossier ${numero} en attente : traitez d’abord le pré-dossier ${numero} (validation, fusion ou refus), puis créez le compte.`,
        dossierOuvert: (numero) =>
          `Un compte du portail à cette adresse est lié au dossier ${numero} : retirez d’abord l’accès au portail du dossier ${numero}, puis créez le compte.`,
      },
      audit: (detaches) => ({
        details: `Compte du portail existant à l’adresse d’un compte du personnel à créer supprimé (${
          existant.courrielVerifie ? 'adresse vérifiée' : 'adresse non vérifiée'
        })${detaches > 0 ? ` ; ${detaches} dossier(s) fermé(s) détaché(s)` : ''}`,
      }),
    });
  }

  let uid: string;
  try {
    uid = await idt.creerCompte({
      courriel: corps.courriel,
      // La prise de possession se fait par le lien de définition du mot de passe envoyé à cette adresse.
      courrielVerifie: true,
      nomAffiche: `${corps.prenom} ${corps.nom}`,
    });
  } catch (e) {
    // Compte recréé à cette adresse entre-temps (inscription en ligne) : rien n'est créé.
    if (e instanceof ErreurIdentite && e.code === 'EMAIL_EXISTS') {
      throw new ErreurHttp('conflit', 'Un compte vient d’être créé à cette adresse. Réessayez.');
    }
    throw e;
  }

  const permissions: Permissions | undefined =
    corps.role === 'admin' ? (corps.permissions ?? { ...PERMISSIONS_AUCUNES }) : undefined;
  try {
    await idt.definirRevendications(uid, { role: corps.role });
    await fs.ecrireLot([
      {
        type: 'creer',
        chemin: `utilisateurs/${uid}`,
        donnees: {
          courriel: corps.courriel,
          nom: corps.nom,
          prenom: corps.prenom,
          role: corps.role,
          actif: true,
          ...(permissions ? { permissions } : {}),
          ...(corps.poles ? { poles: corps.poles } : {}),
          ...(corps.telephone ? { telephone: corps.telephone } : {}),
          creeLe: HEURE_SERVEUR,
          creePar: acteur.uid,
          modifieLe: HEURE_SERVEUR,
          modifiePar: acteur.uid,
        },
      },
      {
        type: 'creer',
        chemin: `equipe/${uid}`,
        donnees: {
          nom: corps.nom,
          prenom: corps.prenom,
          role: corps.role,
          actif: true,
          ...(corps.poles ? { poles: corps.poles } : {}),
        },
      },
      ecritureAudit({
        acteur,
        action: 'creation',
        cible: { type: 'utilisateur', id: uid },
        details: `Compte du personnel créé (rôle : ${corps.role})${
          existant ? ', en remplacement du compte du portail existant supprimé' : ''
        }`,
      }),
    ]);
  } catch (e) {
    // Annulation : aucun compte d'authentification orphelin.
    await idt.supprimer(uid).catch(() => undefined);
    throw e;
  }

  const invitation = await inviterParCourriel(idt, c.env, corps.courriel, corps.envoyerInvitation);
  return c.json(
    reponseCreerUtilisateurSchema.parse({
      uid,
      courrielEnvoye: invitation.courrielEnvoye,
      ...(invitation.lien ? { lienMotDePasse: invitation.lien } : {}),
    }),
    201,
  );
});

// ---------------------------------------------------------------------------
// Modification (rôle, permissions, pôles, nom, actif)
// ---------------------------------------------------------------------------

routesAdminUtilisateurs.patch('/:uid', async (c) => {
  const { uid } = lireParametres(c, parametresUtilisateurSchema);
  const corps = await lireJson(c, requeteModifierUtilisateurSchema);
  const acteur = c.var.acteur;
  const fs = firestoreServeur(c.env);

  const bilan = await fs.transaction(async (tx) => {
    const doc = await tx.lire(`utilisateurs/${uid}`);
    if (!doc) throw new ErreurHttp('introuvable', 'Utilisateur introuvable.');
    const d = doc.donnees;
    const roleActuel = d.role as Role;
    const actifActuel = d.actif === true;
    const role: Role = corps.role ?? roleActuel;
    const actif = corps.actif ?? actifActuel;

    // Un compte bénéficiaire reste bénéficiaire ; un compte du personnel reste du personnel.
    if (estPersonnel(roleActuel) !== estPersonnel(role)) {
      throw new ErreurHttp(
        'requete_invalide',
        'Un compte du personnel ne peut pas devenir un compte bénéficiaire (et inversement).',
      );
    }
    if (uid === acteur.uid) {
      if (role !== 'superadmin') {
        throw new ErreurHttp(
          'acces_refuse',
          'Vous ne pouvez pas retirer votre propre rôle de super administrateur.',
        );
      }
      if (!actif) throw new ErreurHttp('acces_refuse', 'Vous ne pouvez pas désactiver votre propre compte.');
    }
    // Garde du dernier super administrateur actif (la lecture en transaction verrouille le résultat).
    if (roleActuel === 'superadmin' && actifActuel && (role !== 'superadmin' || !actif)) {
      const autres = await tx.requete({
        collection: 'utilisateurs',
        filtres: [
          ['role', '==', 'superadmin'],
          ['actif', '==', true],
        ],
        champs: ['__name__'],
        limite: 2,
      });
      if (autres.filter((u) => u.id !== uid).length === 0) {
        throw new ErreurHttp(
          'conflit',
          'Impossible de retirer ou de désactiver le dernier super administrateur actif.',
        );
      }
    }

    const champs: Record<string, unknown> = { modifieLe: HEURE_SERVEUR, modifiePar: acteur.uid };
    if (corps.role !== undefined) champs.role = role;
    if (corps.actif !== undefined) champs.actif = actif;
    // S-10 : une désactivation invalide immédiatement les jetons déjà émis (vérifié par `authentifier`).
    if (actifActuel && !actif) champs.jetonsValidesApres = HEURE_SERVEUR;
    if (corps.nom !== undefined) champs.nom = corps.nom;
    if (corps.prenom !== undefined) champs.prenom = corps.prenom;
    if (corps.poles !== undefined) champs.poles = corps.poles;
    if (corps.telephone !== undefined) champs.telephone = corps.telephone ?? SUPPRIMER;
    if (role === 'admin') {
      if (corps.permissions !== undefined)
        champs.permissions = corps.permissions ?? { ...PERMISSIONS_AUCUNES };
      else if (!d.permissions) champs.permissions = { ...PERMISSIONS_AUCUNES };
    } else if (d.permissions !== undefined || corps.permissions !== undefined) {
      // Les permissions granulaires ne concernent que le rôle admin.
      champs.permissions = SUPPRIMER;
    }

    const ecritures: Ecriture[] = [
      { type: 'modifier', chemin: `utilisateurs/${uid}`, champs, precondition: { majLe: doc.majLe } },
    ];
    if (estPersonnel(role)) {
      const poles = (corps.poles ?? (Array.isArray(d.poles) ? d.poles : undefined)) as Domaine[] | undefined;
      ecritures.push({
        type: 'remplacer',
        chemin: `equipe/${uid}`,
        donnees: {
          nom: corps.nom ?? d.nom,
          prenom: corps.prenom ?? d.prenom,
          role,
          actif,
          ...(poles ? { poles } : {}),
        },
      });
    }
    const droitsModifies =
      corps.role !== undefined || corps.permissions !== undefined || corps.poles !== undefined;
    const elements = Object.keys(corps).sort().join(', ');
    ecritures.push(
      ecritureAudit({
        acteur,
        action: droitsModifies ? 'permission' : 'modification',
        cible: { type: 'utilisateur', id: uid },
        details: `Champs modifiés : ${elements}${role !== roleActuel ? ` (rôle : ${roleActuel} → ${role})` : ''}${
          actif !== actifActuel ? (actif ? ' — compte réactivé' : ' — compte désactivé') : ''
        }`,
      }),
    );
    tx.ecrire(...ecritures);
    return {
      roleChange: role !== roleActuel,
      role,
      actifChange: actif !== actifActuel,
      actif,
      nomAffiche:
        corps.nom !== undefined || corps.prenom !== undefined
          ? `${corps.prenom ?? d.prenom} ${corps.nom ?? d.nom}`
          : undefined,
    };
  });

  // Synchronisation du compte d'authentification (après le profil : en cas d'échec, l'écart claim/profil
  // est refusé par l'API et les règles — défaillance sûre). Une seule sous-requête.
  const m: ModificationCompte = {};
  if (bilan.roleChange) m.revendications = { role: bilan.role };
  if (bilan.actifChange) {
    m.desactive = !bilan.actif;
    if (!bilan.actif) m.revoquerJetons = true;
  }
  if (bilan.nomAffiche) m.nomAffiche = bilan.nomAffiche;
  if (Object.keys(m).length > 0) {
    try {
      await identiteServeur(c.env).modifier(uid, m);
    } catch {
      throw new ErreurHttp(
        'service_indisponible',
        'Le profil a été mis à jour, mais le compte d’authentification n’a pas pu être synchronisé. Réessayez.',
      );
    }
  }
  return c.json({ ok: true as const });
});

// ---------------------------------------------------------------------------
// Réinitialisation du second facteur
// ---------------------------------------------------------------------------

routesAdminUtilisateurs.post('/:uid/reinitialiser-mfa', async (c) => {
  const { uid } = lireParametres(c, parametresUtilisateurSchema);
  const fs = firestoreServeur(c.env);
  const doc = await fs.lire(`utilisateurs/${uid}`);
  if (!doc) throw new ErreurHttp('introuvable', 'Utilisateur introuvable.');
  await identiteServeur(c.env).supprimerFacteursMfa(uid);
  await fs.ecrireLot([
    // S-10 : les sessions ouvertes avec l'ancien facteur sont refusées par l'API sans attendre l'expiration.
    {
      type: 'modifier',
      chemin: `utilisateurs/${uid}`,
      champs: { jetonsValidesApres: HEURE_SERVEUR, modifieLe: HEURE_SERVEUR, modifiePar: c.var.acteur.uid },
    },
    ecritureAudit({
      acteur: c.var.acteur,
      action: 'modification',
      cible: { type: 'utilisateur', id: uid },
      details: 'Seconds facteurs retirés et sessions révoquées',
    }),
  ]);
  return c.json({ ok: true as const });
});

// ---------------------------------------------------------------------------
// Lien de (re)définition du mot de passe
// ---------------------------------------------------------------------------

routesAdminUtilisateurs.post('/:uid/lien-mot-de-passe', async (c) => {
  const { uid } = lireParametres(c, parametresUtilisateurSchema);
  const corps = await lireJson(c, requeteLienMotDePasseSchema);
  const fs = firestoreServeur(c.env);
  await verifierLimite(c.env, fs, LIMITES.lienMotDePasseUid, c.var.acteur.uid);
  const doc = await fs.lire(`utilisateurs/${uid}`);
  if (!doc) throw new ErreurHttp('introuvable', 'Utilisateur introuvable.');
  const courriel = typeof doc.donnees.courriel === 'string' ? doc.donnees.courriel : '';
  if (!courriel) throw new ErreurHttp('conflit', 'Ce compte n’a pas d’adresse courriel.');

  // S-09 : le courriel est toujours envoyé par Firebase à l'adresse du compte ; le lien n'est renvoyé
  // qu'en développement (émulateur). `envoyerCourriel: false` n'a d'effet qu'en développement.
  const idt = identiteServeur(c.env);
  const dev = lienRenvoyable(c.env);
  const invitation = await inviterParCourriel(idt, c.env, courriel, corps.envoyerCourriel || !dev);
  if (!invitation.courrielEnvoye && !invitation.lien) {
    throw new ErreurHttp('service_indisponible', 'Le courriel de réinitialisation n’a pas pu être envoyé.');
  }
  await fs.ecrireLot([
    ecritureAudit({
      acteur: c.var.acteur,
      action: 'modification',
      cible: { type: 'utilisateur', id: uid },
      details: invitation.courrielEnvoye
        ? 'Courriel de définition du mot de passe envoyé'
        : 'Lien de définition du mot de passe généré (développement)',
    }),
  ]);
  return c.json(
    reponseLienMotDePasseSchema.parse({
      courrielEnvoye: invitation.courrielEnvoye,
      courriel,
      ...(invitation.lien ? { lien: invitation.lien } : {}),
    }),
  );
});
