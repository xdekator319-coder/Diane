/**
 * Ari — assistante IA (docs/ARCHITECTURE.md §9). Monté sous `/api/ari`.
 *
 * GET  /statut        disponibilité, audience (dérivée du rôle vérifié), fonctions, fournisseur, quota restant.
 * POST /conversation  réponse en flux SSE (`EvenementAri`) ; historique fourni par le client, rien n'est stocké.
 *
 * Ordre des contrôles de /conversation (tous AVANT l'appel au modèle) :
 * authentification → schéma → configuration (`config/ari` + `config/portail`) → audience = rôle → fonction
 * → contexte autorisé → bornes → fournisseur → débit en rafale → quota journalier → filtre de données
 * personnelles → détection de détresse → audit (sans contenu) → flux.
 *
 * Sous-requêtes (plan gratuit, ≤ 50) : authentification 1-2, configurations + compteur 1, rafale 1,
 * quota 1, dossier du contexte relu avec le jeton de l'appelant 0-1, audit 1, fournisseur 1.
 */
import {
  AUDIENCE_ARI_PAR_ROLE,
  FONCTIONS_ARI,
  formaterSse,
  ID_SUR,
  LIMITES_ARI,
  messageRessourcesUrgence,
  peut,
  requeteConversationAriSchema,
  reponseStatutAriSchema,
  type AudienceAri,
  type ConfigAriSaisie,
  type ConfigPortailSaisie,
  type EvenementAri,
  type ReponseStatutAri,
} from '@diane/shared';
import { Hono, type Context } from 'hono';

import type { AppEnv } from '../env';
import { ecritureAudit } from '../lib/audit';
import { authentifier } from '../lib/auth';
import { cheminConfig, configDepuisDoc } from '../lib/config';
import { ErreurHttp } from '../lib/erreurs';
import { LIMITES, verifierLimite } from '../lib/limites';
import { firestoreServeur } from '../lib/services';
import { lireJson } from '../lib/validation';
import { lireCommeAppelant } from '../routes/fichiers';
import {
  choisirFournisseur,
  ErreurFournisseur,
  fabriqueParDefaut,
  fournisseursDisponibles,
  type FabriqueFournisseur,
} from './fournisseurs';
import { bornerHistorique, detresseDansDernierMessage, filtrerEntrees, verifierBornes } from './garde-fous';
import { construireInviteSysteme } from './invites';
import { cheminQuotaAri, compteDepuisDoc, consommerQuotaAri } from './quota';

/** Délai maximal accordé au fournisseur pour une réponse complète. */
const DELAI_FOURNISSEUR_MS = 90_000;

/** Corps JSON maximal (messages + contexte bornés plus finement ensuite). */
const TAILLE_MAX_CORPS = 96 * 1024;

const MESSAGE_ERREUR_FOURNISSEUR =
  'Ari n’a pas pu répondre pour le moment. Réessayez dans quelques instants.';
const MESSAGE_REFUS =
  'Ari ne peut pas répondre à cette demande. Reformulez-la ou adressez-vous à votre intervenant·e.';

/**
 * Ari utilisable par cet acteur : interrupteur général, audience activée, module portail (bénéficiaire),
 * puis capacité `ari.utiliser` du moteur partagé. Vérifié explicitement ici (le super administrateur
 * possède toutes les capacités, mais Ari désactivée doit l'être aussi pour lui).
 */
function ariAutorisee(
  c: Context<AppEnv>,
  ari: ConfigAriSaisie,
  portail: ConfigPortailSaisie,
  audience: AudienceAri,
): boolean {
  if (!ari.actif || !ari.audiences[audience]) return false;
  if (audience === 'beneficiaires' && !portail.modules.ari.actif) return false;
  return peut(c.var.acteur, 'ari.utiliser', { config: { ari, portail, securite: c.var.configSecurite } });
}

/** Lit `config/ari`, `config/portail` et le compteur de quota du jour (une sous-requête). */
async function lireEtat(c: Context<AppEnv>) {
  const fs = firestoreServeur(c.env);
  const cheminQuota = await cheminQuotaAri(c.env, c.var.acteur.uid);
  const docs = await fs.lireLot([cheminConfig('ari'), cheminConfig('portail'), cheminQuota]);
  return {
    fs,
    ari: configDepuisDoc('ari', docs.get(cheminConfig('ari'))),
    portail: configDepuisDoc('portail', docs.get(cheminConfig('portail'))),
    utilise: compteDepuisDoc(docs.get(cheminQuota)?.donnees),
  };
}

