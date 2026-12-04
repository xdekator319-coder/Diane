/**
 * Intergiciels d'authentification et d'autorisation (docs/ARCHITECTURE.md §3, §5).
 *
 * `authentifier()` : jeton d'identité Firebase vérifié → lecture groupée de `utilisateurs/{uid}` et
 * `config/securite` (une sous-requête) → refus si le profil est absent, inactif, si le rôle du document
 * diffère du claim `role`, ou si un membre du personnel n'a pas validé son second facteur (TOTP) alors que
 * `config/securite.mfaObligatoire !== false`, ou si le jeton a été émis (`auth_time`) avant
 * `utilisateurs/{uid}.jetonsValidesApres` (révocation, S-10), ou si, pour un profil bénéficiaire, l'adresse du
 * jeton (`email`) n'est pas celle du profil (R-02, R-03 : un compte dont l'adresse a changé après sa création ou
 * sa liaison n'ouvre plus rien ; comparaison sans casse ni espaces, comme les règles), ou si un bénéficiaire
 * lié à un dossier (`dossierId`) présente une adresse non vérifiée (T-02 ; un compte auto-inscrit sans dossier
 * n'est pas concerné). Un compte suspect est en outre neutralisé au mieux (`neutraliserCompteSuspect`).
 * Ordre : profil absent, puis inactif (`compte_inactif` : un compte neutralisé échoue ici), révocation, adresse.
 * Expose `c.var.acteur`, `c.var.jeton`, `c.var.jetonIdentite`, `c.var.configSecurite`.
 */
import { estPersonnel, peut, type Capacite, type ContextePermission, type Role } from '@diane/shared';
import type { Context, MiddlewareHandler } from 'hono';

import type { AppEnv } from '../env';
import { acteurDepuisDoc, normaliserCourriel } from './acteur';
import { motifCompteSuspect, neutraliserCompteSuspect } from './comptes-portail';
import { cheminConfig, configDepuisDoc } from './config';
import { ErreurHttp } from './erreurs';
import { HorodatageFs } from './firestore';
import { ErreurJeton, verifierJetonFirebase } from './jetons';
import { firestoreServeur, hoteEmulateurAuth, identiteServeur } from './services';

export type Tolerance = 'mfa' | 'claims';

/** Extrait le jeton Bearer de l'en-tête Authorization. */
export function jetonBearer(entete: string | undefined | null): string | null {
  if (!entete) return null;
  const m = /^Bearer\s+([A-Za-z0-9._-]+)$/.exec(entete.trim());
  return m ? m[1]! : null;
}

/**
 * Authentifie l'appelant. `tolerer` permet à `/api/moi` de répondre même si les claims sont obsolètes
 * ou si le second facteur n'est pas encore validé (pour guider l'utilisateur) — jamais aux autres routes.
 */
