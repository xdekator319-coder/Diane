/**
 * GET /api/sante, GET /api/moi, POST /api/session/connexion.
 */
import {
  estPersonnel,
  requeteConnexionSchema,
  reponseMoiSchema,
  reponseSanteSchema,
  type ReponseMoi,
} from '@diane/shared';
import { Hono } from 'hono';

import type { AppEnv } from '../env';
import { ecritureAudit } from '../lib/audit';
import { authentifier } from '../lib/auth';
import { HEURE_SERVEUR } from '../lib/firestore';
import { LIMITES, limiteMemoire, verifierLimite } from '../lib/limites';
import { firestoreServeur, identiteServeur } from '../lib/services';
import { lireJson } from '../lib/validation';

export const routesSession = new Hono<AppEnv>();

routesSession.get('/sante', (c) => c.json(reponseSanteSchema.parse({ ok: true })));

routesSession.get('/moi', authentifier({ tolerer: ['mfa', 'claims'] }), async (c) => {
  const a = c.var.acteur;
  const requise = estPersonnel(a.role) && c.var.configSecurite.mfaObligatoire !== false;
  let inscrite = a.mfaVerifiee;
  if (!inscrite) {
    try {
      inscrite = (await identiteServeur(c.env).lire(a.uid))?.mfaInscrite ?? false;
    } catch {
      inscrite = false;
    }
  }
  const reponse: ReponseMoi = {
    uid: a.uid,
    courriel: a.courriel,
    nom: a.nom,
    prenom: a.prenom,
    role: a.role,
    actif: a.actif,
    permissions: a.role === 'admin' ? a.permissions : null,
    poles: a.poles,
    dossierId: a.dossierId,
    claimsAJour: a.claimRole === a.role,
    mfa: { requise, inscrite, verifiee: a.mfaVerifiee },
  };
  return c.json(reponseMoiSchema.parse(reponse));
});

routesSession.post('/session/connexion', authentifier(), async (c) => {
  await lireJson(c, requeteConnexionSchema);
  const a = c.var.acteur;
  const fs = firestoreServeur(c.env);
  // N-07 : deux écritures par appel → plafond par compte, d'abord en mémoire (gratuit), puis persistant
  // (une écriture, moins chère que ce qu'elle protège ; un compteur saturé n'est plus réécrit par l'isolat).
  limiteMemoire(LIMITES.connexionUid, a.uid);
  await verifierLimite(c.env, fs, LIMITES.connexionUid, a.uid);
  await fs.ecrireLot([
    { type: 'modifier', chemin: `utilisateurs/${a.uid}`, champs: { derniereConnexion: HEURE_SERVEUR } },
    ecritureAudit({
      acteur: a,
      action: 'connexion',
      cible: { type: 'session', id: a.uid },
      details: a.mfaVerifiee ? 'Connexion (second facteur validé)' : 'Connexion',
    }),
  ]);
  return c.json({ ok: true as const });
});