export interface OptionsRoutesAri {
  /** Fabrique des fournisseurs (tests : fournisseurs simulés). */
  fabrique?: FabriqueFournisseur;
}

export function creerRoutesAri(options: OptionsRoutesAri = {}) {
  const fabrique = options.fabrique ?? fabriqueParDefaut;
  const routes = new Hono<AppEnv>();

  routes.use('*', authentifier());

  // -------------------------------------------------------------------------
  // GET /statut
  // -------------------------------------------------------------------------
  routes.get('/statut', async (c) => {
    const acteur = c.var.acteur;
    const { ari, portail, utilise } = await lireEtat(c);
    const audience: AudienceAri = AUDIENCE_ARI_PAR_ROLE[acteur.role];
    const autorise = ariAutorisee(c, ari, portail, audience);
    const choix = choisirFournisseur(c.env, ari);
    const disponible = autorise && choix.id !== null;
    const quota = ari.quotaJournalierParUtilisateur;
    const superadmin = acteur.role === 'superadmin';

    const reponse: ReponseStatutAri = {
      disponible,
      audience: autorise ? audience : null,
      fournisseur: disponible || superadmin ? (choix.id ?? 'aucun') : 'aucun',
      fonctions: disponible ? [...FONCTIONS_ARI[audience]] : [],
      quotaJournalier: disponible ? quota : 0,
      quotaRestant: disponible ? Math.max(0, quota - utilise) : 0,
      contexteDossier: disponible && audience === 'intervenants' && ari.contexteDossier,
      ...(superadmin
        ? {
            fournisseursDisponibles: fournisseursDisponibles(c.env),
            repli: choix.repli,
            ...(choix.id ? { modele: fabrique(choix.id, c.env, choix.modele).modele } : {}),
          }
        : choix.repli && disponible
          ? { repli: true }
          : {}),
    };
    return c.json(reponseStatutAriSchema.parse(reponse));
  });

  // -------------------------------------------------------------------------
  // POST /conversation (flux SSE)
  // -------------------------------------------------------------------------
  routes.post('/conversation', async (c) => {
    const acteur = c.var.acteur;
    const requete = await lireJson(c, requeteConversationAriSchema, TAILLE_MAX_CORPS);
    const { fs, ari, portail } = await lireEtat(c);

    // Activation : module coupé (globalement, pour l'audience ou au portail) → 403 propre.
    if (!ari.actif || ari.fournisseur === 'aucun') {
      throw new ErreurHttp('module_inactif', 'L’assistante Ari n’est pas activée.');
    }
    const audience = AUDIENCE_ARI_PAR_ROLE[acteur.role];
    if (!ariAutorisee(c, ari, portail, audience)) {
      throw new ErreurHttp('module_inactif', 'L’assistante Ari n’est pas proposée à votre profil.');
    }
    // L'audience est dérivée du rôle vérifié : celle annoncée par le client doit concorder.
    if (requete.audience !== audience) throw new ErreurHttp('acces_refuse');
    // (fonction permise pour l'audience : vérifiée par le schéma de requête)

    // Contexte : réservé aux intervenant·e·s (dossier, si `contexteDossier`) et à l'administration (agrégats).
    if (requete.contexte) {
      const permis = (audience === 'intervenants' && ari.contexteDossier) || audience === 'administration';
      if (!permis) {
        throw new ErreurHttp(
          'acces_refuse',
          'L’envoi d’un contexte à Ari n’est pas autorisé pour ce profil.',
        );
      }
    }
    verifierBornes(requete.messages, requete.contexte);

    const choix = choisirFournisseur(c.env, ari);
    if (!choix.id)
      throw new ErreurHttp('service_indisponible', 'L’assistante Ari est momentanément indisponible.');
    const fournisseur = fabrique(choix.id, c.env, choix.modele);

    await verifierLimite(c.env, fs, LIMITES.ariUid, acteur.uid);
    const quotaRestant = await consommerQuotaAri(c.env, fs, acteur.uid, ari.quotaJournalierParUtilisateur);

    const entrees = filtrerEntrees(bornerHistorique(requete.messages), requete.contexte);
    const detresse = detresseDansDernierMessage(requete.messages);

    // Audit : qui, audience, fonction, fournisseur, tailles — jamais le contenu.
    const caracteres = requete.messages.reduce((n, m) => n + m.contenu.length, 0);
    // N-16 : le dossier n'est consigné que s'il est lisible par l'appelant (relu avec SON jeton : les
    // règles décident) ; sinon l'entrée ne le mentionne pas (pas d'entrée d'audit forgée sur un dossier tiers).
    let dossierAudit: string | undefined;
    if (requete.dossierId && audience === 'intervenants' && ID_SUR.test(requete.dossierId)) {
      const lisible = await lireCommeAppelant(fs, c.var.jetonIdentite, `dossiers/${requete.dossierId}`);
      if (lisible) dossierAudit = requete.dossierId;
    }
    await fs.ecrireLot([
      ecritureAudit({
        acteur,
        action: 'ari',
        cible: {
          type: 'ari',
          id: requete.fonction,
          ...(dossierAudit ? { dossierId: dossierAudit } : {}),
        },
        details: [
          `audience=${audience}`,
          `fonction=${requete.fonction}`,
          `fournisseur=${fournisseur.id}`,
          `modele=${fournisseur.modele}`,
          ...(choix.repli ? ['repli=1'] : []),
          `messages=${requete.messages.length}`,
          `caracteres=${caracteres}`,
          `contexte=${requete.contexte?.length ?? 0}`,
          `masquages=${entrees.masquages}`,
          `detresse=${detresse ? 1 : 0}`,
        ].join(';'),
      }),
    ]);

    const systeme = construireInviteSysteme({
      audience,
      fonction: requete.fonction,
      langue: requete.langue,
      contexte: entrees.contexte,
      detresse,
    });

    // --- Flux SSE ------------------------------------------------------------
    const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
    const ecrivain = writable.getWriter();
    const encodeur = new TextEncoder();
    const annulation = new AbortController();
    const minuterie = setTimeout(() => annulation.abort(), DELAI_FOURNISSEUR_MS);
    c.req.raw.signal?.addEventListener('abort', () => annulation.abort(), { once: true });

    const envoyer = (e: EvenementAri) => ecrivain.write(encodeur.encode(formaterSse(e)));

    const produire = async () => {
      try {
        if (detresse) {
          await envoyer({ type: 'detresse' });
          await envoyer({ type: 'texte', contenu: messageRessourcesUrgence(audience) });
        }
        try {
          for await (const fragment of fournisseur.generer({
            systeme,
            messages: entrees.messages,
            jetonsMax: LIMITES_ARI.jetonsSortieMax,
            signal: annulation.signal,
          })) {
            await envoyer({ type: 'texte', contenu: fragment });
          }
          await envoyer({ type: 'fin', quotaRestant });
        } catch (e) {
          if (annulation.signal.aborted && c.req.raw.signal?.aborted) return; // client parti
          const refus = e instanceof ErreurFournisseur && e.nature === 'refus';
          console.error(
            JSON.stringify({
              niveau: 'erreur',
              message: 'ari: échec du fournisseur',
              requeteId: c.var.requeteId,
              fournisseur: fournisseur.id,
              nature:
                e instanceof ErreurFournisseur ? e.nature : annulation.signal.aborted ? 'delai' : 'inconnue',
              statut: e instanceof ErreurFournisseur ? (e.statut ?? null) : null,
            }),
          );
          await envoyer({
            type: 'erreur',
            code: 'service_indisponible',
            message: refus ? MESSAGE_REFUS : MESSAGE_ERREUR_FOURNISSEUR,
          });
        }
      } catch {
        // Écriture impossible : le client a fermé la connexion.
        annulation.abort();
      } finally {
        clearTimeout(minuterie);
        await ecrivain.close().catch(() => undefined);
      }
    };
    const production = produire();
    try {
      c.executionCtx.waitUntil(production);
    } catch {
      /* hors Worker (tests) : pas de contexte d'exécution, la promesse suit son cours */
    }

    return new Response(readable, {
      status: 200,
      headers: {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-store, no-transform',
        'x-accel-buffering': 'no',
      },
    });
  });

  return routes;
}

export const routesAri = creerRoutesAri();