export function authentifier(o: { tolerer?: readonly Tolerance[] } = {}): MiddlewareHandler<AppEnv> {
  const tolerer = new Set(o.tolerer ?? []);
  return async (c, next) => {
    const brut = jetonBearer(c.req.header('authorization'));
    if (!brut) throw new ErreurHttp('non_authentifie');

    let jeton;
    try {
      jeton = await verifierJetonFirebase(brut, {
        projectId: c.env.FIREBASE_PROJECT_ID,
        environnement: c.env.ENVIRONMENT,
        emulateur: !!hoteEmulateurAuth(c.env),
      });
    } catch (e) {
      if (e instanceof ErreurJeton) throw new ErreurHttp('jeton_invalide');
      throw e;
    }

    const fs = firestoreServeur(c.env);
    const cheminProfil = `utilisateurs/${jeton.uid}`;
    const docs = await fs.lireLot([cheminProfil, cheminConfig('securite')]);
    const profil = docs.get(cheminProfil);
    if (!profil) throw new ErreurHttp('acces_refuse', 'Aucun profil n’est associé à ce compte.');
    const securite = configDepuisDoc('securite', docs.get(cheminConfig('securite')));

    const acteur = acteurDepuisDoc(jeton.uid, profil, jeton);
    if (!acteur.actif) throw new ErreurHttp('compte_inactif');
    // S-10 : révocation de session sans sous-requête supplémentaire (champ lu avec le profil).
    // N-10 : comme les règles, un champ présent mais qui n'est pas un horodatage (restauration, import mal
    // sérialisé) refuse le jeton au lieu de désactiver la révocation sans bruit.
    const donneesProfil = profil.donnees as { jetonsValidesApres?: unknown };
    if ('jetonsValidesApres' in donneesProfil) {
      const valideApres = donneesProfil.jetonsValidesApres;
      if (!(valideApres instanceof HorodatageFs) || jeton.authTime < valideApres.seconds) {
        throw new ErreurHttp('jeton_invalide');
      }
    }
    // R-02 : bénéficiaire seulement (le personnel n'est pas concerné). Adresse absente d'un côté → refus.
    // T-02 : un bénéficiaire lié à un dossier doit en plus présenter une adresse vérifiée (`email_verified`).
    // Un compte suspect (adresses présentes et différentes, ou adresse non vérifiée avec un dossier lié) est
    // neutralisé au mieux (profil inactif, compte désactivé, référent prévenu) ; le refus n'en dépend pas, et
    // l'appel suivant échoue plus tôt (`compte_inactif`).
    if (acteur.role === 'beneficiaire') {
      const duJeton = normaliserCourriel(jeton.courriel);
      const concordant = !!duJeton && duJeton === normaliserCourriel(acteur.courriel);
      const verifieSiLie = !acteur.dossierId || jeton.courrielVerifie === true;
      if (!concordant || !verifieSiLie) {
        const motif = motifCompteSuspect(
          { courriel: acteur.courriel, dossierId: acteur.dossierId },
          { courriel: jeton.courriel, courrielVerifie: jeton.courrielVerifie === true },
        );
        if (motif) {
          await neutraliserCompteSuspect(fs, identiteServeur(c.env), profil, motif, 'connexion').catch(
            (e: unknown) => {
              console.error(
                JSON.stringify({
                  niveau: 'erreur',
                  message: `Détection T-02 : compte ${jeton.uid} non neutralisé (${(e as Error).message})`,
                }),
              );
            },
          );
        }
        throw new ErreurHttp(
          'jeton_invalide',
          concordant
            ? 'L’adresse courriel de ce compte n’est pas vérifiée. Contactez l’organisme.'
            : 'L’adresse courriel de ce compte ne correspond plus à celle enregistrée. Contactez l’organisme.',
        );
      }
    }
    if (acteur.claimRole !== acteur.role && !tolerer.has('claims')) throw new ErreurHttp('claims_obsoletes');
    if (
      estPersonnel(acteur.role) &&
      securite.mfaObligatoire !== false &&
      !acteur.mfaVerifiee &&
      !tolerer.has('mfa')
    ) {
      throw new ErreurHttp('mfa_requise');
    }

    c.set('acteur', acteur);
    c.set('jeton', jeton);
    c.set('jetonIdentite', brut);
    c.set('configSecurite', securite);
    await next();
  };
}

/** Exige une capacité (évaluée sans contexte, ou avec le contexte calculé depuis la requête). */
export function exigerCapacite(
  capacite: Capacite,
  contexte?: (c: Context<AppEnv>) => ContextePermission,
): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const ctx = contexte?.(c) ?? { config: { securite: c.var.configSecurite } };
    if (!peut(c.var.acteur, capacite, ctx)) throw new ErreurHttp('acces_refuse');
    await next();
  };
}

/** Exige l'un des rôles donnés. */
export function exigerRole(...roles: Role[]): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    if (!roles.includes(c.var.acteur.role)) throw new ErreurHttp('acces_refuse');
    await next();
  };
}
