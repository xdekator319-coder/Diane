/**
 * Administration des comptes (superadmin uniquement — non délégable).
 *
 * POST  /api/admin/utilisateurs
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
import { ErreurHttp } from '../lib/erreurs';
import { HEURE_SERVEUR, SUPPRIMER, type Ecriture } from '../lib/firestore';
import type { Identite, ModificationCompte } from '../lib/identite';
import { LIMITES, verifierLimite } from '../lib/limites';
import { firestoreServeur, identiteServeur, urlApplication } from '../lib/services';
import { lireJson, lireParametres } from '../lib/validation';

export const routesAdminUtilisateurs = new Hono<AppEnv>();

routesAdminUtilisateurs.use('*', authentifier(), exigerRole('superadmin'));

/** URL de retour après définition du mot de passe. */
export function urlRetourConnexion(env: Env): string | undefined {
  const base = urlApplication(env);
  return base ? `${base}/connexion/` : undefined;
}

/**
 * Envoie (ou à défaut génère) le lien de définition du mot de passe.
 * Le lien n'est renvoyé que si le courriel n'a pas été envoyé (à transmettre en main propre).
 */
export async function inviterParCourriel(
  idt: Identite,
  env: Env,
  courriel: string,
  envoyer: boolean,
): Promise<{ courrielEnvoye: boolean; lien?: string }> {
  const continueUrl = urlRetourConnexion(env);
  if (envoyer) {
    try {
      await idt.lienMotDePasse(courriel, { envoyer: true, continueUrl });
      return { courrielEnvoye: true };
    } catch {
      /* repli : lien à transmettre */
    }
  }
  try {
    const { lien } = await idt.lienMotDePasse(courriel, { envoyer: false, continueUrl });
    return { courrielEnvoye: false, ...(lien ? { lien } : {}) };
  } catch {
    return { courrielEnvoye: false };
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

  if (await idt.chercherParCourriel(corps.courriel)) {
    throw new ErreurHttp('conflit', 'Un compte existe déjà avec cette adresse courriel.');
  }

  const uid = await idt.creerCompte({
    courriel: corps.courriel,
    // La prise de possession se fait par le lien de définition du mot de passe envoyé à cette adresse.
    courrielVerifie: true,
    nomAffiche: `${corps.prenom} ${corps.nom}`,
  });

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
        details: `Compte du personnel créé (rôle : ${corps.role})`,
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

  const idt = identiteServeur(c.env);
  const continueUrl = urlRetourConnexion(c.env);
  const { lien } = await idt.lienMotDePasse(courriel, { envoyer: false, continueUrl });
  if (!lien) throw new ErreurHttp('service_indisponible');
  let courrielEnvoye = false;
  if (corps.envoyerCourriel) {
    try {
      await idt.lienMotDePasse(courriel, { envoyer: true, continueUrl });
      courrielEnvoye = true;
    } catch {
      courrielEnvoye = false;
    }
  }
  await fs.ecrireLot([
    ecritureAudit({
      acteur: c.var.acteur,
      action: 'modification',
      cible: { type: 'utilisateur', id: uid },
      details: `Lien de définition du mot de passe généré${courrielEnvoye ? ' et envoyé par courriel' : ''}`,
    }),
  ]);
  return c.json(reponseLienMotDePasseSchema.parse({ lien, courrielEnvoye }));
});
